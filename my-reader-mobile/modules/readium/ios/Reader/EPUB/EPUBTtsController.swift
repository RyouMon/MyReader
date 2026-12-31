import AVFoundation
import Foundation
import MediaPlayer
import ReadiumNavigator
import ReadiumShared
import UIKit

private final class SystemTtsUtteranceDelegate: AVTTSEngineDelegate {
  let speed: Double
  let pitch: Double

  init(speed: Double, pitch: Double) {
    self.speed = speed
    self.pitch = pitch
  }

  func avTTSEngine(_ engine: AVTTSEngine, didCreateUtterance utterance: AVSpeechUtterance) {
    let rate = Double(AVSpeechUtteranceDefaultSpeechRate) * speed
    utterance.rate = Float(
      min(max(rate, Double(AVSpeechUtteranceMinimumSpeechRate)),
          Double(AVSpeechUtteranceMaximumSpeechRate))
    )
    utterance.pitchMultiplier = Float(min(max(pitch, 0.5), 2))
  }
}

private struct TtsUtteranceStartAlignment {
  let index: Int
  let characterOffset: Int
}

private func ttsUtteranceStartAlignment(
  target: Locator.Text,
  candidates: [Locator.Text]
) -> TtsUtteranceStartAlignment? {
  guard let targetContext = normalizedTtsLocatorContext(target) else {
    return nil
  }
  for (index, candidate) in candidates.enumerated() {
    guard let candidateContext = normalizedTtsLocatorContext(candidate) else {
      continue
    }
    for occurrence in targetContext.occurrences(in: candidateContext.characters) {
      let targetHighlight = (
        occurrence + targetContext.highlight.lowerBound
      ) ..< (
        occurrence + targetContext.highlight.upperBound
      )
      if targetHighlight.overlaps(candidateContext.highlight) {
        return TtsUtteranceStartAlignment(
          index: index,
          characterOffset: max(
            0,
            targetHighlight.lowerBound - candidateContext.highlight.lowerBound
          )
        )
      }
    }
    for occurrence in candidateContext.occurrences(in: targetContext.characters) {
      let candidateHighlight = (
        occurrence + candidateContext.highlight.lowerBound
      ) ..< (
        occurrence + candidateContext.highlight.upperBound
      )
      if candidateHighlight.overlaps(targetContext.highlight) {
        return TtsUtteranceStartAlignment(
          index: index,
          characterOffset: max(
            0,
            targetContext.highlight.lowerBound - candidateHighlight.lowerBound
          )
        )
      }
    }
  }
  return nil
}

func ttsUtteranceStartIndex(
  target: Locator.Text,
  candidates: [Locator.Text]
) -> Int? {
  ttsUtteranceStartAlignment(target: target, candidates: candidates)?.index
}

private struct NormalizedTtsLocatorContext {
  let characters: [Character]
  let highlight: Range<Int>

  func occurrences(in value: [Character]) -> [Int] {
    guard !characters.isEmpty, characters.count <= value.count else { return [] }
    return (0 ... value.count - characters.count).filter { start in
      value[start ..< start + characters.count].elementsEqual(characters)
    }
  }
}

private func normalizedTtsLocatorContext(
  _ text: Locator.Text
) -> NormalizedTtsLocatorContext? {
  guard let highlight = text.highlight, !highlight.isEmpty else { return nil }
  let startMarker: Character = "\u{E000}"
  let endMarker: Character = "\u{E001}"
  let marked = [
    text.before ?? "",
    String(startMarker),
    highlight,
    String(endMarker),
    text.after ?? "",
  ].joined()
  let normalized = marked
    .split(whereSeparator: { $0.isWhitespace })
    .joined(separator: " ")
  let markedCharacters = Array(normalized)
  guard let start = markedCharacters.firstIndex(of: startMarker),
        let end = markedCharacters.firstIndex(of: endMarker),
        start < end else { return nil }

  return NormalizedTtsLocatorContext(
    characters: markedCharacters.filter {
      $0 != startMarker && $0 != endMarker
    },
    highlight: start ..< end - 1
  )
}

enum TtsStartLocatorMatch: Equatable {
  case passthrough
  case skip
  case start(index: Int, characterOffset: Int)
}

final class TtsStartLocatorMatcher {
  private var target: Locator.Text?

