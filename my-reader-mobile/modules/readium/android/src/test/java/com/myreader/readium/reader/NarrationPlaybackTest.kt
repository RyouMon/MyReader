package com.myreader.readium.reader

import android.media.AudioAttributes
import android.media.AudioManager
import android.media.MediaPlayer
import com.myreader.readium.Types.TtsEngineConfigRecord
import io.mockk.mockk
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertSame
import android.media.PlaybackParams
import org.robolectric.annotation.Implements
import org.robolectric.annotation.Implementation
import android.speech.tts.TextToSpeech
import org.robolectric.shadows.ShadowTextToSpeech
import com.myreader.readium.Types.TtsTimingRecord
import android.os.Looper
import android.os.Bundle
import com.myreader.readium.Types.TtsPlaybackSegmentRecord
import com.myreader.readium.Types.TtsSynthesisCompletionRecord
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.readium.navigator.media.tts.TtsEngine
import org.readium.r2.shared.ExperimentalReadiumApi
import org.readium.r2.shared.publication.Locator
import org.readium.r2.shared.util.Url
import org.readium.r2.shared.util.mediatype.MediaType
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.annotation.LooperMode
import org.robolectric.shadows.ShadowMediaPlayer
import org.robolectric.shadows.util.DataSource
import org.robolectric.shadow.api.Shadow

@OptIn(ExperimentalReadiumApi::class)
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], shadows = [NarrationMediaPlayerShadow::class])
@LooperMode(LooperMode.Mode.PAUSED)
class NarrationPlaybackTest {
  private class Events : TtsEngine.Listener<RemoteTtsError> {
    val events = mutableListOf<String>()
    val ranges = mutableListOf<IntRange>()
    override fun onStart(requestId: TtsEngine.RequestId) { events += "start" }
    override fun onRange(requestId: TtsEngine.RequestId, range: IntRange) { ranges += range }
    override fun onInterrupted(requestId: TtsEngine.RequestId) { events += "interrupted" }
    override fun onFlushed(requestId: TtsEngine.RequestId) { events += "flushed" }
    override fun onDone(requestId: TtsEngine.RequestId) { events += "done" }
    override fun onError(requestId: TtsEngine.RequestId, error: RemoteTtsError) { events += error.message }
  }

  @Test
  fun narration_does_not_request_sentence_prefetch_outside_the_reading_plan() {
    val requests = mutableListOf<RemoteTtsSynthesisRequest>()
    val cancelled = mutableListOf<String>()
    val engine = engine(requests, cancelled)
    val upcoming = RemoteTtsPrefetchUtterance(
      RemoteTtsSpeechKey("Next speaker.", "en"),
      Locator(requireNotNull(Url("chapter.xhtml")), MediaType.XHTML),
    )
    engine.setPrefetchWindow(listOf(upcoming))
    assertTrue(requests.isEmpty())
    engine.speak(TtsEngine.RequestId("current"), "Current speaker.", null)
    engine.setPrefetchWindow(listOf(upcoming))
    assertEquals(listOf("Current speaker."), requests.map { it.key.text })
    assertTrue(cancelled.isEmpty())
    engine.close()
  }

  @Test
  fun single_utterance_completion_does_not_advance_the_navigator() {
    val players = mutableListOf<MediaPlayer>()
    ShadowMediaPlayer.setCreateListener { player, _ -> players += player }
    ShadowMediaPlayer.addMediaInfo(DataSource.toDataSource("/fixture.wav"), ShadowMediaPlayer.MediaInfo(1000, 0))
    val requests = mutableListOf<RemoteTtsSynthesisRequest>()
    val events = Events()
    var completed = 0
    val engine = RemoteTtsEngine(RuntimeEnvironment.getApplication(), "narration", "narration", RemoteTtsPreferences(),
      onRequest = { requests += it }, onCancel = {}, onBuffering = { _, _ -> }, onUtteranceCompleted = { completed += 1 })
    engine.setListener(events)
    engine.speak(TtsEngine.RequestId("source"), "Hello.", null)
    engine.complete(TtsSynthesisCompletionRecord(requestId = requests.single().requestId, path = "/fixture.wav"))
    shadowOf(Looper.getMainLooper()).idle()
    assertEquals(0, completed)
    shadowOf(players.single()).invokeCompletionListener()
    assertEquals(1, completed)
    assertEquals(listOf("start"), events.events)
    assertEquals(listOf(0 until 6), events.ranges)
    engine.close()
  }

