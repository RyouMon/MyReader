import {
  tts as readiumTts,
  type TtsVoice as SystemTtsVoice,
} from "@my-reader/readium"
import { ttsVoiceLabel } from "@my-reader/tools/tts-voice-names"
import { useFocusEffect } from "expo-router"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { useTranslation } from "react-i18next"
import { ActivityIndicator, StyleSheet } from "react-native"

import {
  FormSlider,
  type ListMenuAction,
  ListMenuRow,
  Screen,
  SectionCard,
  SectionLabel,
} from "@/src/components"
import { TtsPreviewButton } from "@/src/components/tts-preview-controls"
import { VoiceSelect } from "@/src/components/ui/voice-select"
import { showErrorAlert } from "@/src/constants/alert-with-status-bar"
import { ttsMaximumPlaybackSpeed } from "@/src/constants/tts"
import { useThemePalette } from "@/src/design/tokens"
import { useTtsPreview } from "@/src/domain/tts/use-tts-preview"
import { errorMessage } from "@/src/i18n/error-message"
import {
  getTtsConfig,
  listTtsVoices,
  type MobileTtsConfig,
  setTtsDefaultEngine,
  setTtsPlayback,
  setTtsVoice,
  type TtsPlayback,
  type TtsVoice,
} from "@/src/services/core/tts"
import { Text, View } from "@/tw"
import { TtsArchetypeVoicesSection } from "./tts-archetype-voices"

const DEFAULT_VOICE_LANGUAGE = "und"
const PREVIEW_LANGUAGE = "en"
function engineKey(config: MobileTtsConfig): string {
  return config.defaultEngine.kind === "provider"
    ? `provider:${config.defaultEngine.profileId}`
    : "system"
}

function voiceLabel(
  availableVoices: SystemTtsVoice[],
  selectedVoiceId: string | undefined,
  automaticLabel: string,
  locale: string,
) {
  const voice = availableVoices.find((voice) => voice.id === selectedVoiceId)
  return ttsVoiceLabel(
    voice?.name ?? selectedVoiceId ?? automaticLabel,
    undefined,
    voice?.language,
    locale,
  )
}

function TtsPlaybackSection({
  playback,
  selectedProfile,
  onPersistPlayback,
}: {
  playback: TtsPlayback
  selectedProfile: MobileTtsConfig["profiles"][number] | undefined
  onPersistPlayback: (patch: Partial<TtsPlayback>) => Promise<void>
}) {
  const { t } = useTranslation()
  const palette = useThemePalette()
  const maxSpeed = ttsMaximumPlaybackSpeed(selectedProfile)
  return (
    <View className="gap-3">
      <SectionLabel>{t("settings.tts.playbackSection")}</SectionLabel>
      <SectionCard>
        <View
          className="py-3.5"
          style={{
            borderBottomColor: palette.borderStrong,
            borderBottomWidth: StyleSheet.hairlineWidth,
          }}
        >
          <FormSlider
            label={t("settings.tts.defaultSpeed")}
            value={Math.min(playback.speed, maxSpeed)}
            min={0.5}
            max={maxSpeed}
            step={0.1}
            formatValue={(value) => `${Number(value.toFixed(1))}×`}
            onChange={(speed) => void onPersistPlayback({ speed })}
          />
        </View>
        <View className="py-3.5">
          <FormSlider
            label={t("settings.tts.defaultPitch")}
            disabled={Boolean(selectedProfile)}
            value={playback.pitch}
            min={0.5}
            max={2}
            step={0.1}
            formatValue={(value) => `${Number(value.toFixed(1))}`}
            onChange={(pitch) => void onPersistPlayback({ pitch })}
          />
        </View>
      </SectionCard>
      {selectedProfile ? (
        <Text
          className="px-4 text-xs leading-5"
          style={{ color: palette.textMuted }}
        >
          {t("settings.tts.pitchProviderHint")}
        </Text>
      ) : null}
    </View>
  )
}

