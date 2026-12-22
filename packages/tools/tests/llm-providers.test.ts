import { describe, expect, it } from "vitest"
import {
  inferLlmProviderName,
  LLM_ENDPOINT_PRESETS,
  narrationCharacterSummary,
  shouldUseVoicePicker,
} from "../src/llm-providers"

describe("llm-providers", () => {
  it("lists common cloud and local OpenAI-compatible LLM presets", () => {
    const urls = LLM_ENDPOINT_PRESETS.map((preset) => preset.url)
    expect(urls).toContain("https://api.openai.com/v1")
    expect(urls).toContain("https://api.deepseek.com/v1")
    expect(urls).toContain("https://dashscope.aliyuncs.com/compatible-mode/v1")
    expect(urls).toContain("http://127.0.0.1:11434/v1")
    for (const preset of LLM_ENDPOINT_PRESETS) {
      expect(preset.label.trim().length).toBeGreaterThan(0)
      expect(() => new URL(preset.url)).not.toThrow()
    }
  })

  it("infers provider names from presets or custom endpoint hostnames", () => {
    expect(inferLlmProviderName("https://api.deepseek.com/v1/")).toBe(
      "DeepSeek",
    )
    expect(
      inferLlmProviderName("https://dashscope.aliyuncs.com/compatible-mode/v1"),
    ).toBe("Qwen (DashScope)")
    expect(inferLlmProviderName("http://192.168.1.50:8080/v1")).toBe(
      "192.168.1.50",
    )
    expect(inferLlmProviderName("https://api.groq.com/openai/v1")).toBe(
      "api.groq.com",
    )
    expect(inferLlmProviderName("not a url")).toBe("")
    expect(inferLlmProviderName("")).toBe("")
  })

  it("summarizes non-narrator character count and missing voice assignments", () => {
    expect(
      narrationCharacterSummary([{ id: "narrator", voice: null }]),
    ).toEqual({ count: 0, unvoicedCount: 0 })

    expect(
      narrationCharacterSummary([
        { id: "narrator", voice: null },
        {
          id: "c1",
          voice: { engine: "provider", profileId: "p", voiceId: "v" },
        },
        { id: "c2", voice: null },
        { id: "c3" },
      ]),
    ).toEqual({ count: 3, unvoicedCount: 2 })
  })

  it("opens a searchable voice picker when discovery returns large catalogs", () => {
    expect(shouldUseVoicePicker(1)).toBe(false)
    expect(shouldUseVoicePicker(8)).toBe(false)
    expect(shouldUseVoicePicker(9)).toBe(true)
    expect(shouldUseVoicePicker(30)).toBe(true)
  })
})