  @Test
  @Config(shadows = [NarrationMediaPlayerShadow::class, ControlledNarrationSpeechShadow::class])
  fun system_voice_ranges_use_source_offsets_and_stale_callbacks_are_ignored() {
    val requests = mutableListOf<RemoteTtsSynthesisRequest>()
    val events = Events()
    val engine = engine(requests)
    engine.setListener(events)
    engine.speak(TtsEngine.RequestId("source"), "Hi there", null)
    engine.complete(TtsSynthesisCompletionRecord(requestId = requests.single().requestId, segments = listOf(
      TtsPlaybackSegmentRecord(text = "Hi ", endUtf16 = 3, systemVoiceId = ""),
      TtsPlaybackSegmentRecord(text = "there", startUtf16 = 3, endUtf16 = 8, systemVoiceId = ""),
    )))
    val speech = Shadow.extract<ControlledNarrationSpeechShadow>(ShadowTextToSpeech.getLastTextToSpeechInstance())
    speech.onInitListener.onInit(TextToSpeech.SUCCESS)
    shadowOf(Looper.getMainLooper()).idle()
    val first = speech.utteranceIds.single()
    val listener = speech.utteranceProgressListener
    listener.onStart(first)
    listener.onDone(first)
    shadowOf(Looper.getMainLooper()).idle()
    val second = speech.utteranceIds.last()
    assertEquals(2, speech.utteranceIds.size)
    listener.onStart(second)
    listener.onRangeStart(first, 0, 2, 0)
    listener.onRangeStart(second, 1, 4, 0)
    shadowOf(Looper.getMainLooper()).idle()
    assertEquals(listOf(4 until 7), events.ranges)
    assertEquals(listOf("start"), events.events)

    engine.stop()
    listener.onRangeStart(second, 0, 5, 0)
    listener.onDone(second)
    shadowOf(Looper.getMainLooper()).idle()
    assertEquals(listOf(4 until 7), events.ranges)
    assertEquals(listOf("start", "interrupted"), events.events)
    engine.close()
  }

  @Test
  @Config(shadows = [ControlledNarrationSpeechShadow::class])
  fun system_voice_failure_only_fails_the_active_utterance() {
    val requests = mutableListOf<RemoteTtsSynthesisRequest>()
    val events = Events()
    val engine = engine(requests)
    engine.setListener(events)
    engine.speak(TtsEngine.RequestId("source"), "Hi", null)
    engine.complete(TtsSynthesisCompletionRecord(requestId = requests.single().requestId, segments = listOf(
      TtsPlaybackSegmentRecord(text = "Hi", endUtf16 = 2, systemVoiceId = ""),
    )))
    val speech = Shadow.extract<ControlledNarrationSpeechShadow>(ShadowTextToSpeech.getLastTextToSpeechInstance())
    speech.onInitListener.onInit(TextToSpeech.SUCCESS)
    shadowOf(Looper.getMainLooper()).idle()
    val listener = speech.utteranceProgressListener
    listener.onError("stale")
    shadowOf(Looper.getMainLooper()).idle()
    assertTrue(events.events.isEmpty())
    listener.onError(speech.utteranceIds.single())
    shadowOf(Looper.getMainLooper()).idle()
    assertEquals(listOf("TTS_SYSTEM_FAILED"), events.events)
    assertTrue(speech.isStopped)
    engine.close()
  }

  @Test
  fun advances_the_source_only_after_all_voice_segments_and_offsets_ranges() {
    val players = mutableListOf<MediaPlayer>()
    ShadowMediaPlayer.setCreateListener { player, _ -> players += player }
    ShadowMediaPlayer.addMediaInfo(DataSource.toDataSource("/fixture.wav"), ShadowMediaPlayer.MediaInfo(1000, 0))
    val requests = mutableListOf<RemoteTtsSynthesisRequest>()
    val events = Events()
    val engine = engine(requests)
    engine.setListener(events)
    engine.speak(TtsEngine.RequestId("source"), "她说：你好😀", null)
    engine.complete(TtsSynthesisCompletionRecord(requestId = requests.single().requestId, segments = listOf(segment("她说：", 0, 3), segment("你好😀", 3, 7))))
    shadowOf(Looper.getMainLooper()).idle()
    assertEquals(listOf("start"), events.events)
    shadowOf(players[0]).invokeCompletionListener()
    shadowOf(Looper.getMainLooper()).idle()
    assertEquals(2, players.size)
    assertEquals(listOf("start"), events.events)
    shadowOf(players[1]).invokeCompletionListener()
    assertEquals(listOf("start", "done"), events.events)
    assertEquals(listOf(0 until 3, 3 until 7), events.ranges)
    engine.close()
  }

