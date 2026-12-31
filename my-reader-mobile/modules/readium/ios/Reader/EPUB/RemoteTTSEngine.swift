import AVFoundation
import Foundation
import ReadiumNavigator
import ReadiumShared

struct RemoteTtsSynthesisRequest {
  let requestId: String
  let key: RemoteTtsSpeechKey
  let profileId: String
  let voiceId: String
  let speed: Double
  let pitch: Double

  var dictionary: [String: Any] {
    [
      "requestId": requestId,
      "text": key.text,
      "language": key.language,
      "profileId": profileId,
      "voiceId": voiceId,
      "speed": speed,
      "pitch": pitch,
    ]
  }
}

@MainActor
final class RemoteTTSEngine: NSObject, @preconcurrency TTSEngine, @preconcurrency AVAudioPlayerDelegate, @preconcurrency AVSpeechSynthesizerDelegate {
  private final class CacheEntry {
    let id = UUID().uuidString
    let key: RemoteTtsSpeechKey
    var completion: TtsSynthesisCompletionRecord?

    init(key: RemoteTtsSpeechKey) {
      self.key = key
    }
  }

  private final class ActivePlayback {
    let key: RemoteTtsSpeechKey
    let text: String
    let onSpeakRange: (Range<String.Index>) -> Void
    var continuation: CheckedContinuation<Result<Void, TTSError>, Never>?
    var player: AVAudioPlayer?
    var rangeTasks: [Task<Void, Never>] = []
    var segments: [TtsPlaybackSegmentRecord] = []
    var segmentIndex = 0
    var resumeTime: TimeInterval = 0
    var isFinal = true
    var systemUtterance: AVSpeechUtterance?

    init(
      key: RemoteTtsSpeechKey,
      text: String,
      onSpeakRange: @escaping (Range<String.Index>) -> Void
    ) {
      self.key = key
      self.text = text
      self.onSpeakRange = onSpeakRange
    }
  }

  private struct PausedPlaybackState {
    let key: RemoteTtsSpeechKey
    let segmentIndex: Int
    let playbackTime: TimeInterval
  }

  private struct PlaybackError: LocalizedError {
    let message: String
    var errorDescription: String? { message }
  }

  let availableVoices: [TTSVoice] = []

  private let profileId: String
  private let voiceId: String
  private let speed: Double
  private let pitch: Double
  private let onRequest: (RemoteTtsSynthesisRequest) -> Void
  private let onCancel: ([String]) -> Void
  private let onBuffering: (RemoteTtsSpeechKey, Bool) -> Void
  private let makeAudioPlayer: (URL) throws -> AVAudioPlayer
  private var entries: [RemoteTtsSpeechKey: CacheEntry] = [:]
  private var keysByRequestId: [String: RemoteTtsSpeechKey] = [:]
  private var desiredKeys: Set<RemoteTtsSpeechKey> = []
  private var active: ActivePlayback?
  private var pausePending = false
  private var pausedState: PausedPlaybackState?
  private let systemSpeech: AVSpeechSynthesizer

  init(
    profileId: String,
    voiceId: String,
    speed: Double,
    pitch: Double,
    onRequest: @escaping (RemoteTtsSynthesisRequest) -> Void,
    onCancel: @escaping ([String]) -> Void,
    onBuffering: @escaping (RemoteTtsSpeechKey, Bool) -> Void,
    makeAudioPlayer: @escaping (URL) throws -> AVAudioPlayer = { try AVAudioPlayer(contentsOf: $0) },
    systemSpeech: AVSpeechSynthesizer = AVSpeechSynthesizer()
  ) {
    self.profileId = profileId
    self.voiceId = voiceId
    self.speed = speed
    self.pitch = pitch
    self.onRequest = onRequest
    self.onCancel = onCancel
    self.onBuffering = onBuffering
    self.makeAudioPlayer = makeAudioPlayer
    self.systemSpeech = systemSpeech
    super.init()
    systemSpeech.delegate = self
  }

