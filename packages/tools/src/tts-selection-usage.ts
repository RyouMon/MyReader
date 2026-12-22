import { ttsUsesModelScopedVoices } from "./tts-providers"

export type TtsSelectionUsage = {
  profileId: string
  voiceId?: string | null
  language?: string | null
  libraryName?: string | null
  scopeName?: string | null
  bookId?: number | null
  characterName?: string | null
}

export type TtsVoiceCatalog = {
  id: string
  kind: string
  modelScopedVoices?: boolean
  voices: string[]
  models: { id: string; voices: string[] }[]
}

export function ttsModelVoices(provider: TtsVoiceCatalog) {
  return provider.models.map((model) => ({
    id: model.id,
    voices: ttsUsesModelScopedVoices(provider) ? model.voices : provider.voices,
  }))
}

function formatUsageLocation(
  usage: TtsSelectionUsage,
  t: (key: string, values?: Record<string, unknown>) => string,
) {
  if (usage.characterName?.startsWith("archetype:")) {
    const key = usage.characterName.slice("archetype:".length)
    return `${t("ttsRemoval.global")} · ${t(`narration.archetypes.${key}`)}`
  }
  if (usage.characterName) {
    return [
      usage.libraryName,
      usage.scopeName || t("ttsRemoval.book", { id: usage.bookId }),
      usage.characterName,
    ]
      .filter(Boolean)
      .join(" · ")
  }
  return t("ttsRemoval.global")
}

export function ttsUsageMessage(
  usages: TtsSelectionUsage[],
  t: (key: string, values?: Record<string, unknown>) => string,
) {
  if (!usages.length) return ""
  const locations = new Set(
    usages.map((usage) => formatUsageLocation(usage, t)),
  )
  return t("ttsRemoval.reset", {
    usages: [...locations].map((name) => `• ${name}`).join("\n"),
  })
}