  @Test
  fun partial_audio_waits_for_more_without_replaying_or_finishing_early() {
    val players = mutableListOf<MediaPlayer>()
    ShadowMediaPlayer.setCreateListener { player, _ -> players += player }
    ShadowMediaPlayer.addMediaInfo(DataSource.toDataSource("/fixture.wav"), ShadowMediaPlayer.MediaInfo(1000, 0))
    val requests = mutableListOf<RemoteTtsSynthesisRequest>()
    val events = Events()
    val engine = engine(requests)
    engine.setListener(events)
    engine.speak(TtsEngine.RequestId("source"), "One. Two. Three.", null)
    val first = segment("One. ", 0, 5)
    val second = segment("Two. ", 5, 10)
    val third = segment("Three.", 10, 16)
    val id = requests.single().requestId
    engine.complete(TtsSynthesisCompletionRecord(requestId = id, segments = listOf(first), isFinal = false))
    shadowOf(Looper.getMainLooper()).idle()
    shadowOf(players[0]).invokeCompletionListener()
    assertEquals(listOf("start"), events.events)
    engine.complete(TtsSynthesisCompletionRecord(requestId = id, segments = listOf(first, second), isFinal = false))
    shadowOf(Looper.getMainLooper()).idle()
    assertEquals(2, players.size)
    engine.complete(TtsSynthesisCompletionRecord(requestId = id, segments = listOf(first, second, third), isFinal = true))
    assertEquals(2, players.size)
    shadowOf(players[1]).invokeCompletionListener()
    shadowOf(Looper.getMainLooper()).idle()
    assertEquals(3, players.size)
    assertEquals(listOf("start"), events.events)
    shadowOf(players[2]).invokeCompletionListener()
    assertEquals(listOf("start", "done"), events.events)
    assertEquals(listOf(0 until 5, 5 until 10, 10 until 16), events.ranges)
    engine.close()
  }

  @Test
  fun cancelling_partial_audio_cancels_remaining_synthesis() {
    ShadowMediaPlayer.addMediaInfo(DataSource.toDataSource("/fixture.wav"), ShadowMediaPlayer.MediaInfo(1000, 0))
    val requests = mutableListOf<RemoteTtsSynthesisRequest>()
    val cancelled = mutableListOf<String>()
    val engine = engine(requests, cancelled)
    engine.speak(TtsEngine.RequestId("source"), "One. Two.", null)
    val completion = TtsSynthesisCompletionRecord(requestId = requests.single().requestId, segments = listOf(segment("One. ", 0, 5)), isFinal = false)
    engine.complete(completion)
    shadowOf(Looper.getMainLooper()).idle()
    engine.stop()
    assertEquals(listOf(completion.requestId), cancelled)
    engine.complete(completion)
    engine.close()
  }

  @Test
  fun stop_cancels_pending_analysis_and_ignores_late_audio() {
    val requests = mutableListOf<RemoteTtsSynthesisRequest>()
    val cancelled = mutableListOf<String>()
    val events = Events()
    val engine = engine(requests, cancelled)
    engine.setListener(events)
    engine.speak(TtsEngine.RequestId("source"), "hello", null)
    engine.cancelAll()
    engine.complete(TtsSynthesisCompletionRecord(requestId = requests.single().requestId, path = "/missing.wav"))
    assertEquals(listOf(requests.single().requestId), cancelled)
    assertEquals(listOf("flushed"), events.events)
    assertTrue(events.ranges.isEmpty())
    engine.close()
  }