  func reset(target: Locator.Text?) {
    self.target = target?.highlight?.isEmpty == false ? target : nil
  }

  func match(in candidates: [Locator.Text]) -> TtsStartLocatorMatch {
    guard let target else { return .passthrough }
    guard let alignment = ttsUtteranceStartAlignment(
      target: target,
      candidates: candidates
    ) else { return .skip }
    self.target = nil
    return .start(
      index: alignment.index,
      characterOffset: alignment.characterOffset
    )
  }
}

final class StartLocatorContentTokenizer {
  private let paragraphs: Bool

  init(paragraphs: Bool = false) { self.paragraphs = paragraphs }
  private let startLocatorMatcher = TtsStartLocatorMatcher()
  private var target: Locator?

  func reset(target: Locator?) {
    self.target = target
    startLocatorMatcher.reset(target: target?.text)
  }

  func make(defaultLanguage: Language?) -> ContentTokenizer {
    let paragraphs = self.paragraphs
    let tokenize = makeTextContentTokenizer(
      defaultLanguage: defaultLanguage,
      textTokenizerFactory: { makeDefaultTextTokenizer(unit: paragraphs ? .paragraph : .sentence, language: $0) }
    )
    return { [weak self] element in
      let elements = try tokenize(element)
      return self?.trimToStartLocator(elements) ?? elements
    }
  }

  func trimToStartLocator(
    _ elements: [ContentElement]
  ) -> [ContentElement] {
    guard startLocatorMatcher.match(in: []) != .passthrough else {
      return elements
    }
    for index in elements.indices {
      guard var textElement = elements[index] as? TextContentElement,
            !textElement.segments.isEmpty else { continue }
      switch startLocatorMatcher.match(
        in: textElement.segments.map(\.locator.text)
      ) {
      case .passthrough:
        return elements
      case .skip:
        continue
      case let .start(startIndex, characterOffset):
        guard startIndex < textElement.segments.count else {
          return Array(elements.dropFirst(index + 1))
        }
        textElement.segments = Array(textElement.segments[startIndex...])
        if characterOffset > 0, let target {
          guard let clipped = clipTtsSegment(
            textElement.segments[0],
            at: characterOffset,
            anchoredAt: target
          ) else {
            self.target = nil
            textElement.segments.removeFirst()
            guard !textElement.segments.isEmpty else {
              return Array(elements.dropFirst(index + 1))
            }
            var result = Array(elements[index...])
            result[0] = textElement
            return result
          }
          textElement.segments[0] = clipped
        }
        self.target = nil
        var result = Array(elements[index...])
        result[0] = textElement
        return result
      }
    }
    return []
  }
}

private func clipTtsSegment(
  _ segment: TextContentElement.Segment,
  at normalizedCharacterOffset: Int,
  anchoredAt target: Locator
) -> TextContentElement.Segment? {
  let normalizedCharacters = normalizedTtsSourceCharacters(segment.text)
  guard normalizedCharacterOffset < normalizedCharacters.count else { return nil }
  let start = normalizedCharacters[normalizedCharacterOffset].sourceIndex
  let text = String(segment.text[start...])
  guard text.contains(where: { $0.isLetter || $0.isNumber }) else { return nil }

  var locator = target
  locator.locations.progression = nil
  locator.locations.otherLocations.removeValue(forKey: "domRange")
  locator.text = Locator.Text(
    after: segment.locator.text.after,
    before: target.text.before,
    highlight: text
  )
  return TextContentElement.Segment(
    locator: locator,
    text: text,
    attributes: segment.attributes
  )
}

private func normalizedTtsSourceCharacters(
  _ value: String
) -> [(character: Character, sourceIndex: String.Index)] {
  var result: [(character: Character, sourceIndex: String.Index)] = []
  var pendingWhitespace: String.Index?

  for index in value.indices {
    let character = value[index]
    if character.isWhitespace {
      if !result.isEmpty, pendingWhitespace == nil {
        pendingWhitespace = index
      }
      continue
    }
    if let whitespaceIndex = pendingWhitespace {
      result.append((" ", whitespaceIndex))
      pendingWhitespace = nil
    }
    result.append((character, index))
  }
  return result
}

@MainActor
final class EPUBTtsController: NSObject, PublicationSpeechSynthesizerDelegate {
  private static let decorationGroup = "tts"

