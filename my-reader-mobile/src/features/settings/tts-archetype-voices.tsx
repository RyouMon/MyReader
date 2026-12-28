import {
  VOICE_ARCHETYPE_GROUPS,
  type VoiceArchetype,
  type VoiceArchetypeAgeGroup,
} from "@my-reader/tools/narration-plan"
import { ttsVoiceLabel } from "@my-reader/tools/tts-voice-names"
import type { TtsVoice as SystemTtsVoice } from "@my-reader/readium"
import type { TFunction } from "i18next"
import { useCallback, useEffect, useMemo, useState } from "react"
import { useTranslation } from "react-i18next"
import {
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
} from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { SectionCard, SectionLabel } from "@/src/components"
import { IconButton } from "@/src/components/ui/button"
import { PlatformIcon } from "@/src/components/ui/platform-icon"
import { showErrorAlert } from "@/src/constants/alert-with-status-bar"
import { useThemePalette, type ThemePalette } from "@/src/design/tokens"
import {
  archetypeAgeGroupLabel,
  archetypeLabel,
} from "@/src/domain/tts/archetype-labels"
import { useTtsPreview } from "@/src/domain/tts/use-tts-preview"
import { errorMessage } from "@/src/i18n/error-message"
import {
  listTtsVoices,
  type MobileTtsConfig,
  type MobileTtsProviderProfile,
  setTtsArchetypeVoice,
  type TtsArchetypeVoice,
  type TtsVoice,
} from "@/src/services/core/tts"
import { Text, View } from "@/tw"

type EditingTarget = {
  ageGroup: VoiceArchetypeAgeGroup
  slot: VoiceArchetype
}

function summarizeArchetypeBinding(
  saved: TtsArchetypeVoice | undefined,
  config: MobileTtsConfig,
  systemVoices: readonly SystemTtsVoice[],
  previewLanguage: string,
  t: TFunction,
): string {
  if (!saved) return t("narration.defaultModel")
  if (saved.engine === "system") {
    const sys = systemVoices.find((item) => item.id === saved.voiceId)
    const voice = ttsVoiceLabel(
      sys?.name ?? saved.voiceId,
      undefined,
      sys?.language,
      previewLanguage,
    )
    return `${t("narration.system")} · ${voice}`
  }
  const profile = config.profiles.find((item) => item.id === saved.profileId)
  const voice = ttsVoiceLabel(saved.voiceId, profile?.voiceNames)
  return profile ? `${profile.name} · ${voice}` : voice
}

function resolveProfileVoiceOptions(
  profile: MobileTtsProviderProfile | undefined,
  discovered: TtsVoice[] | null,
): { id: string; name: string; language?: string }[] {
  if (!profile) return []
  if (discovered && discovered.length > 0) {
    return discovered.map((voice) => ({
      id: voice.id,
      name: ttsVoiceLabel(voice.id, profile.voiceNames),
      language: voice.language,
    }))
  }
  return profile.voices.map((id) => ({
    id,
    name: ttsVoiceLabel(id, profile.voiceNames),
    language: "mul",
  }))
}

function savedEngineKey(saved: TtsArchetypeVoice | undefined): string {
  if (!saved) return "default"
  return saved.engine === "provider" && saved.profileId
    ? `provider:${saved.profileId}`
    : "system"
}

function resolveActiveVoiceId(
  saved: TtsArchetypeVoice | undefined,
  engineKey: string,
  providerId: string | undefined,
): string | undefined {
  if (!saved) return undefined
  if (
    providerId &&
    saved.engine === "provider" &&
    saved.profileId === providerId
  )
    return saved.voiceId
  if (engineKey === "system" && saved.engine === "system") return saved.voiceId
  return undefined
}