  func setPrefetchWindow(_ utterances: [RemoteTtsPrefetchUtterance]) {
    guard profileId != "narration" else { return }
    var nextKeys = Set(utterances.map(\.key))
    if let active { nextKeys.insert(active.key) }
    if let pausedState { nextKeys.insert(pausedState.key) }
    desiredKeys = nextKeys

    var cancelled: [String] = []
    let stale = entries.filter { !nextKeys.contains($0.key) }
    for (key, entry) in stale {
      if entry.completion?.isFinal != true { cancelled.append(entry.id) }
      entries.removeValue(forKey: key)
      keysByRequestId.removeValue(forKey: entry.id)
    }
    utterances.forEach { _ = ensureEntry(for: $0.key) }
    if !cancelled.isEmpty { onCancel(cancelled) }
  }

  func speak(
    _ utterance: TTSUtterance,
    onSpeakRange: @escaping (Range<String.Index>) -> Void
  ) async -> Result<Void, TTSError> {
    await speak(text: utterance.text, language: utterance.language.code.bcp47, onSpeakRange: onSpeakRange)
  }

  func markPausing() {
    pausePending = true
  }

  func clearPausedState() {
    pausePending = false
    if let paused = pausedState {
      pausedState = nil
      if !desiredKeys.contains(paused.key) {
        removeEntry(for: paused.key)
      }
    }
  }

  func speak(text: String, language: String, onSpeakRange: @escaping (Range<String.Index>) -> Void) async -> Result<Void, TTSError> {
    // Readium can cancel a selected utterance before its engine starts.
    guard !Task.isCancelled else { return .success(()) }
    pausePending = false
    let key = RemoteTtsSpeechKey(text: text, language: language)
    let playback = ActivePlayback(key: key, text: text, onSpeakRange: onSpeakRange)
    if let paused = pausedState {
      pausedState = nil
      if paused.key == key {
        playback.segmentIndex = paused.segmentIndex
        playback.resumeTime = paused.playbackTime
      } else if !desiredKeys.contains(paused.key) {
        removeEntry(for: paused.key)
      }
    }

    return await withTaskCancellationHandler {
      await withCheckedContinuation { continuation in
        if let previous = active {
          previous.player?.stop()
          finish(previous, result: .success(()))
        }
        active = playback
        playback.continuation = continuation
        let entry = ensureEntry(for: key)
        if let completion = entry.completion {
          startPlayback(playback, completion: completion)
        } else {
          onBuffering(key, true)
        }
      }
    } onCancel: {
      Task { @MainActor [weak self] in
        self?.cancel(playback)
      }
    }
  }

  func complete(_ completion: TtsSynthesisCompletionRecord) {
    guard let key = keysByRequestId[completion.requestId],
          let entry = entries[key],
          entry.id == completion.requestId else { return }
    entry.completion = completion
    if let active, active.key == key {
      startPlayback(active, completion: completion)
    }
  }

  func cancelAll() {
    pausePending = false
    pausedState = nil
    let cancelled = entries.values.compactMap { entry in
      entry.completion?.isFinal != true ? entry.id : nil
    }
    if let active {
      active.player?.stop()
      active.player?.delegate = nil
      active.systemUtterance = nil
      systemSpeech.stopSpeaking(at: .immediate)
      active.rangeTasks.forEach { $0.cancel() }
      active.continuation?.resume(returning: .success(()))
      active.continuation = nil
      self.active = nil
    }
    entries.removeAll()
    keysByRequestId.removeAll()
    desiredKeys.removeAll()
    if !cancelled.isEmpty { onCancel(cancelled) }
  }

  func audioPlayerDidFinishPlaying(_ player: AVAudioPlayer, successfully flag: Bool) {
    guard let playback = active, playback.player === player else { return }
    if flag {
      advance(playback)
    } else {
      fail(
        playback,
        error: .other(PlaybackError(message: "Synthesized audio playback failed."))
      )
    }
  }

  func audioPlayerDecodeErrorDidOccur(_ player: AVAudioPlayer, error: Error?) {
    guard let playback = active, playback.player === player else { return }
    fail(
      playback,
      error: .other(error ?? PlaybackError(message: "Unable to decode synthesized audio."))
    )
  }