  @Test
  fun speech_focus_is_released_after_failed_start_and_on_close() = runTest {
    val app = RuntimeEnvironment.getApplication()
    val audio = shadowOf(requireNotNull(app.getSystemService(AudioManager::class.java)))
    val states = mutableListOf<String>()
    val controller = EpubTtsController(
      application = app, publication = mockk(), visualNavigator = mockk(), scope = this,
      config = TtsEngineConfigRecord(kind = "provider", profileId = null),
      onStateChange = { states += it["state"].toString() },
      onSynthesisRequest = {}, onSynthesisCancel = {}, navigateForFollow = {},
      shouldFollowText = { false }, onFollowTextNavigation = { _, _, _ -> },
    )
    controller.start(Locator(requireNotNull(Url("chapter.xhtml")), MediaType.XHTML))
    assertEquals(listOf("loading", "error"), states)
    val failed = audio.lastAudioFocusRequest.audioFocusRequest
    assertEquals(AudioAttributes.CONTENT_TYPE_SPEECH, failed.audioAttributes.contentType)
    assertSame(failed, audio.lastAbandonedAudioFocusRequest)

    controller.play()
    val retry = audio.lastAudioFocusRequest.audioFocusRequest
    assertTrue(retry !== failed)
    audio.lastAudioFocusRequest.listener.onAudioFocusChange(AudioManager.AUDIOFOCUS_LOSS_TRANSIENT)
    controller.close()
    assertSame(retry, audio.lastAbandonedAudioFocusRequest)
    assertEquals("stopped", states.last())
  }

  @Test
  fun leaving_paused_speech_cancels_pending_synthesis_exactly_once() {
    val requests = mutableListOf<RemoteTtsSynthesisRequest>()
    val cancelled = mutableListOf<String>()
    val engine = engine(requests, cancelled)
    engine.speak(TtsEngine.RequestId("first"), "First.", null)
    engine.markPausing()
    engine.stop()
    assertTrue(cancelled.isEmpty())
    engine.clearPausedState()
    engine.clearPausedState()
    assertEquals(listOf(requests.first().requestId), cancelled)

    engine.speak(TtsEngine.RequestId("second"), "Second.", null)
    engine.markPausing()
    engine.stop()
    engine.speak(TtsEngine.RequestId("third"), "Third.", null)
    assertEquals(requests.take(2).map { it.requestId }, cancelled)
    engine.close()
    assertEquals(requests.map { it.requestId }, cancelled)
  }

  @Test
  fun pausing_multi_segment_narration_resumes_at_interrupted_segment_without_resynthesizing() {
    val players = mutableListOf<MediaPlayer>()
    ShadowMediaPlayer.setCreateListener { player, _ -> players += player }
    ShadowMediaPlayer.addMediaInfo(DataSource.toDataSource("/fixture.wav"), ShadowMediaPlayer.MediaInfo(1000, 0))
    val requests = mutableListOf<RemoteTtsSynthesisRequest>()
    val events = Events()
    val engine = engine(requests)
    engine.setListener(events)
    engine.speak(TtsEngine.RequestId("source-1"), "她说：你好", null)
    engine.complete(
      TtsSynthesisCompletionRecord(
        requestId = requests.single().requestId,
        segments = listOf(segment("她说：", 0, 3), segment("你好", 3, 5)),
      ),
    )
    shadowOf(Looper.getMainLooper()).idle()
    // Complete segment 0 so segment 1 starts playing, then pause.
    shadowOf(players[0]).invokeCompletionListener()
    shadowOf(Looper.getMainLooper()).idle()
    assertEquals(2, players.size)
    assertEquals(listOf(0 until 3, 3 until 5), events.ranges)

    shadowOf(players[1]).setCurrentPosition(350)
    engine.markPausing()
    engine.stop()
    assertEquals(1, requests.size)

    // Resuming the same utterance text should replay from segment 1 instead of segment 0 or re-requesting synthesis.
    engine.speak(TtsEngine.RequestId("source-2"), "她说：你好", null)
    shadowOf(Looper.getMainLooper()).idle()
    assertEquals(1, requests.size)
    assertEquals(3, players.size)
    assertEquals(350, players[2].currentPosition)
    assertEquals(listOf(0 until 3, 3 until 5, 3 until 5), events.ranges)
    shadowOf(players[2]).invokeCompletionListener()
    assertEquals(listOf("start", "interrupted", "start", "done"), events.events)
    engine.close()
  }

  @Test
  fun rejects_a_segment_that_rewrites_original_text() {
    val requests = mutableListOf<RemoteTtsSynthesisRequest>()
    val events = Events()
    val engine = engine(requests)
    engine.setListener(events)
    engine.speak(TtsEngine.RequestId("source"), "hello", null)
    engine.complete(TtsSynthesisCompletionRecord(requestId = requests.single().requestId, segments = listOf(segment("edited", 0, 5))))
    assertEquals(listOf("NARRATION_PLAN_INVALID"), events.events)
    assertTrue(events.ranges.isEmpty())
    engine.close()
  }