export function TtsArchetypeVoicesSection({
  config,
  systemVoices,
  previewLanguage,
  onRefreshSystemVoices,
  onConfigChange,
}: {
  config: MobileTtsConfig
  systemVoices: SystemTtsVoice[]
  previewLanguage: string
  onRefreshSystemVoices: () => Promise<SystemTtsVoice[]>
  onConfigChange: (next: MobileTtsConfig) => void
}) {
  const { t } = useTranslation()
  const palette = useThemePalette()
  const [editing, setEditing] = useState<EditingTarget | null>(null)

  return (
    <View className="gap-3">
      <View className="gap-1">
        <SectionLabel>{t("narration.archetypesTitle")}</SectionLabel>
        <Text
          className="px-4 text-xs leading-5"
          style={{ color: palette.textMuted }}
        >
          {t("narration.archetypesDescription")}
        </Text>
      </View>
      <SectionCard>
        {VOICE_ARCHETYPE_GROUPS.map((group, groupIndex) => (
          <View key={group.ageGroup}>
            <View
              className="px-4 py-1.5"
              style={{
                backgroundColor: palette.backgroundSecondary,
                borderTopColor: palette.borderStrong,
                borderTopWidth: groupIndex === 0 ? 0 : StyleSheet.hairlineWidth,
                borderBottomColor: palette.border,
                borderBottomWidth: StyleSheet.hairlineWidth,
              }}
            >
              <Text
                className="text-xs font-semibold"
                style={{ color: palette.textMuted }}
              >
                {archetypeAgeGroupLabel(group.ageGroup, t)}
              </Text>
            </View>
            {group.archetypes.map((slot, slotIndex) => {
              const saved = config.archetypeVoices?.find(
                (item) => item.archetype === slot,
              )
              const isLastGroup =
                groupIndex === VOICE_ARCHETYPE_GROUPS.length - 1
              const isLastInGroup = slotIndex === group.archetypes.length - 1
              const summary = summarizeArchetypeBinding(
                saved,
                config,
                systemVoices,
                previewLanguage,
                t,
              )
              const label = archetypeLabel(slot, t)
              return (
                <Pressable
                  key={slot}
                  testID={`tts-archetype-row-${slot}`}
                  accessibilityRole="button"
                  accessibilityLabel={label}
                  accessibilityValue={{ text: summary }}
                  onPress={() => setEditing({ ageGroup: group.ageGroup, slot })}
                  style={({ pressed }) => ({
                    backgroundColor: pressed
                      ? palette.backgroundSecondary
                      : palette.surface,
                  })}
                >
                  <View
                    className="min-h-13 flex-row items-center justify-between gap-3 px-4 py-3.5"
                    style={{
                      borderBottomColor: palette.borderStrong,
                      borderBottomWidth:
                        isLastInGroup && isLastGroup
                          ? 0
                          : isLastInGroup
                            ? 0
                            : StyleSheet.hairlineWidth,
                    }}
                  >
                    <Text className="text-base" style={{ color: palette.text }}>
                      {label}
                    </Text>
                    <View
                      className="shrink flex-row items-center gap-1.5"
                      style={{ flexShrink: 1 }}
                    >
                      <Text
                        numberOfLines={1}
                        className="shrink text-base"
                        style={{
                          color: saved ? palette.text : palette.textMuted,
                          flexShrink: 1,
                        }}
                      >
                        {summary}
                      </Text>
                      <PlatformIcon
                        name={{
                          ios: "chevron.right",
                          android: "chevron-right",
                        }}
                        size={13}
                        color={palette.textMuted}
                      />
                    </View>
                  </View>
                </Pressable>
              )
            })}
          </View>
        ))}
      </SectionCard>
      {editing ? (
        <ArchetypeVoicePickerModal
          target={editing}
          config={config}
          systemVoices={systemVoices}
          previewLanguage={previewLanguage}
          onRefreshSystemVoices={onRefreshSystemVoices}
          onConfigChange={onConfigChange}
          onClose={() => setEditing(null)}
        />
      ) : null}
    </View>
  )
}

function PickerCheckRow({
  title,
  subtitle,
  selected,
  isLast,
  palette,
  trailing,
  onPress,
}: {
  title: string
  subtitle?: string
  selected: boolean
  isLast: boolean
  palette: ThemePalette
  trailing?: React.ReactNode
  onPress: () => void
}) {
  return (
    <View
      className="flex-row items-center"
      style={{
        minHeight: 52,
        backgroundColor: palette.surface,
        borderBottomColor: palette.border,
        borderBottomWidth: isLast ? 0 : 1,
      }}
    >
      <Pressable
        accessibilityRole="radio"
        accessibilityLabel={title}
        accessibilityState={{ checked: selected }}
        onPress={onPress}
        style={({ pressed }) => ({
          flex: 1,
          backgroundColor: pressed
            ? palette.backgroundSecondary
            : "transparent",
        })}
      >
        <View className="min-h-13 flex-row items-center gap-3 px-4 py-3">
          <View className="w-5 items-center justify-center">
            {selected ? (
              <PlatformIcon
                name={{ ios: "checkmark", android: "check" }}
                size={18}
                color={palette.primary}
              />
            ) : null}
          </View>
          <View className="min-w-0 flex-1">
            <Text
              numberOfLines={1}
              className="text-base"
              style={{ color: palette.text }}
            >
              {title}
            </Text>
            {subtitle ? (
              <Text
                numberOfLines={1}
                className="text-xs"
                style={{ color: palette.textMuted }}
              >
                {subtitle}
              </Text>
            ) : null}
          </View>
        </View>
      </Pressable>
      {trailing ? <View className="pr-1">{trailing}</View> : null}
    </View>
  )
}