  private func ensureEntry(for key: RemoteTtsSpeechKey) -> CacheEntry {
    if let entry = entries[key] { return entry }
    let entry = CacheEntry(key: key)
    entries[key] = entry
    keysByRequestId[entry.id] = key
    onRequest(
      RemoteTtsSynthesisRequest(
        requestId: entry.id,
        key: key,
        profileId: profileId,
        voiceId: voiceId,
        speed: speed,
        pitch: pitch
      )
    )
    return entry
  }

  private func startPlayback(
    _ playback: ActivePlayback,
    completion: TtsSynthesisCompletionRecord
  ) {
    guard active === playback else { return }
    if let error = completion.error, !error.isEmpty {
      fail(playback, error: .other(PlaybackError(message: error)))
      return
    }
    playback.isFinal = completion.isFinal
    if let segments = completion.segments {
      playback.segments = segments
    } else {
      var segment = TtsPlaybackSegmentRecord()
      segment.text = playback.text
      segment.endUtf16 = playback.text.utf16.count
      segment.path = completion.path
      segment.timings = completion.timings
      segment.playbackRate = completion.playbackRate
      playback.segments = [segment]
    }
    guard playback.player == nil, playback.systemUtterance == nil else { return }
    playSegment(playback)
  }

  var onUtteranceCompleted: (() -> Void)?

  private func playSegment(_ playback: ActivePlayback) {
    guard active === playback else { return }
    guard playback.segmentIndex < playback.segments.count else {
      guard playback.isFinal else {
        onBuffering(playback.key, true)
        return
      }
      onUtteranceCompleted?()
      finish(playback, result: .success(()))
      return
    }
    let segment = playback.segments[playback.segmentIndex]
    guard let range = stringRange(in: playback.text, startUtf16: segment.startUtf16, endUtf16: segment.endUtf16),
          String(playback.text[range]) == segment.text else {
      fail(playback, error: .other(PlaybackError(message: "NARRATION_PLAN_INVALID")))
      return
    }
    playback.onSpeakRange(range)
    if let voiceId = segment.systemVoiceId {
      let utterance = AVSpeechUtterance(string: segment.text)
      utterance.voice = AVSpeechSynthesisVoice(identifier: voiceId) ?? AVSpeechSynthesisVoice(language: playback.key.language)
      utterance.rate = Float(min(max(Double(AVSpeechUtteranceDefaultSpeechRate) * speed, Double(AVSpeechUtteranceMinimumSpeechRate)), Double(AVSpeechUtteranceMaximumSpeechRate)))
      utterance.pitchMultiplier = Float(min(max(pitch, 0.5), 2))
      playback.systemUtterance = utterance
      systemSpeech.speak(utterance)
      onBuffering(playback.key, false)
      return
    }
    guard let path = segment.path, !path.isEmpty else {
      fail(
        playback,
        error: .other(PlaybackError(message: "TTS provider returned no audio path."))
      )
      return
    }

    do {
      let url = path.hasPrefix("file://")
        ? URL(string: path)!
        : URL(fileURLWithPath: path)
      let player = try makeAudioPlayer(url)
      player.delegate = self
      if let rate = segment.playbackRate {
        player.enableRate = true
        player.rate = Float(rate)
      }
      guard player.prepareToPlay() else {
        throw PlaybackError(message: "Unable to prepare synthesized audio playback.")
      }
      let resumeOffsetSeconds = playback.resumeTime
      playback.resumeTime = 0
      if resumeOffsetSeconds > 0, player.duration > 0 {
        player.currentTime = min(resumeOffsetSeconds, max(0, player.duration - 0.05))
      }
      guard player.play() else {
        throw PlaybackError(message: "Unable to start synthesized audio playback.")
      }
      playback.player = player
      onBuffering(playback.key, false)
      scheduleTimings(segment, for: playback, resumeOffsetSeconds: resumeOffsetSeconds)
    } catch {
      fail(playback, error: .other(error))
    }
  }

