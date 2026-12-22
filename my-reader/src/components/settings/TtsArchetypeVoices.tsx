import {
  VOICE_ARCHETYPE_GROUPS,
  type VoiceArchetype,
} from "@my-reader/tools/narration-plan"
import { ttsVoiceLabel } from "@my-reader/tools/tts-voice-names"
import { useQuery } from "@tanstack/react-query"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { FormSelect, FormSelectItem } from "@/components/common/FormSelect"
import { SectionHeader } from "@/components/common/SectionHeader"
import { VoiceSelect } from "@/components/common/VoiceSelect"
import { useTtsPreviewPlayer } from "@/hooks/useTtsPreviewPlayer"
import { errorMessage } from "@/lib/error-presentation"
import { api } from "@/lib/tauri-api"
import type { TtsConfigDto, TtsVoiceRefDto } from "@/lib/tauri-specta"
import {
  archetypeAgeGroupLabel,
  archetypeLabel,
} from "@/lib/tts/archetypeLabels"

function systemVoiceId(voice: SpeechSynthesisVoice): string {
  return voice.voiceURI || voice.name
}

export function TtsArchetypeVoices({
  config,
  saving,
  systemVoices,
  previewLanguage,
  onConfigChange,
  onError,
}: {
  config: TtsConfigDto
  saving: boolean
  systemVoices: readonly SpeechSynthesisVoice[]
  previewLanguage: string
  onConfigChange: (next: TtsConfigDto) => Promise<void> | void
  onError: (message: string | null) => void
}) {
  const { t } = useTranslation()
  return (
    <section
      aria-label={t("narration.archetypesTitle")}
      className="flex flex-col gap-4"
    >
      <SectionHeader
        title={t("narration.archetypesTitle")}
        description={t("narration.archetypesDescription")}
      />
      {VOICE_ARCHETYPE_GROUPS.map((group) => (
        <div key={group.ageGroup} className="flex flex-col gap-3">
          <p className="text-xs font-medium text-muted-foreground">
            {archetypeAgeGroupLabel(group.ageGroup, t)}
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            {group.archetypes.map((slot) => (
              <ArchetypeSlotField
                key={slot}
                slot={slot}
                config={config}
                saving={saving}
                systemVoices={systemVoices}
                previewLanguage={previewLanguage}
                onConfigChange={onConfigChange}
                onError={onError}
              />
            ))}
          </div>
        </div>
      ))}
    </section>
  )
}

function ArchetypeSlotField({
  slot,
  config,
  saving,
  systemVoices,
  previewLanguage,
  onConfigChange,
  onError,
}: {
  slot: VoiceArchetype
  config: TtsConfigDto
  saving: boolean
  systemVoices: readonly SpeechSynthesisVoice[]
  previewLanguage: string
  onConfigChange: (next: TtsConfigDto) => Promise<void> | void
  onError: (message: string | null) => void
}) {
  const { t } = useTranslation()
  const savedVoice = config.archetypeVoices?.[slot] ?? null
  const [pendingEngine, setPendingEngine] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const engineValue =
    pendingEngine ??
    (savedVoice
      ? savedVoice.engine === "provider"
        ? savedVoice.profileId
        : "system"
      : "default")
  const providerId =
    engineValue !== "default" && engineValue !== "system" ? engineValue : null
  const selectedProfile = providerId
    ? config.profiles.find((profile) => profile.id === providerId)
    : undefined

  const voicesQuery = useQuery({
    queryKey: ["tts-voices", providerId],
    queryFn: () => api.listTtsVoices(providerId!),
    enabled: Boolean(providerId),
  })

  const currentVoiceId =
    savedVoice &&
    ((providerId &&
      savedVoice.engine === "provider" &&
      savedVoice.profileId === providerId) ||
      (engineValue === "system" && savedVoice.engine === "system"))
      ? savedVoice.voiceId
      : ""

  const { preview, previewVoiceId, stopPreview } = useTtsPreviewPlayer({
    config,
    engineId: providerId ?? "system",
    voiceId: currentVoiceId,
    systemVoices: [...systemVoices],
    language: previewLanguage,
    onError,
  })

  const persist = async (voice: TtsVoiceRefDto | null) => {
    stopPreview()
    setBusy(true)
    onError(null)
    try {
      const next = await api.setTtsArchetypeVoice(slot, voice)
      setPendingEngine(null)
      await onConfigChange(next)
    } catch (err: unknown) {
      onError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  const handleEngineChange = (nextEngine: string) => {
    if (nextEngine === "default") {
      setPendingEngine(null)
      if (savedVoice) void persist(null)
      return
    }
    if (nextEngine === "system") {
      const first = systemVoices[0] ? systemVoiceId(systemVoices[0]) : ""
      if (first) void persist({ engine: "system", voiceId: first })
      else setPendingEngine("system")
      return
    }
    const profile = config.profiles.find((item) => item.id === nextEngine)
    const first = profile?.options.voices?.[0]?.trim() ?? ""
    if (first) {
      void persist({
        engine: "provider",
        profileId: nextEngine,
        voiceId: first,
      })
    } else {
      setPendingEngine(nextEngine)
    }
  }

  const voiceOptions = providerId
    ? (voicesQuery.data ?? []).map((voice) => ({
        value: voice.id,
        label: ttsVoiceLabel(
          voice.id,
          selectedProfile?.voiceNames,
          voice.language,
          previewLanguage,
        ),
      }))
    : systemVoices.map((voice) => ({
        value: systemVoiceId(voice),
        label: ttsVoiceLabel(
          voice.name,
          undefined,
          voice.lang,
          previewLanguage,
        ),
      }))

  return (
    <div className="flex flex-col gap-2 rounded-md border border-border p-3">
      <FormSelect
        id={`tts-archetype-engine-${slot}`}
        label={archetypeLabel(slot, t)}
        labelMode="external"
        value={engineValue}
        disabled={saving || busy}
        onValueChange={handleEngineChange}
      >
        <FormSelectItem value="default">
          {t("narration.defaultModel")}
        </FormSelectItem>
        <FormSelectItem value="system">{t("narration.system")}</FormSelectItem>
        {config.profiles.map((profile) => (
          <FormSelectItem key={profile.id} value={profile.id}>
            {`${profile.name}/${profile.model}`}
          </FormSelectItem>
        ))}
      </FormSelect>
      {engineValue !== "default" ? (
        <VoiceSelect
          id={`tts-archetype-voice-${slot}`}
          label={t("narration.voice")}
          value={currentVoiceId}
          disabled={saving || busy || voiceOptions.length === 0}
          previewVoiceId={previewVoiceId}
          onPreview={(id) => void preview(id)}
          onStopPreview={stopPreview}
          options={voiceOptions}
          onValueChange={(voiceId) => {
            if (!voiceId) return
            void persist(
              providerId
                ? { engine: "provider", profileId: providerId, voiceId }
                : { engine: "system", voiceId },
            )
          }}
        />
      ) : null}
    </div>
  )
}
