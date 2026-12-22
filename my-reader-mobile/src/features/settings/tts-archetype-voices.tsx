import type { TtsVoice as SystemTtsVoice } from "@my-reader/readium"
import {
  VOICE_ARCHETYPE_GROUPS,
  type VoiceArchetype,
} from "@my-reader/tools/narration-plan"
import { ttsVoiceLabel } from "@my-reader/tools/tts-voice-names"
import type { TFunction } from "i18next"
import { useEffect, useState } from "react"
import { useTranslation } from "react-i18next"
import { FormSelect, type ListMenuAction, SectionLabel } from "@/src/components"
import { showErrorAlert } from "@/src/constants/alert-with-status-bar"
import { useThemePalette } from "@/src/design/tokens"
import {
  archetypeAgeGroupLabel,
  archetypeLabel,
} from "@/src/domain/tts/archetype-labels"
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
  return (
    <View className="mt-4 gap-3">
      <View className="gap-1">
        <SectionLabel>{t("narration.archetypesTitle")}</SectionLabel>
        <Text className="text-xs" style={{ color: palette.textMuted }}>
          {t("narration.archetypesDescription")}
        </Text>
      </View>
      {VOICE_ARCHETYPE_GROUPS.map((group) => (
        <View key={group.ageGroup} className="gap-2">
          <SectionLabel>
            {archetypeAgeGroupLabel(group.ageGroup, t)}
          </SectionLabel>
          {group.archetypes.map((slot) => (
            <ArchetypeSlotRow
              key={slot}
              slot={slot}
              config={config}
              systemVoices={systemVoices}
              previewLanguage={previewLanguage}
              onRefreshSystemVoices={onRefreshSystemVoices}
              onConfigChange={onConfigChange}
            />
          ))}
        </View>
      ))}
    </View>
  )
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

function formatEngineLabel(
  engineKey: string,
  providerId: string | undefined,
  selectedProfile: MobileTtsProviderProfile | undefined,
  t: TFunction,
): string {
  if (engineKey === "default") return t("narration.defaultModel")
  if (engineKey === "system") return t("narration.system")
  if (selectedProfile) return `${selectedProfile.name}/${selectedProfile.model}`
  return providerId ?? t("narration.defaultModel")
}

function buildEngineActions(
  slot: VoiceArchetype,
  engineKey: string,
  profiles: readonly MobileTtsProviderProfile[],
  t: TFunction,
): ListMenuAction[] {
  return [
    {
      id: `archetype-engine:${slot}:default`,
      title: t("narration.defaultModel"),
      state: engineKey === "default" ? "on" : "off",
    },
    {
      id: `archetype-engine:${slot}:system`,
      title: t("narration.system"),
      state: engineKey === "system" ? "on" : "off",
    },
    ...profiles.map(
      (profile): ListMenuAction => ({
        id: `archetype-engine:${slot}:provider:${profile.id}`,
        title: `${profile.name}/${profile.model}`,
        state: engineKey === `provider:${profile.id}` ? "on" : "off",
      }),
    ),
  ]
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

function ArchetypeSlotRow({
  slot,
  config,
  systemVoices,
  previewLanguage,
  onRefreshSystemVoices,
  onConfigChange,
}: {
  slot: VoiceArchetype
  config: MobileTtsConfig
  systemVoices: SystemTtsVoice[]
  previewLanguage: string
  onRefreshSystemVoices: () => Promise<SystemTtsVoice[]>
  onConfigChange: (next: MobileTtsConfig) => void
}) {
  const { t } = useTranslation()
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

  const persist = async (voice?: TtsArchetypeVoice) => {
    try {
      const next = await setTtsArchetypeVoice(slot, voice)
      setPendingEngine(null)
      onConfigChange(next)
    } catch (error) {
      showErrorAlert(t("settings.tts.saveFailed"), errorMessage(error))
    }
  }

  const handleEngineSelect = async (actionId: string) => {
    const nextKey = actionId.replace(`archetype-engine:${slot}:`, "")
    if (nextKey === "default") {
      setPendingEngine(null)
      if (saved) await persist(undefined)
      return
    }
    if (nextKey === "system") {
      const loaded =
        systemVoices.length > 0 ? systemVoices : await onRefreshSystemVoices()
      const first = loaded[0]?.id
      if (first) {
        await persist({ archetype: slot, engine: "system", voiceId: first })
      } else {
        setPendingEngine("system")
      }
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

  const availableVoices = providerId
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
      }))

  const activeVoiceId = resolveActiveVoiceId(saved, engineKey, providerId)
  const activeVoiceObj = availableVoices.find((v) => v.id === activeVoiceId)
  const activeVoiceLabel = activeVoiceId
    ? ttsVoiceLabel(
        activeVoiceObj?.name ?? activeVoiceId,
        undefined,
        activeVoiceObj?.language,
        previewLanguage,
      )
    : ""

  const voiceActions: ListMenuAction[] = availableVoices.map((voice) => ({
    id: `archetype-voice:${slot}:${encodeURIComponent(voice.id)}`,
    title: ttsVoiceLabel(
      voice.name,
      undefined,
      voice.language,
      previewLanguage,
    ),
    state: voice.id === activeVoiceId ? "on" : "off",
  }))

  const slotTitle = archetypeLabel(slot, t)

  return (
    <View className="gap-2">
      <FormSelect
        label={slotTitle}
        labelMode="external"
        value={formatEngineLabel(engineKey, providerId, selectedProfile, t)}
        actions={buildEngineActions(slot, engineKey, config.profiles, t)}
        onSelect={(id) => void handleEngineSelect(id)}
      />
      {engineKey !== "default" ? (
        <FormSelect
          label={`${slotTitle} · ${t("narration.voice")}`}
          labelMode="external"
          value={activeVoiceLabel}
          actions={voiceActions}
          onSelect={(id) => {
            const voiceId = decodeURIComponent(
              id.replace(`archetype-voice:${slot}:`, ""),
            )
            if (!voiceId) return
            void persist(
              providerId
                ? {
                    archetype: slot,
                    engine: "provider",
                    profileId: providerId,
                    voiceId,
                  }
                : { archetype: slot, engine: "system", voiceId },
            )
          }}
        />
      ) : null}
    </View>
  )
}
