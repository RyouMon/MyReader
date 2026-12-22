export type LlmEndpointPreset = {
  label: string
  url: string
}

export const LLM_ENDPOINT_PRESETS: readonly LlmEndpointPreset[] = [
  { label: "OpenAI", url: "https://api.openai.com/v1" },
  { label: "DeepSeek", url: "https://api.deepseek.com/v1" },
  {
    label: "Qwen (DashScope)",
    url: "https://dashscope.aliyuncs.com/compatible-mode/v1",
  },
  {
    label: "Google Gemini",
    url: "https://generativelanguage.googleapis.com/v1beta/openai",
  },
  { label: "OpenRouter", url: "https://openrouter.ai/api/v1" },
  { label: "SiliconFlow", url: "https://api.siliconflow.cn/v1" },
  { label: "Ollama", url: "http://127.0.0.1:11434/v1" },
  { label: "LM Studio", url: "http://127.0.0.1:1234/v1" },
]

export function inferLlmProviderName(endpoint: string): string {
  const normalized = endpoint.trim().replace(/\/+$/, "")
  if (!normalized) return ""
  const lower = normalized.toLowerCase()
  const preset = LLM_ENDPOINT_PRESETS.find((item) =>
    lower.startsWith(item.url.toLowerCase()),
  )
  if (preset) return preset.label
  try {
    const parsed = new URL(normalized)
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return ""
    return parsed.hostname
  } catch {
    return ""
  }
}

export type NarrationCharacterSummary = {
  count: number
  unvoicedCount: number
}

export function narrationCharacterSummary(
  characters: readonly {
    id: string
    voice?: unknown
    archetype?: unknown
  }[],
): NarrationCharacterSummary {
  let count = 0
  let unvoicedCount = 0
  for (const character of characters) {
    if (character.id === "narrator") continue
    count++
    if (!character.voice && !character.archetype) unvoicedCount++
  }
  return { count, unvoicedCount }
}

export const TTS_VOICE_PICKER_THRESHOLD = 8

export function shouldUseVoicePicker(discoveredCount: number): boolean {
  return discoveredCount > TTS_VOICE_PICKER_THRESHOLD
}