  private let navigator: EPUBNavigatorViewController
  private let publication: Publication
  private let config: TtsEngineConfigRecord
  private let synthesizer: PublicationSpeechSynthesizer
  private let remoteEngine: RemoteTTSEngine?
  private let systemDelegate: SystemTtsUtteranceDelegate?
  private let startLocatorTokenizer: StartLocatorContentTokenizer
  private let onStateChange: ([String: Any]) -> Void
  private let onSynthesisCancel: ([String: Any]) -> Void
  private let shouldFollowText: () -> Bool
  private let onFollowTextNavigation: (UUID, Locator, Bool) -> Void
  private var stopRequested = false
  private var emitStoppedState = true
  private var highlightedLocator: Locator?
  private var followedLocator: Locator?
  private var currentUtterance: PublicationSpeechSynthesizer.Utterance?
  private var currentLocator: Locator?
  var playbackLocator: Locator? { currentLocator }
  private var remoteBufferingKey: RemoteTtsSpeechKey?
  private var sentenceNavigationPlaybackState = TtsSentenceNavigationPlaybackState()
  private var followTextTask: Task<Void, Never>?
  private var remotePrefetchTask: Task<Void, Never>?
  private var remotePrefetchAnchor: Locator?
  private var remotePrefetchRevision = 0
  private var remoteCommandTargets: [(MPRemoteCommand, Any)] = []

  init?(
    publication: Publication,
    navigator: EPUBNavigatorViewController,
    config: TtsEngineConfigRecord,
    onStateChange: @escaping ([String: Any]) -> Void,
    onSynthesisRequest: @escaping ([String: Any]) -> Void,
    onSynthesisCancel: @escaping ([String: Any]) -> Void,
    shouldFollowText: @escaping () -> Bool,
    onFollowTextNavigation: @escaping (UUID, Locator, Bool) -> Void
  ) {
    self.navigator = navigator
    self.publication = publication
    self.config = config
    self.onStateChange = onStateChange
    self.onSynthesisCancel = onSynthesisCancel
    self.shouldFollowText = shouldFollowText
    self.onFollowTextNavigation = onFollowTextNavigation
    let startLocatorTokenizer = StartLocatorContentTokenizer(paragraphs: config.granularity == "paragraph")
    self.startLocatorTokenizer = startLocatorTokenizer

    let engineFactory: PublicationSpeechSynthesizer.EngineFactory
    var bufferingHandler: ((RemoteTtsSpeechKey, Bool) -> Void)?
    var narrationLocator: (() -> Locator?)?
    if config.kind == "provider" {
      guard let profileId = config.profileId, !profileId.isEmpty,
            let voiceId = config.voiceId, !voiceId.isEmpty else { return nil }
      let engine = RemoteTTSEngine(
        profileId: profileId,
        voiceId: voiceId,
        speed: config.speed,
        pitch: config.pitch,
        onRequest: { request in
          var payload = request.dictionary
          if (config.adaptive || config.profileId == "narration"), let locator = narrationLocator?() {
            payload["locator"] = locatorToDict(locator)
          }
          onSynthesisRequest(payload)
        },
        onCancel: { requestIds in
          onSynthesisCancel(["requestIds": requestIds])
        },
        onBuffering: { key, buffering in bufferingHandler?(key, buffering) }
      )
      remoteEngine = engine
      systemDelegate = nil
      engineFactory = { engine }
    } else {
      let delegate = SystemTtsUtteranceDelegate(
        speed: config.speed,
        pitch: config.pitch
      )
      systemDelegate = delegate
      remoteEngine = nil
      engineFactory = { AVTTSEngine(delegate: delegate) }
    }

    let speechConfig = PublicationSpeechSynthesizer.Configuration(
      defaultLanguage: config.language.map { Language(code: .bcp47($0)) },
      voiceIdentifier: config.kind == "system" ? config.voiceId : nil
    )
    guard let synthesizer = PublicationSpeechSynthesizer(
      publication: publication,
      config: speechConfig,
      engineFactory: engineFactory,
      tokenizerFactory: { defaultLanguage in
        startLocatorTokenizer.make(defaultLanguage: defaultLanguage)
      }
    ) else { return nil }
    self.synthesizer = synthesizer
    narrationLocator = { [weak synthesizer] in
      switch synthesizer?.state {
      case let .playing(utterance, _), let .paused(utterance): return utterance.locator
      default: return nil
      }
    }
    super.init()
    synthesizer.delegate = self
    if config.singleUtterance {
      remoteEngine?.onUtteranceCompleted = { [weak self] in
        self?.stop(emitState: false)
        self?.onStateChange(["state": "ended"])
      }
    }
    bufferingHandler = { [weak self] key, buffering in
      self?.remoteBufferingChanged(key: key, buffering: buffering)
    }
  }