  @Test
  fun system_voice_and_provider_audio_share_one_source_completion() {
    val players = mutableListOf<MediaPlayer>()
    ShadowMediaPlayer.setCreateListener { player, _ -> players += player }
    ShadowMediaPlayer.addMediaInfo(DataSource.toDataSource("/fixture.wav"), ShadowMediaPlayer.MediaInfo(1000, 0))
    val requests = mutableListOf<RemoteTtsSynthesisRequest>()
    val events = Events()
    val engine = engine(requests)
    engine.setListener(events)
    engine.speak(TtsEngine.RequestId("source"), "Hi there", null)
    engine.complete(TtsSynthesisCompletionRecord(requestId = requests.single().requestId, segments = listOf(
      TtsPlaybackSegmentRecord(text = "Hi ", startUtf16 = 0, endUtf16 = 3, systemVoiceId = ""),
      TtsPlaybackSegmentRecord(text = "there", startUtf16 = 3, endUtf16 = 8, path = "/fixture.wav", playbackRate = 1.5, timings = listOf(TtsTimingRecord(startUtf16 = 0, endUtf16 = 2, startMs = 0.0, endMs = 20.0)))
    )))
    val speech = ShadowTextToSpeech.getLastTextToSpeechInstance()
    val shadow = shadowOf(speech)
    shadow.onInitListener.onInit(TextToSpeech.SUCCESS)
    shadowOf(Looper.getMainLooper()).idle()
    assertEquals("Hi ", shadow.lastSpokenText)
    assertEquals(listOf("start"), events.events)
    assertEquals(1, players.size)
    assertTrue(events.ranges.contains(3 until 5))
    assertEquals(1.5f, players.single().playbackParams.speed, 0.0f)
    shadowOf(players.single()).invokeCompletionListener()
    assertEquals(listOf("start", "done"), events.events)
    engine.close()
    assertTrue(shadow.isShutdown)
  }

  @Test
  fun unavailable_system_voice_reports_failure_and_stop_still_flushes() {
    val requests = mutableListOf<RemoteTtsSynthesisRequest>()
    val events = Events()
    val engine = engine(requests)
    engine.setListener(events)
    engine.speak(TtsEngine.RequestId("source"), "Hi", null)
    engine.complete(TtsSynthesisCompletionRecord(requestId = requests.single().requestId, segments = listOf(TtsPlaybackSegmentRecord(text = "Hi", endUtf16 = 2, systemVoiceId = ""))))
    shadowOf(ShadowTextToSpeech.getLastTextToSpeechInstance()).onInitListener.onInit(TextToSpeech.ERROR)
    shadowOf(Looper.getMainLooper()).idle()
    assertEquals(listOf("TTS_SYSTEM_UNAVAILABLE"), events.events)
    engine.close()
  }

  private fun engine(requests: MutableList<RemoteTtsSynthesisRequest>, cancelled: MutableList<String> = mutableListOf()) =
    RemoteTtsEngine(RuntimeEnvironment.getApplication(), "narration", "narration", RemoteTtsPreferences(),
      onRequest = { requests += it }, onCancel = { cancelled += it }, onBuffering = { _, _ -> })

  private fun segment(text: String, start: Int, end: Int) = TtsPlaybackSegmentRecord(text = text, startUtf16 = start, endUtf16 = end, path = "/fixture.wav")
}

// Robolectric does not implement MediaPlayer's playback parameters.
@Implements(MediaPlayer::class)
class NarrationMediaPlayerShadow : ShadowMediaPlayer() {
  private var params = PlaybackParams().allowDefaults()
  @Implementation
  protected fun getPlaybackParams(): PlaybackParams = params
  @Implementation
  protected fun setPlaybackParams(value: PlaybackParams) { params = value }
}

// Drive callbacks explicitly so tests can exercise in-flight and stale utterances.
@Implements(TextToSpeech::class)
class ControlledNarrationSpeechShadow : ShadowTextToSpeech() {
  val utteranceIds = mutableListOf<String>()

  @Implementation
  override fun speak(text: CharSequence, queueMode: Int, params: Bundle?, utteranceId: String?): Int {
    utteranceIds += requireNotNull(utteranceId)
    return TextToSpeech.SUCCESS
  }
}