function ArchetypeVoicePickerModal({
  target,
  config,
  systemVoices,
  previewLanguage,
  onRefreshSystemVoices,
  onConfigChange,
  onClose,
}: {
  target: EditingTarget
  config: MobileTtsConfig
  systemVoices: SystemTtsVoice[]
  previewLanguage: string
  onRefreshSystemVoices: () => Promise<SystemTtsVoice[]>
  onConfigChange: (next: MobileTtsConfig) => void
  onClose: () => void
}) {
  const { t } = useTranslation()
  const palette = useThemePalette()
  const { slot, ageGroup } = target
  const saved = config.archetypeVoices?.find((item) => item.archetype === slot)
  const [pendingEngine, setPendingEngine] = useState<string | null>(null)
  const [discoveredVoices, setDiscoveredVoices] = useState<{
    profileId: string
    voices: TtsVoice[]
  } | null>(null)

  const engineKey = pendingEngine ?? savedEngineKey(saved)
  const providerId = engineKey.startsWith("provider:")
    ? engineKey.slice("provider:".length)
    : undefined
  const selectedProfile = providerId
    ? config.profiles.find((item) => item.id === providerId)
    : undefined

  useEffect(() => {
    if (!providerId || selectedProfile?.kind !== "qwen") return
    let active = true
    void listTtsVoices(providerId)
      .then((voices) => {
        if (active) setDiscoveredVoices({ profileId: providerId, voices })
      })
      .catch(() => {
        if (active) setDiscoveredVoices(null)
      })
    return () => {
      active = false
    }
  }, [providerId, selectedProfile?.kind, selectedProfile?.revision])

  const availableVoices = useMemo(
    () =>
      providerId
        ? resolveProfileVoiceOptions(
            selectedProfile,
            discoveredVoices?.profileId === providerId
              ? discoveredVoices.voices
              : null,
          )
        : systemVoices.map((voice) => ({
            id: voice.id,
            name: voice.name,
            language: voice.language,
          })),
    [discoveredVoices, providerId, selectedProfile, systemVoices],
  )

  const activeVoiceId = resolveActiveVoiceId(saved, engineKey, providerId)

  const previewConfig = useMemo<MobileTtsConfig>(
    () => ({
      ...config,
      defaultEngine: providerId
        ? { kind: "provider", profileId: providerId }
        : { kind: "system" },
    }),
    [config, providerId],
  )

  const handlePreviewError = useCallback(
    (error: unknown) => {
      showErrorAlert(t("settings.tts.previewFailed"), errorMessage(error))
    },
    [t],
  )

  const {
    start: previewVoice,
    previewVoiceId,
    stop: stopPreview,
  } = useTtsPreview({
    config: previewConfig,
    language: previewLanguage,
    text: t("settings.tts.previewText"),
    voiceId: activeVoiceId,
    onError: handlePreviewError,
  })

  const closeModal = () => {
    stopPreview()
    onClose()
  }

  const persist = async (voice?: TtsArchetypeVoice) => {
    stopPreview()
    try {
      const next = await setTtsArchetypeVoice(slot, voice)
      setPendingEngine(null)
      onConfigChange(next)
    } catch (error) {
      showErrorAlert(t("settings.tts.saveFailed"), errorMessage(error))
    }
  }

  const selectEngine = async (nextKey: string) => {
    if (nextKey === "default") {
      setPendingEngine(null)
      if (saved) await persist(undefined)
      return
    }
    if (nextKey === "system") {
      const loaded =
        systemVoices.length > 0 ? systemVoices : await onRefreshSystemVoices()
      const first = loaded[0]?.id
      if (first)
        await persist({ archetype: slot, engine: "system", voiceId: first })
      else setPendingEngine("system")
      return
    }
    const targetId = nextKey.slice("provider:".length)
    const first = config.profiles
      .find((item) => item.id === targetId)
      ?.voices[0]?.trim()
    if (first) {
      await persist({
        archetype: slot,
        engine: "provider",
        profileId: targetId,
        voiceId: first,
      })
    } else {
      setPendingEngine(nextKey)
    }
  }

  const engineOptions: { key: string; title: string; subtitle?: string }[] = [
    { key: "default", title: t("narration.defaultModel") },
    { key: "system", title: t("narration.system") },
    ...config.profiles.map((profile) => ({
      key: `provider:${profile.id}`,
      title: profile.name,
      subtitle: profile.model,
    })),
  ]

  let topInset = 0
  let bottomInset = 0
  try {
    const insets = useSafeAreaInsets()
    topInset = insets.top
    bottomInset = insets.bottom
  } catch {
    // Fallback when rendered outside SafeAreaProvider in unit tests.
  }

  return (
    <Modal
      visible
      animationType="slide"
      presentationStyle={Platform.OS === "ios" ? "formSheet" : "pageSheet"}
      onRequestClose={closeModal}
    >
      <View className="flex-1" style={{ backgroundColor: palette.background }}>
        <View
          className="min-h-14 flex-row items-center justify-between px-2 pb-1.5"
          style={{
            paddingTop: Platform.OS === "android" ? Math.max(topInset, 6) : 6,
            backgroundColor: palette.background,
            borderBottomColor: palette.border,
            borderBottomWidth: StyleSheet.hairlineWidth,
          }}
        >
          <IconButton
            size="sm"
            label={t("common.close")}
            colors={palette}
            icon={{ ios: "xmark", android: "close" }}
            onPress={closeModal}
          />
          <Text
            numberOfLines={1}
            className="flex-1 text-center text-base font-bold"
            style={{ color: palette.text }}
          >
            {`${archetypeAgeGroupLabel(ageGroup, t)} · ${archetypeLabel(slot, t)}`}
          </Text>
          <View style={{ width: 44 }} />
        </View>
        <ScrollView
          className="flex-1"
          contentContainerStyle={{
            padding: 16,
            paddingBottom: Math.max(bottomInset + 24, 40),
            rowGap: 20,
          }}
        >
          <View className="gap-3">
            <SectionLabel>{t("settings.tts.engineSection")}</SectionLabel>
            <SectionCard>
              {engineOptions.map((option, index) => (
                <PickerCheckRow
                  key={option.key}
                  title={option.title}
                  subtitle={option.subtitle}
                  selected={engineKey === option.key}
                  isLast={index === engineOptions.length - 1}
                  palette={palette}
                  onPress={() => void selectEngine(option.key)}
                />
              ))}
            </SectionCard>
          </View>

          {engineKey !== "default" ? (
            <View className="gap-3">
              <SectionLabel>{t("settings.tts.voice")}</SectionLabel>
              <SectionCard>
                {availableVoices.map((voice, index) => {
                  const title = ttsVoiceLabel(
                    voice.name,
                    undefined,
                    voice.language,
                    previewLanguage,
                  )
                  const playing = previewVoiceId === voice.id
                  const previewLabel = t(
                    playing
                      ? "settings.tts.previewPlaying"
                      : "settings.tts.previewAction",
                  )
                  return (
                    <PickerCheckRow
                      key={voice.id}
                      title={title}
                      selected={voice.id === activeVoiceId}
                      isLast={index === availableVoices.length - 1}
                      palette={palette}
                      onPress={() =>
                        void persist(
                          providerId
                            ? {
                                archetype: slot,
                                engine: "provider",
                                profileId: providerId,
                                voiceId: voice.id,
                              }
                            : {
                                archetype: slot,
                                engine: "system",
                                voiceId: voice.id,
                              },
                        )
                      }
                      trailing={
                        <IconButton
                          size="sm"
                          tone="primary"
                          colors={palette}
                          label={`${previewLabel} · ${title}`}
                          icon={{
                            ios: playing ? "stop" : "play",
                            android: playing ? "stop" : "play-arrow",
                          }}
                          onPress={() =>
                            playing
                              ? stopPreview()
                              : void previewVoice(voice.id, voice.language)
                          }
                        />
                      }
                    />
                  )
                })}
              </SectionCard>
            </View>
          ) : null}
        </ScrollView>
      </View>
    </Modal>
  )
}