  func start(
    from locator: Locator?
  ) async {
    stopRequested = false
    activateAudioSessionAndRemoteCommands()
    updateNowPlayingInfo(isPlaying: true)
    onStateChange(["state": "loading"])
    let startLocator: Locator?
    if let locator {
      startLocator = locator
    } else {
      startLocator = await navigator.firstVisibleElementLocator()
    }
    invalidateRemotePrefetch()
    remoteEngine?.cancelAll()
    startLocatorTokenizer.reset(target: startLocator)
    synthesizer.start(from: startLocator)
  }

  func play() {
    switch synthesizer.state {
    case .stopped:
      Task { @MainActor [weak self] in await self?.start(from: nil) }
    case .paused:
      activateAudioSessionAndRemoteCommands()
      updateNowPlayingInfo(isPlaying: true)
      synthesizer.resume()
    case .playing:
      break
    }
  }

  func pause() {
    remoteEngine?.markPausing()
    synthesizer.pause()
  }

  func prepareForUserNavigation() {
    invalidateFollowTextNavigation()
  }

  func stop(emitState: Bool = true) {
    stopRequested = true
    emitStoppedState = emitState
    invalidateFollowTextNavigation()
    invalidateRemotePrefetch()
    remoteEngine?.cancelAll()
    synthesizer.stop()
    clearHighlight()
    teardownAudioSessionAndRemoteCommands()
  }

  func previous() {
    remoteEngine?.clearPausedState()
    sentenceNavigationPlaybackState.beginSentenceNavigation()
    synthesizer.previous()
  }

  func next() {
    remoteEngine?.clearPausedState()
    sentenceNavigationPlaybackState.beginSentenceNavigation()
    synthesizer.next()
  }

  func complete(_ completion: TtsSynthesisCompletionRecord) {
    remoteEngine?.complete(completion)
  }

  func publicationSpeechSynthesizer(
    _ synthesizer: PublicationSpeechSynthesizer,
    stateDidChange state: PublicationSpeechSynthesizer.State
  ) {
    switch state {
    case .stopped:
      let shouldEmitState = emitStoppedState
      let shouldClearHighlight = !stopRequested
      emitStoppedState = true
      invalidateRemotePrefetch()
      remoteEngine?.cancelAll()
      currentUtterance = nil
      currentLocator = nil
      remoteBufferingKey = nil
      sentenceNavigationPlaybackState.didStop()
      if shouldClearHighlight { clearHighlight() }
      teardownAudioSessionAndRemoteCommands()
      if shouldEmitState {
        onStateChange(["state": stopRequested ? "stopped" : "ended"])
      }

    case let .paused(utterance):
      let locator = currentUtterance == utterance
        ? currentLocator ?? ttsPlaybackTextLocator(utterance.locator)
        : ttsPlaybackTextLocator(utterance.locator)
      currentUtterance = utterance
      currentLocator = locator
      sentenceNavigationPlaybackState.didPause()
      updateNowPlayingInfo(isPlaying: false, subtitle: utterance.text)
      if config.singleUtterance { clearHighlight() } else { updateHighlight(at: locator) }
      scheduleRemotePrefetch(from: utterance.locator)
      followText(at: locator)
      onStateChange(statePayload("paused", utterance: utterance, locator: locator))

    case let .playing(utterance, range):
      if sentenceNavigationPlaybackState.didStartPlaying() {
        remoteEngine?.markPausing()
        synthesizer.pause()
        return
      }
      currentUtterance = utterance
      let locator = ttsPlaybackTextLocator(range ?? utterance.locator)
      currentLocator = locator
      updateNowPlayingInfo(isPlaying: true, subtitle: utterance.text)
      updateHighlight(at: locator)
      scheduleRemotePrefetch(from: utterance.locator)
      let buffering = remoteBufferingKey == speechKey(for: utterance)
      if !buffering { followText(at: locator) }
      onStateChange(
        statePayload(
          buffering ? "loading" : "playing",
          utterance: utterance,
          locator: locator
        )
      )
    }
  }