export default function TtsSettingsScreen() {
  const { t, i18n } = useTranslation()
  const previewLanguage =
    i18n?.resolvedLanguage || i18n?.language || PREVIEW_LANGUAGE
  const palette = useThemePalette()
  const [config, setConfig] = useState<MobileTtsConfig | null>(null)
  const [voices, setVoices] = useState<SystemTtsVoice[]>([])
  const [voicesLoading, setVoicesLoading] = useState(false)
  const systemVoicesLoadedRef = useRef(false)

  const loadConfig = useCallback(async () => {
    try {
      setConfig(await getTtsConfig())
    } catch (error) {
      showErrorAlert(t("settings.tts.loadFailed"), errorMessage(error))
    }
  }, [t])

  const selectedProfile =
    config?.defaultEngine.kind === "provider"
      ? config.profiles.find(
          (profile) => profile.id === config.defaultEngine.profileId,
        )
      : undefined
  const selectedEngineKey = config ? engineKey(config) : "system"
  const [qwenVoices, setQwenVoices] = useState<{
    profileId: string
    voices: TtsVoice[]
  } | null>(null)
  const qwenProfileId =
    selectedProfile?.kind === "qwen" ? selectedProfile.id : undefined
  const qwenRevision = selectedProfile?.revision
  useEffect(() => {
    if (!qwenProfileId) return
    setQwenVoices(null)
    let active = true
    void listTtsVoices(qwenProfileId)
      .then((voices) => {
        if (active) setQwenVoices({ profileId: qwenProfileId, voices })
      })
      .catch(() => {
        if (active) setQwenVoices(null)
      })
    return () => {
      active = false
    }
  }, [qwenProfileId, qwenRevision])
  const selectedEngineLabel = selectedProfile
    ? `${selectedProfile.name}/${selectedProfile.model}`
    : t("settings.tts.systemEngine")
  const selectedVoice = config?.voices.find((voice) => {
    if (voice.language.toLowerCase() !== DEFAULT_VOICE_LANGUAGE) return false
    if (config.defaultEngine.kind === "system") return voice.engine === "system"
    return (
      voice.engine === "provider" &&
      voice.profileId === config.defaultEngine.profileId
    )
  })
  const availableVoices = useMemo(
    () =>
      selectedProfile
        ? qwenVoices?.profileId === selectedProfile.id
          ? qwenVoices.voices.map((voice) => ({
              ...voice,
              name: ttsVoiceLabel(voice.id, selectedProfile.voiceNames),
            }))
          : selectedProfile.voices.map((id) => ({
              id,
              name: ttsVoiceLabel(id, selectedProfile.voiceNames),
              language: "mul",
            }))
        : voices,
    [selectedProfile, voices, qwenVoices],
  )
  const selectedVoiceId =
    selectedVoice?.voiceId ??
    (selectedProfile ? availableVoices[0]?.id : undefined)
  const selectedVoiceLabel = voiceLabel(
    availableVoices,
    selectedVoiceId,
    t("settings.tts.automaticVoice"),
    previewLanguage,
  )

  const handlePreviewError = useCallback(
    (error: unknown) => {
      showErrorAlert(t("settings.tts.previewFailed"), errorMessage(error))
    },
    [t],
  )
  const {
    start: preview,
    state: previewState,
    previewVoiceId,
    stop: stopPreview,
  } = useTtsPreview({
    config,
    language: previewLanguage,
    text: t("settings.tts.previewText"),
    voiceId: selectedVoiceId,
    voiceLanguage: availableVoices.find((voice) => voice.id === selectedVoiceId)
      ?.language,
    onError: handlePreviewError,
  })

  useFocusEffect(
    useCallback(() => {
      void loadConfig()
      return () => stopPreview()
    }, [loadConfig, stopPreview]),
  )

  const engineActions = useMemo<ListMenuAction[]>(() => {
    if (!config) return []
    return [
      {
        id: "engine:system",
        title: t("settings.tts.systemEngine"),
        state: selectedEngineKey === "system" ? "on" : "off",
      },
      ...config.profiles.map(
        (profile): ListMenuAction => ({
          id: `engine:provider:${profile.id}`,
          title: `${profile.name}/${profile.model}`,
          state: selectedEngineKey === `provider:${profile.id}` ? "on" : "off",
        }),
      ),
    ]
  }, [config, selectedEngineKey, t])

  const voiceActions = useMemo<ListMenuAction[]>(() => {
    const actions = availableVoices.map(
      (voice): ListMenuAction => ({
        id: `voice:${encodeURIComponent(voice.id)}`,
        state: voice.id === selectedVoiceId ? "on" : "off",
        title: ttsVoiceLabel(
          voice.name,
          undefined,
          voice.language,
          previewLanguage,
        ),
      }),
    )
    if (selectedProfile) return actions
    return [
      {
        id: "voice:automatic",
        title: t("settings.tts.automaticVoice"),
        state: selectedVoiceId ? "off" : "on",
      },
      ...actions,
    ]
  }, [availableVoices, previewLanguage, selectedProfile, selectedVoiceId, t])

  const refreshVoices = useCallback(async (): Promise<SystemTtsVoice[]> => {
    if (!config) return []
    setVoicesLoading(true)
    try {
      const loaded = await readiumTts.getSystemVoices()
      setVoices(loaded)
      return loaded
    } catch (error) {
      setVoices([])
      showErrorAlert(t("settings.tts.voiceLoadFailed"), errorMessage(error))
      return []
    } finally {
      setVoicesLoading(false)
    }
  }, [config, t])

  useEffect(() => {
    if (
      config?.defaultEngine.kind !== "system" ||
      voices.length > 0 ||
      voicesLoading ||
      systemVoicesLoadedRef.current
    ) {
      return
    }
    systemVoicesLoadedRef.current = true
    void refreshVoices()
  }, [config?.defaultEngine.kind, refreshVoices, voices.length, voicesLoading])

  const applyEngine = useCallback(
    async (key: string) => {
      if (!config || key === selectedEngineKey) return
      stopPreview()
      setVoices([])
      if (key === "system") systemVoicesLoadedRef.current = false
      try {
        const next = key.startsWith("provider:")
          ? await setTtsDefaultEngine({
              kind: "provider",
              profileId: key.slice("provider:".length),
            })
          : await setTtsDefaultEngine({ kind: "system" })
        setConfig(next)
      } catch (error) {
        showErrorAlert(t("settings.tts.saveFailed"), errorMessage(error))
      }
    },
    [config, selectedEngineKey, stopPreview, t],
  )

  const handleEngineAction = useCallback(
    (event: { nativeEvent: { event: string } }) => {
      const key = event.nativeEvent.event.replace("engine:", "")
      void applyEngine(key)
    },
    [applyEngine],
  )

  const handleVoiceAction = useCallback(
    async (event: { nativeEvent: { event: string } }) => {
      if (!config) return
      const voiceId = decodeURIComponent(
        event.nativeEvent.event.replace("voice:", ""),
      )
      stopPreview()
      try {
        setConfig(
          await setTtsVoice(
            DEFAULT_VOICE_LANGUAGE,
            voiceId === "automatic"
              ? undefined
              : {
                  language: DEFAULT_VOICE_LANGUAGE,
                  engine: config.defaultEngine.kind,
                  profileId: config.defaultEngine.profileId,
                  voiceId,
                },
          ),
        )
      } catch (error) {
        showErrorAlert(t("settings.tts.saveFailed"), errorMessage(error))
      }
    },
    [config, stopPreview, t],
  )

  const persistPlayback = useCallback(
    async (patch: Partial<TtsPlayback>) => {
      if (!config) return
      try {
        setConfig(await setTtsPlayback({ ...config.playback, ...patch }))
      } catch (error) {
        showErrorAlert(t("settings.tts.saveFailed"), errorMessage(error))
        void loadConfig()
      }
    },
    [config, loadConfig, t],
  )

  if (!config) {
    return (
      <Screen scrollEnabled={false}>
        <View className="flex-1 items-center justify-center py-20">
          <ActivityIndicator color={palette.primary} />
        </View>
      </Screen>
    )
  }

  return (
    <Screen>
      <SectionCard>
        <ListMenuRow
          title={t("settings.tts.engine")}
          titleWeight="normal"
          value={selectedEngineLabel}
          actions={engineActions}
          isAnchoredToRight
          onPressAction={handleEngineAction}
        />
        <VoiceSelect
          triggerVariant="row"
          label={t("settings.tts.voice")}
          value={selectedVoiceLabel}
          actions={voiceActions}
          previewVoiceId={
            previewVoiceId === null
              ? null
              : previewVoiceId
                ? `voice:${encodeURIComponent(previewVoiceId)}`
                : "voice:automatic"
          }
          onPreview={(id) => {
            const voiceId =
              id === "voice:automatic"
                ? ""
                : decodeURIComponent(id.slice("voice:".length))
            void preview(
              voiceId,
              availableVoices.find((voice) => voice.id === voiceId)?.language,
            )
          }}
          onStopPreview={stopPreview}
          onSelect={(id) =>
            void handleVoiceAction({ nativeEvent: { event: id } })
          }
        />
        <View className="flex-row items-center justify-between gap-3 px-4 py-3">
          <Text
            className="flex-1 text-sm leading-5"
            style={{ color: palette.textMuted }}
          >
            {t("settings.tts.previewText")}
          </Text>
          <TtsPreviewButton
            state={previewState}
            variant="secondary"
            size="sm"
            contentClassName="min-h-11 px-3.5 py-2"
            buttonColors={{
              backgroundColor: palette.backgroundSecondary,
              borderColor: palette.border,
              textColor: palette.primary,
              underlayColor: palette.border,
            }}
            onStart={() => void preview()}
            onStop={stopPreview}
          />
        </View>
      </SectionCard>

      <TtsPlaybackSection
        playback={config.playback}
        selectedProfile={selectedProfile}
        onPersistPlayback={persistPlayback}
      />

      <TtsArchetypeVoicesSection
        config={config}
        systemVoices={voices}
        previewLanguage={previewLanguage}
        onRefreshSystemVoices={refreshVoices}
        onConfigChange={setConfig}
      />
    </Screen>
  )
}