  func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didFinish utterance: AVSpeechUtterance) {
    guard let playback = active, playback.systemUtterance === utterance else { return }
    playback.systemUtterance = nil
    advance(playback)
  }

  func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, willSpeakRangeOfSpeechString range: NSRange, utterance: AVSpeechUtterance) {
    guard let playback = active, playback.systemUtterance === utterance else { return }
    let segment = playback.segments[playback.segmentIndex]
    if let fullRange = stringRange(in: playback.text, startUtf16: segment.startUtf16 + range.location, endUtf16: segment.startUtf16 + range.location + range.length) {
      playback.onSpeakRange(fullRange)
    }
  }

  private func cancel(_ playback: ActivePlayback) {
    guard active === playback else { return }
    let isPausing = pausePending
    pausePending = false
    let resumeTime = playback.player?.currentTime ?? 0
    playback.player?.stop()
    if isPausing {
      pausedState = PausedPlaybackState(
        key: playback.key,
        segmentIndex: playback.segmentIndex,
        playbackTime: resumeTime
      )
      finish(playback, result: .success(()), preserveEntry: true)
    } else {
      finish(playback, result: .success(()))
    }
  }

  private func finish(
    _ playback: ActivePlayback,
    result: Result<Void, TTSError>,
    preserveEntry: Bool = false
  ) {
    guard active === playback else { return }
    playback.rangeTasks.forEach { $0.cancel() }
    playback.rangeTasks.removeAll()
    playback.player?.delegate = nil
    playback.player = nil
    playback.systemUtterance = nil
    systemSpeech.stopSpeaking(at: .immediate)
    active = nil
    playback.continuation?.resume(returning: result)
    playback.continuation = nil
    if !preserveEntry, !desiredKeys.contains(playback.key) {
      removeEntry(for: playback.key)
    }
  }

  private func fail(_ playback: ActivePlayback, error: TTSError) {
    finish(playback, result: .failure(error))
    removeEntry(for: playback.key)
  }

  private func advance(_ playback: ActivePlayback) {
    guard active === playback else { return }
    playback.rangeTasks.forEach { $0.cancel() }
    playback.rangeTasks.removeAll()
    playback.player?.delegate = nil
    playback.player = nil
    playback.segmentIndex += 1
    playSegment(playback)
  }

  private func removeEntry(for key: RemoteTtsSpeechKey) {
    guard let entry = entries.removeValue(forKey: key) else { return }
    keysByRequestId.removeValue(forKey: entry.id)
    if entry.completion?.isFinal != true { onCancel([entry.id]) }
  }

  private func scheduleTimings(
    _ segment: TtsPlaybackSegmentRecord,
    for playback: ActivePlayback,
    resumeOffsetSeconds: TimeInterval = 0
  ) {
    let rate = segment.playbackRate ?? 1
    let elapsedContentMs = max(0, resumeOffsetSeconds * 1000 * rate)
    playback.rangeTasks = (segment.timings ?? []).compactMap { timing in
      guard timing.endUtf16 <= segment.text.utf16.count else { return nil }
      if elapsedContentMs > 0, timing.endMs <= elapsedContentMs {
        return nil
      }
      guard let range = stringRange(
        in: playback.text,
        startUtf16: segment.startUtf16 + timing.startUtf16,
        endUtf16: segment.startUtf16 + timing.endUtf16
      ) else { return nil }

      return Task { @MainActor [weak self, weak playback] in
        let delay = max(timing.startMs - elapsedContentMs, 0) / rate
        if delay > 0 {
          try? await Task.sleep(nanoseconds: UInt64(delay * 1_000_000))
        }
        guard !Task.isCancelled,
              let self,
              let playback,
              self.active === playback else { return }
        playback.onSpeakRange(range)
      }
    }
  }

  private func stringRange(
    in text: String,
    startUtf16: Int,
    endUtf16: Int
  ) -> Range<String.Index>? {
    guard startUtf16 >= 0,
          endUtf16 >= startUtf16,
          endUtf16 <= text.utf16.count else { return nil }
    let lowerUtf16 = text.utf16.index(text.utf16.startIndex, offsetBy: startUtf16)
    let upperUtf16 = text.utf16.index(text.utf16.startIndex, offsetBy: endUtf16)
    guard let lower = String.Index(lowerUtf16, within: text),
          let upper = String.Index(upperUtf16, within: text) else { return nil }
    return lower ..< upper
  }
}