  func publicationSpeechSynthesizer(
    _ synthesizer: PublicationSpeechSynthesizer,
    utterance: PublicationSpeechSynthesizer.Utterance,
    didFailWithError error: PublicationSpeechSynthesizer.Error
  ) {
    clearHighlight()
    var payload = statePayload("error", utterance: utterance, locator: utterance.locator)
    switch error {
    case let .engine(.other(cause)):
      payload["error"] = cause.localizedDescription
    default:
      payload["error"] = String(describing: error)
    }
    onStateChange(payload)
  }

  private func statePayload(
    _ state: String,
    utterance: PublicationSpeechSynthesizer.Utterance,
    locator: Locator
  ) -> [String: Any] {
    [
      "state": state,
      "utterance": utterance.text,
      "locator": locatorToDict(locator),
      "canGoPrevious": true,
      "canGoNext": true,
    ]
  }

  private func updateHighlight(at locator: Locator) {
    guard highlightedLocator != locator else { return }
    highlightedLocator = locator
    let tint = config.highlightColor.flatMap(UIColor.fromCSS)
      ?? UIColor(red: 0.96, green: 0.78, blue: 0.67, alpha: 0.72)
    navigator.apply(
      decorations: [
        Decoration(
          id: "tts-current-sentence",
          locator: locator,
          style: .highlight(tint: tint)
        ),
      ],
      in: Self.decorationGroup
    )
  }

  private func followText(at locator: Locator) {
    guard shouldFollowText(), followedLocator != locator else { return }
    followTextTask?.cancel()
    followedLocator = locator
    followTextTask = Task { @MainActor [weak self] in
      guard let self, !Task.isCancelled, self.shouldFollowText() else { return }
      let navigationId = UUID()
      self.onFollowTextNavigation(navigationId, locator, true)
      defer {
        self.onFollowTextNavigation(navigationId, locator, false)
      }
      guard !Task.isCancelled, self.shouldFollowText() else { return }
      _ = await self.navigateToPlaybackLocator(
        locator,
        animated: false
      )
    }
  }

  func navigateToPlaybackLocator(
    _ locator: Locator,
    animated: Bool
  ) async -> Bool {
    if ttsFollowStaysInCurrentResource(
      currentHref: navigator.currentLocation?.href.string,
      targetHref: locator.href.string
    ), let json = try? locator.jsonString() {
      return await navigateToTtsLocatorIfNeeded(
        isVisible: {
          guard case let .success(value) = await self.navigator.evaluateJavaScript(
            readerTextLocatorVisibilityScript(locatorJSON: json)
          ), let result = value as? String else { return false }
          return result == "true"
        },
        navigate: {
          switch await self.navigator.evaluateJavaScript(
            "readium.scrollToLocator(\(json), \(animated));"
          ) {
          case let .success(value):
            return (value as? Bool) ?? false
          case .failure:
            return false
          }
        }
      )
    }

    return await navigator.go(
      to: locator,
      options: NavigatorGoOptions(animated: animated)
    )
  }

  private func remoteBufferingChanged(
    key: RemoteTtsSpeechKey,
    buffering: Bool
  ) {
    if buffering {
      remoteBufferingKey = key
    } else if remoteBufferingKey == key {
      remoteBufferingKey = nil
    }
    guard let utterance = currentUtterance,
          let locator = currentLocator,
          speechKey(for: utterance) == key else { return }
    if !buffering { followText(at: locator) }
    onStateChange(
      statePayload(
        buffering
          ? "loading"
          : (sentenceNavigationPlaybackState.isPaused ? "paused" : "playing"),
        utterance: utterance,
        locator: locator
      )
    )
  }

  private var configuredLanguage: Language? {
    config.language.map { Language(code: .bcp47($0)) }
  }

  private func speechKey(
    for utterance: PublicationSpeechSynthesizer.Utterance
  ) -> RemoteTtsSpeechKey {
    let language = utterance.language
      ?? configuredLanguage
      ?? publication.metadata.language
      ?? Language.current
    return RemoteTtsSpeechKey(text: utterance.text, language: language.code.bcp47)
  }

