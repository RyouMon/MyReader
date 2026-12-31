import type { TtsPlaybackState } from "@my-reader/readium"
import { useTranslation } from "react-i18next"
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native"

import type { ReaderChromePalette } from "@/src/design/reader-chrome-palette"
import type { ReaderTtsViewportRelation } from "@/src/features/reader/tts/reader-tts"

import { ReaderFloatingIconButton } from "./ReaderFloatingIconButton"
import {
  READER_FLOATING_BUTTON_LEFT,
  READER_FLOATING_BUTTON_RIGHT,
  READER_FLOATING_BUTTON_SIZE,
  readerTtsControlLayout,
} from "./readerChromeConstants"

export type ReaderNarrationStatus = {
  analyzing: boolean
  speakerId?: string
  speakerName?: string
  speakerColor?: string
}

type Props = {
  bottomInset: number
  leftInset?: number
  rightInset?: number
  visible: boolean
  expanded: boolean
  state: TtsPlaybackState | null
  remote: boolean
  viewportRelation: ReaderTtsViewportRelation
  palette: ReaderChromePalette
  narrationStatus?: ReaderNarrationStatus
  onExpand: () => void
  onPlay: () => void
  onPause: () => void
  onPrevious: () => void
  onNext: () => void
  onStop: () => void
  onPlayFromCurrentPosition: () => void
  onReturnToPlaybackPosition: () => void
}

function canStepPlayback(
  busy: boolean,
  state: TtsPlaybackState | null,
  viewportRelation: ReaderTtsViewportRelation,
  canStep: boolean | undefined,
): boolean {
  if (busy || !state) return false
  if (viewportRelation !== null) return true
  return canStep !== false
}

export function ReaderTtsControls({
  bottomInset,
  leftInset = READER_FLOATING_BUTTON_LEFT,
  rightInset = READER_FLOATING_BUTTON_RIGHT,
  visible,
  expanded,
  state,
  remote,
  viewportRelation,
  palette,
  narrationStatus,
  onExpand,
  onPlay,
  onPause,
  onPrevious,
  onNext,
  onStop,
  onPlayFromCurrentPosition,
  onReturnToPlaybackPosition,
}: Props) {
  const { t } = useTranslation()
  const { width: windowWidth } = useWindowDimensions()
  const { left, right } = navigationActions({
    viewportRelation,
    onPrevious,
    onNext,
    onPlayFromCurrentPosition,
    onReturnToPlaybackPosition,
  })
  const busy = state?.state === "loading"
  const playing = state?.state === "playing"
  const loadingLabel = t(
    remote ? "reader.tts.states.generating" : "reader.tts.states.loading",
  )
  const playbackControlsVisible = visible && expanded
  const { anchorStep } = readerTtsControlLayout(
    windowWidth,
    leftInset,
    rightInset,
  )

  return (
    <View
      testID="reader-tts-player"
      accessibilityRole={playbackControlsVisible ? "toolbar" : undefined}
      accessibilityLabel={
        // Android retains its previous content description when set to null.
        playbackControlsVisible ? t("reader.tts.controls") : ""
      }
      pointerEvents="box-none"
      style={[styles.controls, { bottom: bottomInset }]}
    >
      <NarrationStatusPill
        status={narrationStatus}
        active={playing || state?.state === "paused"}
        expanded={expanded}
        leftInset={leftInset}
        visible={visible}
        palette={palette}
      />
      <ReaderFloatingIconButton
        accessibilityLabel={t(
          expanded ? "reader.tts.stop" : "reader.tts.openControls",
        )}
        icon={expanded ? "stop" : "tts"}
        onPress={expanded ? onStop : onExpand}
        palette={palette}
        position={{ left: leftInset, top: 0 }}
        visible={visible}
      />

      <ReaderFloatingIconButton
        testID="reader-tts-left-action"
        accessibilityLabel={t(left.label)}
        disabled={
          !canStepPlayback(busy, state, viewportRelation, state?.canGoPrevious)
        }
        icon={left.icon}
        onPress={left.onPress}
        palette={palette}
        position={{ left: leftInset + anchorStep, top: 0 }}
        visible={playbackControlsVisible}
      />

      <ReaderFloatingIconButton
        accessibilityLabel={
          busy
            ? loadingLabel
            : t(playing ? "reader.tts.pause" : "reader.tts.play")
        }
        icon={playing ? "pause" : "play"}
        loading={busy}
        onPress={playing ? onPause : onPlay}
        palette={palette}
        position={{
          left: leftInset + anchorStep * 2,
          top: 0,
        }}
        visible={playbackControlsVisible}
      />

      <ReaderFloatingIconButton
        testID="reader-tts-right-action"
        accessibilityLabel={t(right.label)}
        disabled={
          !canStepPlayback(busy, state, viewportRelation, state?.canGoNext)
        }
        icon={right.icon}
        onPress={right.onPress}
        palette={palette}
        position={{
          left: leftInset + anchorStep * 3,
          top: 0,
        }}
        visible={playbackControlsVisible}
      />
    </View>
  )
}

const styles = StyleSheet.create({
  controls: {
    position: "absolute",
    left: 0,
    right: 0,
    height: READER_FLOATING_BUTTON_SIZE,
  },
  statusPill: {
    position: "absolute",
    left: READER_FLOATING_BUTTON_LEFT,
    bottom: READER_FLOATING_BUTTON_SIZE + 8,
    maxWidth: 200,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
  },
  speakerDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  statusText: {
    fontSize: 12,
    lineHeight: 16,
  },
})

function NarrationStatusPill({
  status,
  active,
  expanded,
  leftInset,
  visible,
  palette,
}: {
  status?: ReaderNarrationStatus
  active: boolean
  expanded: boolean
  leftInset: number
  visible: boolean
  palette: ReaderChromePalette
}) {
  const { t } = useTranslation()
  if (!visible || !status) return null
  const speakerLabel =
    status.speakerId === "narrator"
      ? t("narration.narrator")
      : status.speakerName
  const label = status.analyzing
    ? t("narration.plan.analyzing")
    : active
      ? speakerLabel
      : undefined
  if (!label || (!expanded && !status.analyzing)) return null
  return (
    <View
      accessibilityLiveRegion="polite"
      pointerEvents="none"
      style={[
        styles.statusPill,
        {
          left: leftInset,
          backgroundColor: palette.bg,
          borderColor: palette.border,
        },
      ]}
    >
      {status.analyzing ? (
        <ActivityIndicator size="small" color={palette.accent} />
      ) : status.speakerColor ? (
        <View
          style={[styles.speakerDot, { backgroundColor: status.speakerColor }]}
        />
      ) : null}
      <Text
        numberOfLines={1}
        style={[styles.statusText, { color: palette.text }]}
      >
        {label}
      </Text>
    </View>
  )
}

function navigationActions({
  viewportRelation,
  onPrevious,
  onNext,
  onPlayFromCurrentPosition,
  onReturnToPlaybackPosition,
}: Pick<
  Props,
  | "viewportRelation"
  | "onPrevious"
  | "onNext"
  | "onPlayFromCurrentPosition"
  | "onReturnToPlaybackPosition"
>) {
  if (viewportRelation === "after") {
    return {
      left: {
        icon: "returnBackward",
        label: "reader.tts.returnToPlaybackPosition",
        onPress: onReturnToPlaybackPosition,
      },
      right: {
        icon: "fastForward",
        label: "reader.tts.playFromCurrentPosition",
        onPress: onPlayFromCurrentPosition,
      },
    } as const
  }
  if (viewportRelation === "before") {
    return {
      left: {
        icon: "rewind",
        label: "reader.tts.playFromCurrentPosition",
        onPress: onPlayFromCurrentPosition,
      },
      right: {
        icon: "returnForward",
        label: "reader.tts.returnToPlaybackPosition",
        onPress: onReturnToPlaybackPosition,
      },
    } as const
  }
  return {
    left: {
      icon: "previous",
      label: "reader.tts.previous",
      onPress: onPrevious,
    },
    right: { icon: "next", label: "reader.tts.next", onPress: onNext },
  } as const
}