  private func scheduleRemotePrefetch(from anchor: Locator) {
    guard !config.adaptive, config.profileId != "narration" else { return }
    guard let remoteEngine else { return }
    guard remotePrefetchAnchor != anchor else { return }
    remotePrefetchAnchor = anchor
    remotePrefetchRevision += 1
    let revision = remotePrefetchRevision
    remotePrefetchTask?.cancel()
    remotePrefetchTask = Task { @MainActor [weak self, weak remoteEngine] in
      guard let self, let remoteEngine else { return }
      let window = await RemoteTtsPrefetchWindow.load(
        publication: self.publication,
        start: anchor,
        anchor: anchor,
        defaultLanguage: self.configuredLanguage
      )
      guard !Task.isCancelled,
            revision == self.remotePrefetchRevision,
            self.remoteEngine === remoteEngine else { return }
      remoteEngine.setPrefetchWindow(window)
      self.remotePrefetchTask = nil
    }
  }

  private func invalidateRemotePrefetch() {
    remotePrefetchRevision += 1
    remotePrefetchTask?.cancel()
    remotePrefetchTask = nil
    remotePrefetchAnchor = nil
  }

  private func invalidateFollowTextNavigation() {
    followTextTask?.cancel()
    followTextTask = nil
    followedLocator = nil
  }

  private func clearHighlight() {
    highlightedLocator = nil
    invalidateFollowTextNavigation()
    navigator.apply(decorations: [], in: Self.decorationGroup)
  }

  private func activateAudioSessionAndRemoteCommands() {
    let session = AVAudioSession.sharedInstance()
    try? session.setCategory(.playback, mode: .spokenAudio, options: [])
    try? session.setActive(true, options: [])
    guard remoteCommandTargets.isEmpty else { return }
    let center = MPRemoteCommandCenter.shared()
    let playTarget = center.playCommand.addTarget { [weak self] _ in
      Task { @MainActor in self?.play() }
      return .success
    }
    let pauseTarget = center.pauseCommand.addTarget { [weak self] _ in
      Task { @MainActor in self?.pause() }
      return .success
    }
    let toggleTarget = center.togglePlayPauseCommand.addTarget { [weak self] _ in
      Task { @MainActor in
        guard let self else { return }
        if case .playing = self.synthesizer.state {
          self.pause()
        } else {
          self.play()
        }
      }
      return .success
    }
    let nextTarget = center.nextTrackCommand.addTarget { [weak self] _ in
      Task { @MainActor in self?.next() }
      return .success
    }
    let prevTarget = center.previousTrackCommand.addTarget { [weak self] _ in
      Task { @MainActor in self?.previous() }
      return .success
    }
    center.playCommand.isEnabled = true
    center.pauseCommand.isEnabled = true
    center.togglePlayPauseCommand.isEnabled = true
    center.nextTrackCommand.isEnabled = true
    center.previousTrackCommand.isEnabled = true
    remoteCommandTargets = [
      (center.playCommand, playTarget),
      (center.pauseCommand, pauseTarget),
      (center.togglePlayPauseCommand, toggleTarget),
      (center.nextTrackCommand, nextTarget),
      (center.previousTrackCommand, prevTarget),
    ]
  }

  private func updateNowPlayingInfo(isPlaying: Bool, subtitle: String? = nil) {
    var info: [String: Any] = [
      MPMediaItemPropertyTitle: publication.metadata.title ?? "MyReader",
      MPNowPlayingInfoPropertyPlaybackRate: isPlaying ? 1.0 : 0.0,
    ]
    let authors = publication.metadata.authors.map(\.name).joined(separator: ", ")
    if !authors.isEmpty {
      info[MPMediaItemPropertyArtist] = authors
    }
    if let subtitle, !subtitle.isEmpty {
      info[MPMediaItemPropertyAlbumTitle] = subtitle
    }
    MPNowPlayingInfoCenter.default().nowPlayingInfo = info
  }

  private func teardownAudioSessionAndRemoteCommands() {
    for (command, target) in remoteCommandTargets {
      command.removeTarget(target)
    }
    remoteCommandTargets.removeAll()
    MPNowPlayingInfoCenter.default().nowPlayingInfo = nil
    try? AVAudioSession.sharedInstance().setActive(
      false,
      options: .notifyOthersOnDeactivation
    )
  }
}
