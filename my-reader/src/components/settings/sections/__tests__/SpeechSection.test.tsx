import "@/i18n"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import type { ReactElement } from "react"
function render(ui: ReactElement) {
  return renderView(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      {ui}
    </QueryClientProvider>,
  )
}
import {
  act,
  fireEvent,
  render as renderView,
  screen,
  within,
  waitFor,
} from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import userEvent from "@testing-library/user-event"

import type { QwenTtsModelDto, TtsConfigDto } from "@/lib/tauri-specta"
import SpeechSection, { TtsProvidersSection } from "../SpeechSection"

const mocks = vi.hoisted(() => ({
  getTtsConfig: vi.fn(),
  getTtsChangeUsage: vi.fn().mockResolvedValue([]),
  setTtsPlaybackPreferences: vi.fn(),
  setTtsArchetypeVoice: vi.fn(),
  listTtsVoices: vi.fn().mockResolvedValue([]),
  discoverTtsModels: vi.fn(),
  discoverTtsVoices: vi.fn(),
  listQwenTtsModels: vi.fn(),
  getTtsCredential: vi.fn().mockResolvedValue("fixture-key"),
  discoverQwenTtsVoices: vi.fn(),
  saveTtsProvider: vi.fn(),
  removeTtsProfile: vi.fn(),
  testTtsProvider: vi.fn(),
  cancelTtsSynthesis: vi.fn(),
  notifyTtsConfigChanged: vi.fn(),
}))

vi.mock("@/lib/tauri-api", () => ({
  api: {
    getTtsConfig: mocks.getTtsConfig,
    getTtsChangeUsage: mocks.getTtsChangeUsage,
    setTtsPlaybackPreferences: mocks.setTtsPlaybackPreferences,
    setTtsArchetypeVoice: mocks.setTtsArchetypeVoice,
    listTtsVoices: mocks.listTtsVoices,
    discoverTtsModels: mocks.discoverTtsModels,
    discoverTtsVoices: mocks.discoverTtsVoices,
    listQwenTtsModels: mocks.listQwenTtsModels,
    getTtsCredential: mocks.getTtsCredential,
    discoverQwenTtsVoices: mocks.discoverQwenTtsVoices,
    saveTtsProvider: mocks.saveTtsProvider,
    removeTtsProfile: mocks.removeTtsProfile,
    testTtsProvider: mocks.testTtsProvider,
    cancelTtsSynthesis: mocks.cancelTtsSynthesis,
  },
  formatApiError: (error: unknown) => String(error),
}))

vi.mock("@/lib/tts/events", () => ({
  notifyTtsConfigChanged: mocks.notifyTtsConfigChanged,
}))

const config: TtsConfigDto = {
  schemaVersion: 2,
  providers: [],
  defaultEngine: { kind: "system" },
  profiles: [],
  voiceByLanguage: {},
  playback: {
    speed: 1,
    pitch: 1,
    skipPageBreaks: true,
    skipFootnotes: true,
    announceContext: false,
  },
}

const presets: {
  id: string
  endpoint: string
  defaultModel: QwenTtsModelDto
}[] = [
  ["tokenPlan", "wss://token-plan.maas.qianwenaiapi.com/api-ws/v1/inference"],
  ["qianwen", "https://maas.qianwenaiapi.com/api/v1"],
  ["dashscope", "https://dashscope.aliyuncs.com/api/v1"],
].map(([id, endpoint]) => ({
  id,
  endpoint,
  defaultModel: {
    id: "qwen-audio-3.0-tts-plus",

    audioFormats: ["mp3", "wav", "opus"],
    supportsInstructions: true,
    voiceDiscovery: id !== "tokenPlan",
    voices: [],
  },
}))

class ResizeObserverMock {
  observe() {}
  unobserve() {}
  disconnect() {}
}

let mockedRegion = { timeZone: "Asia/Shanghai", locale: "zh-CN" }
const originalDateTimeFormat = Intl.DateTimeFormat

function mockRuntimeRegion(timeZone: string, locale = "en-US") {
  mockedRegion = { timeZone, locale }
}

beforeEach(() => {
  vi.clearAllMocks()
  mockedRegion = { timeZone: "Asia/Shanghai", locale: "zh-CN" }
  vi.spyOn(Intl, "DateTimeFormat").mockImplementation((...args) => {
    const formatter = new originalDateTimeFormat(...args)
    const originalResolvedOptions = formatter.resolvedOptions.bind(formatter)
    formatter.resolvedOptions = () => ({
      ...originalResolvedOptions(),
      timeZone: mockedRegion.timeZone,
      locale: mockedRegion.locale,
    })
    return formatter
  })
  vi.stubGlobal(
    "Audio",
    class {
      onended: (() => void) | null = null
      onerror = null
      pause() {}
      async play() {
        this.onended?.()
      }
    },
  )
  mocks.testTtsProvider.mockResolvedValue({ path: "/tmp/preview.mp3" })
  mocks.cancelTtsSynthesis.mockResolvedValue(undefined)
  mocks.discoverTtsModels.mockResolvedValue([])
  mocks.discoverTtsVoices.mockResolvedValue([])
  vi.stubGlobal("ResizeObserver", ResizeObserverMock)
  HTMLElement.prototype.scrollIntoView = vi.fn()
  mocks.getTtsConfig.mockResolvedValue(config)
  mocks.setTtsPlaybackPreferences.mockImplementation(async (playback) => ({
    ...config,
    playback,
  }))
  mocks.listQwenTtsModels.mockImplementation(
    async ({ profile: { endpoint } }) =>
      presets
        .filter((preset) => preset.endpoint === endpoint)
        .map((preset) => preset.defaultModel),
  )
  mocks.discoverQwenTtsVoices.mockImplementation(async () => [
    { id: "custom-voice", language: "mul", gender: null },
  ])
  mocks.saveTtsProvider.mockResolvedValue(config)
  mocks.removeTtsProfile.mockResolvedValue(config)
})

afterEach(() => {
  vi.restoreAllMocks()
})

async function importQwenModel(
  name: RegExp = /qwen-audio-3.0-tts-plus/,
  endpoint?: string,
) {
  const address = screen.getByLabelText(/服务器地址\s*\*?$/) as HTMLInputElement
  if (endpoint && address.value !== endpoint) {
    fireEvent.change(address, { target: { value: endpoint } })
  }
  fireEvent.click(screen.getByRole("button", { name: "获取可用模型" }))
  fireEvent.click(await screen.findByRole("checkbox", { name }))
  fireEvent.click(screen.getByRole("button", { name: "添加所选模型" }))
  await waitFor(() =>
    expect(
      screen.queryByRole("button", { name: "添加所选模型" }),
    ).not.toBeInTheDocument(),
  )
}

describe("SpeechSection", () => {
  it("persists speed and pitch slider changes without resetting other preferences", async () => {
    const user = userEvent.setup()
    render(<SpeechSection />)
    const speed = await screen.findByRole("slider", { name: "默认语速" })
    act(() => speed.focus())
    await user.keyboard("{ArrowRight}")
    await waitFor(() =>
      expect(mocks.setTtsPlaybackPreferences).toHaveBeenLastCalledWith({
        ...config.playback,
        speed: 1.1,
      }),
    )
    act(() => screen.getByRole("slider", { name: "默认音高" }).focus())
    await user.keyboard("{ArrowLeft}")
    await waitFor(() =>
      expect(mocks.setTtsPlaybackPreferences).toHaveBeenLastCalledWith({
        ...config.playback,
        speed: 1.1,
        pitch: 0.9,
      }),
    )
  })

  it.each([
    0, 1, 2,
  ])("creates and reopens Qwen with explicit endpoint %s", async (index) => {
    const title = "Qwen"
    const user = userEvent.setup()
    const preset = presets[index]
    mocks.saveTtsProvider.mockImplementation(async ({ provider }) => ({
      ...config,
      providers: [{ ...provider, id: "saved-qwen", hasCredential: true }],
    }))
    render(<TtsProvidersSection />)
    await user.click(
      await screen.findByRole("button", { name: "添加语音服务" }),
    )
    await user.click(
      await screen.findByRole("button", {
        name: (name) => name.startsWith(title),
      }),
    )
    const form = within(screen.getByRole("dialog"))
    expect(form.getAllByLabelText(/模型 ID\s*\*?$/)).toHaveLength(1)
    expect(form.getByLabelText(/模型 ID\s*\*?$/)).toHaveValue("")
    expect(form.getAllByLabelText(/声音 ID\s*\*?$/)).toHaveLength(1)
    expect(form.getByLabelText(/声音 ID\s*\*?$/)).toHaveValue("")
    expect(form.getByLabelText(/^名称\s*\*?$/)).toHaveValue(title)
    expect(form.getByLabelText(/服务器地址\s*\*?$/)).toHaveValue(
      "https://dashscope.aliyuncs.com/api/v1",
    )
    fireEvent.change(form.getByLabelText(/服务器地址\s*\*?$/), {
      target: { value: preset.endpoint },
    })
    await user.type(form.getByLabelText("API 密钥或访问令牌"), "fixture-key")
    expect(mocks.listQwenTtsModels).not.toHaveBeenCalled()
    await importQwenModel()
    if (index === 0) {
      fireEvent.change(form.getByLabelText(/声音 ID\s*\*?$/), {
        target: { value: "manual-voice" },
      })
    }
    expect(mocks.listQwenTtsModels).toHaveBeenCalledWith(
      expect.objectContaining({
        profile: expect.objectContaining({ endpoint: preset.endpoint }),
        credential: "fixture-key",
      }),
    )
    fireEvent.change(form.getByLabelText("显示名称"), {
      target: { value: "旁白" },
    })
    await user.click(form.getByRole("button", { name: "保存" }))
    await waitFor(() =>
      expect(mocks.saveTtsProvider).toHaveBeenCalledWith(
        expect.objectContaining({
          provider: expect.objectContaining({
            kind: "qwen",
            name: title,
            endpoint: preset.endpoint,
            models: [
              expect.objectContaining({
                voiceNames: {
                  [index === 0 ? "manual-voice" : "custom-voice"]: "旁白",
                },
                model: preset.defaultModel.id,
                responseFormat: "mp3",
                voices: [index === 0 ? "manual-voice" : "custom-voice"],
              }),
            ],
          }),
        }),
      ),
    )
    await user.click(await screen.findByRole("button", { name: /^编辑 / }))
    expect(
      within(screen.getByRole("dialog")).getByLabelText(/服务器地址\s*\*?$/),
    ).toHaveValue(preset.endpoint)
    expect(screen.getByLabelText("显示名称")).toHaveValue("旁白")
  })

  it("discards draft credentials and voices when returning to the service picker", async () => {
    const user = userEvent.setup()
    render(<TtsProvidersSection />)
    await user.click(
      await screen.findByRole("button", { name: "添加语音服务" }),
    )
    await user.click(await screen.findByRole("button", { name: /^Qwen$/ }))
    await user.type(
      screen.getByLabelText("API 密钥或访问令牌"),
      "sk-sp-fixture",
    )
    await importQwenModel(/qwen-audio-3.0-tts-plus/, presets[0].endpoint)
    await user.type(
      screen.getByLabelText(/声音 ID\s*\*?$/),
      "subscription-voice",
    )
    await user.click(screen.getByRole("button", { name: "返回" }))
    await user.click(screen.getByRole("button", { name: /^Qwen$/ }))
    expect(screen.getByLabelText("API 密钥或访问令牌")).toHaveValue("")
    expect(screen.getByLabelText(/声音 ID\s*\*?$/)).toHaveValue("")
    await importQwenModel(/qwen-audio-3.0-tts-plus/, presets[1].endpoint)
    expect(screen.getByLabelText(/声音 ID\s*\*?$/)).toHaveValue("custom-voice")
    await user.click(screen.getByRole("button", { name: "添加声音" }))
    expect(screen.getAllByLabelText(/声音 ID\s*\*?$/)[1]).toHaveValue("")
    expect(screen.getByLabelText(/服务器地址\s*\*?$/)).toHaveValue(
      presets[1].endpoint,
    )
  })

  it("imports Token Plan models without built-in voices and accepts manually supplied voice IDs", async () => {
    render(<TtsProvidersSection />)
    await screen.findByRole("heading", { name: "TTS 供应商" })
    fireEvent.click(screen.getByRole("button", { name: "添加语音服务" }))
    const choice = await screen.findByRole("button", {
      name: /^Qwen$/,
    })
    await waitFor(() => expect(choice).toBeEnabled())
    fireEvent.click(choice)
    await importQwenModel(/qwen-audio-3.0-tts-plus/, presets[0].endpoint)
    const form = within(screen.getByRole("dialog"))
    expect(form.getByLabelText(/模型 ID\s*\*?$/)).toHaveValue(
      "qwen-audio-3.0-tts-plus",
    )
    expect(form.queryByLabelText("音频格式")).not.toBeInTheDocument()
    expect(form.getByLabelText(/声音 ID\s*\*?$/)).toHaveValue("")
    expect(form.queryByLabelText("默认声音")).not.toBeInTheDocument()
    expect(form.queryByLabelText("默认朗读指令")).not.toBeInTheDocument()
    expect(form.getByLabelText(/服务器地址\s*\*?$/)).toHaveValue(
      "wss://token-plan.maas.qianwenaiapi.com/api-ws/v1/inference",
    )
    fireEvent.change(form.getByLabelText("API 密钥或访问令牌"), {
      target: { value: "sk-sp-fixture" },
    })
    expect(mocks.discoverQwenTtsVoices).not.toHaveBeenCalled()
    fireEvent.change(form.getByLabelText(/声音 ID\s*\*?$/), {
      target: { value: "future-voice" },
    })
    fireEvent.click(form.getByRole("button", { name: "测试 future-voice" }))
    await waitFor(() =>
      expect(mocks.testTtsProvider).toHaveBeenCalledWith(
        expect.any(String),
        expect.objectContaining({
          profile: expect.objectContaining({
            options: expect.objectContaining({ voices: ["future-voice"] }),
          }),
        }),
        expect.any(String),
        "future-voice",
      ),
    )
    fireEvent.click(form.getByRole("button", { name: "保存" }))
    await waitFor(() =>
      expect(mocks.saveTtsProvider).toHaveBeenCalledWith(
        expect.objectContaining({
          provider: expect.objectContaining({
            kind: "qwen",
            endpoint:
              "wss://token-plan.maas.qianwenaiapi.com/api-ws/v1/inference",
            models: [
              expect.objectContaining({
                model: "qwen-audio-3.0-tts-plus",
                responseFormat: "mp3",
                voices: ["future-voice"],
              }),
            ],
          }),
        }),
      ),
    )
  })

  it("automatically uses WAV when the selected Qwen model only supports WAV", async () => {
    mocks.listQwenTtsModels.mockResolvedValue([
      presets[2].defaultModel,
      {
        id: "qwen3-tts-flash",

        audioFormats: ["wav"],
        supportsInstructions: false,
        voiceDiscovery: false,
        voices: [],
      },
    ])
    render(<TtsProvidersSection />)
    fireEvent.click(await screen.findByRole("button", { name: "添加语音服务" }))
    fireEvent.click(await screen.findByRole("button", { name: /^Qwen$/ }))
    await importQwenModel(/qwen3-tts-flash/, presets[2].endpoint)
    const form = within(screen.getByRole("dialog"))
    expect(mocks.discoverQwenTtsVoices).not.toHaveBeenCalled()
    fireEvent.change(form.getByLabelText(/声音 ID\s*\*?$/), {
      target: { value: "Cherry" },
    })
    expect(form.getByLabelText(/声音 ID\s*\*?$/)).toHaveValue("Cherry")
    expect(form.queryByLabelText("音频格式")).not.toBeInTheDocument()
    fireEvent.click(form.getByRole("button", { name: "保存" }))
    await waitFor(() =>
      expect(mocks.saveTtsProvider).toHaveBeenCalledWith(
        expect.objectContaining({
          provider: expect.objectContaining({
            models: [
              expect.objectContaining({
                model: "qwen3-tts-flash",
                responseFormat: "wav",
                voices: ["Cherry"],
              }),
            ],
          }),
        }),
      ),
    )
  })
  it("keeps preview, defaults, and provider management as separate controls", async () => {
    mocks.getTtsConfig.mockResolvedValue({
      ...config,
      defaultEngine: { kind: "provider", profileId: "openai" },
      profiles: [
        {
          id: "openai",
          name: "My voice service",
          kind: "openAiCompatible",
          endpoint: "https://example.com/v1",
          model: "tts-model",
          options: {
            kind: "openAiCompatible",
            responseFormat: "mp3",
            voices: ["reader"],
          },
          revision: 1,
          hasCredential: true,
        },
      ],
    })

    render(<SpeechSection />)

    await screen.findByRole("heading", { name: "朗读配置" })
    expect(screen.getByText("欢迎使用 MyReader 朗读功能。")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "试听" })).toBeInTheDocument()
    expect(
      screen.getByRole("combobox", { name: "朗读引擎" }),
    ).toHaveTextContent("My voice service")
    expect(screen.getByRole("combobox", { name: "声音" })).toHaveTextContent(
      "reader",
    )
    expect(screen.getByRole("slider", { name: "默认语速" })).toHaveAttribute(
      "aria-valuetext",
      "1.0×",
    )
    expect(screen.getByRole("slider", { name: "默认音高" })).toHaveAttribute(
      "aria-valuetext",
      "1.0",
    )
    expect(
      screen.queryByRole("combobox", { name: "默认音量" }),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByRole("switch", { name: "自动跟随朗读位置" }),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByRole("heading", { name: "TTS 供应商" }),
    ).not.toBeInTheDocument()
    expect(screen.getAllByText("My voice service/tts-model")).toHaveLength(1)
    expect(
      screen.queryByRole("button", { name: "测试并试听" }),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByText(/隐私提示：系统朗读在本机处理/),
    ).not.toBeInTheDocument()
  })

  it("should add a provider through the standard dialog flow", async () => {
    render(<TtsProvidersSection />)

    await screen.findByRole("heading", { name: "TTS 供应商" })
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole("button", { name: "添加语音服务" }))

    const dialog = screen.getByRole("dialog")
    const flow = within(dialog)
    expect(
      flow.getByRole("heading", { name: "添加语音服务" }),
    ).toBeInTheDocument()
    expect(
      flow.getByRole("button", { name: "添加 OpenAI 兼容服务" }),
    ).toBeInTheDocument()

    fireEvent.click(flow.getByRole("button", { name: "添加 OpenAI 兼容服务" }))

    expect(screen.getByRole("dialog")).toBe(dialog)
    expect(
      flow.getByRole("heading", { name: "添加 OpenAI 兼容服务" }),
    ).toBeInTheDocument()
    expect(flow.getByRole("button", { name: "返回" })).toHaveAttribute(
      "data-variant",
      "ghost",
    )
    expect(flow.getByRole("button", { name: "关闭" })).toHaveAttribute(
      "data-variant",
      "ghost",
    )
    expect(flow.getByLabelText(/服务器地址\s*\*?$/)).toHaveValue(
      "https://api.openai.com/v1",
    )
    expect(flow.queryByLabelText("音频格式")).not.toBeInTheDocument()
    expect(flow.queryByLabelText("默认声音")).not.toBeInTheDocument()
    expect(flow.queryByLabelText("默认朗读指令")).not.toBeInTheDocument()
    expect(flow.queryByRole("button", { name: "测试" })).not.toBeInTheDocument()
    expect(
      flow.queryByText("服务地址需精确填写到 /v1 层级。"),
    ).not.toBeInTheDocument()
    expect(
      flow.queryByRole("button", { name: /模型设置/ }),
    ).not.toBeInTheDocument()
    expect(flow.getByRole("button", { name: "保存" })).toBeInTheDocument()

    fireEvent.click(flow.getByRole("button", { name: "返回" }))
    expect(
      flow.getByRole("heading", { name: "添加语音服务" }),
    ).toBeInTheDocument()
    expect(flow.queryByLabelText(/服务器地址\s*\*?$/)).not.toBeInTheDocument()

    fireEvent.click(flow.getByRole("button", { name: "关闭" }))
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
  })
  it("tests saved settings and an edited draft without saving or changing defaults", async () => {
    const profile = {
      id: "fixture",
      name: "Fixture provider",
      kind: "openAiCompatible" as const,
      endpoint: "https://old.example/v1",
      model: "old-model",
      options: {
        kind: "openAiCompatible" as const,
        responseFormat: "mp3" as const,
        voices: ["reader"],
      },
      hasCredential: true,
      revision: 1,
    }
    mocks.getTtsConfig.mockResolvedValue({
      ...config,
      profiles: [profile],
      providers: [
        {
          ...profile,
          voices: profile.options.voices,
          models: [
            { ...profile.options, id: profile.id, model: profile.model },
          ],
        },
      ],
    })
    const user = userEvent.setup()
    render(<TtsProvidersSection />)
    await user.click(await screen.findByText("Fixture provider"))
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
    await user.click(
      screen.getByRole("button", { name: "编辑 Fixture provider" }),
    )
    const dialog = within(screen.getByRole("dialog"))
    expect(dialog.getByLabelText(/服务器地址\s*\*?$/)).toHaveValue(
      profile.endpoint,
    )
    expect(
      dialog.queryByRole("button", { name: "测试" }),
    ).not.toBeInTheDocument()
    expect(dialog.queryByLabelText("默认声音")).not.toBeInTheDocument()
    expect(dialog.queryByLabelText("音频格式")).not.toBeInTheDocument()
    expect(dialog.queryByLabelText("默认朗读指令")).not.toBeInTheDocument()
    await user.click(dialog.getByRole("button", { name: "测试 reader" }))
    expect(mocks.testTtsProvider).toHaveBeenLastCalledWith(
      expect.any(String),
      expect.objectContaining({
        profile: expect.objectContaining({
          id: "fixture",
          endpoint: profile.endpoint,
        }),
        credential: "fixture-key",
      }),
      "欢迎使用 MyReader 朗读功能。",
      "reader",
    )
    fireEvent.change(dialog.getByLabelText(/服务器地址\s*\*?$/), {
      target: { value: "https://draft.example/v1" },
    })
    fireEvent.change(dialog.getByLabelText("API 密钥或访问令牌"), {
      target: { value: "draft-key" },
    })
    mocks.testTtsProvider.mockRejectedValueOnce(new Error("draft rejected"))
    await user.click(dialog.getByRole("button", { name: "测试 reader" }))
    await dialog.findByText(/draft rejected/)
    expect(mocks.testTtsProvider).toHaveBeenLastCalledWith(
      expect.any(String),
      expect.objectContaining({
        profile: expect.objectContaining({
          endpoint: "https://draft.example/v1",
        }),
        credential: "draft-key",
      }),
      expect.any(String),
      "reader",
    )
    expect(mocks.saveTtsProvider).not.toHaveBeenCalled()
    expect(mocks.notifyTtsConfigChanged).not.toHaveBeenCalled()
  })

  it("cancels a pending draft test when its form closes", async () => {
    mocks.testTtsProvider.mockReturnValue(new Promise(() => {}))
    const user = userEvent.setup()
    render(<TtsProvidersSection />)
    await user.click(
      await screen.findByRole("button", { name: "添加语音服务" }),
    )
    await user.click(
      screen.getByRole("button", { name: "添加 OpenAI 兼容服务" }),
    )
    fireEvent.change(screen.getByLabelText(/声音 ID\s*\*?$/), {
      target: { value: "reader" },
    })
    await user.click(screen.getByRole("button", { name: "测试 reader" }))
    expect(
      screen.getByRole("button", { name: "停止试听 reader" }),
    ).toBeEnabled()
    await user.click(screen.getByRole("button", { name: "关闭" }))
    expect(mocks.cancelTtsSynthesis).toHaveBeenCalledWith(
      mocks.testTtsProvider.mock.calls[0][0],
    )
    expect(mocks.saveTtsProvider).not.toHaveBeenCalled()
  })
})

it("keeps the voice ID placeholder separate from an editable display name", async () => {
  const user = userEvent.setup()
  render(<TtsProvidersSection />)
  await user.click(await screen.findByRole("button", { name: "添加语音服务" }))
  await user.click(screen.getByRole("button", { name: "Qwen" }))
  const id = screen.getByLabelText(/声音 ID\s*\*?$/)
  const name = screen.getByLabelText("显示名称")
  fireEvent.change(id, { target: { value: "Bunny" } })
  expect(id).toHaveValue("Bunny")
  expect(name).toHaveValue("")
  fireEvent.change(id, { target: { value: "custom-voice" } })
  expect(name).toHaveValue("")
  expect(name).toHaveAttribute("placeholder", "custom-voice")
  fireEvent.change(name, { target: { value: "自定义名称" } })
  fireEvent.change(id, { target: { value: "Cherry" } })
  expect(name).toHaveValue("自定义名称")
})

it("saves multiple OpenAI models with a shared voice catalog", async () => {
  const user = userEvent.setup()
  render(<TtsProvidersSection />)
  await user.click(await screen.findByRole("button", { name: "添加语音服务" }))
  await user.click(
    await screen.findByRole("button", { name: "添加 OpenAI 兼容服务" }),
  )
  fireEvent.change(screen.getByLabelText(/声音 ID\s*\*?$/), {
    target: { value: "reader" },
  })
  await user.click(screen.getByRole("button", { name: "添加声音" }))
  fireEvent.change(screen.getAllByLabelText(/声音 ID\s*\*?$/)[1], {
    target: { value: "actor" },
  })
  await user.click(screen.getByRole("button", { name: "添加模型" }))
  fireEvent.change(screen.getAllByLabelText(/模型 ID\s*\*?$/)[1], {
    target: { value: "tts-second" },
  })
  expect(screen.queryByLabelText("默认朗读指令")).not.toBeInTheDocument()
  expect(
    screen
      .getAllByLabelText(/声音 ID\s*\*?$/)
      .map((input) => (input as HTMLInputElement).value),
  ).toEqual(["reader", "actor"])
  await user.click(
    within(screen.getByRole("dialog")).getByRole("button", {
      name: "保存",
    }),
  )
  await waitFor(() =>
    expect(mocks.saveTtsProvider).toHaveBeenCalledWith(
      expect.objectContaining({
        provider: expect.objectContaining({
          voices: ["reader", "actor"],
          models: [
            expect.objectContaining({
              model: "gpt-4o-mini-tts",
              instructions: null,
              responseFormat: "mp3",
              voices: [],
            }),
            expect.objectContaining({
              model: "tts-second",
              instructions: null,
              responseFormat: "mp3",
              voices: [],
            }),
          ],
        }),
      }),
    ),
  )
})

it("keeps OpenAI model-specific voices separate when saving", async () => {
  const user = userEvent.setup()
  render(<TtsProvidersSection />)
  await user.click(await screen.findByRole("button", { name: "添加语音服务" }))
  await user.click(screen.getByRole("button", { name: "添加 OpenAI 兼容服务" }))
  fireEvent.change(screen.getByLabelText(/声音 ID\s*\*?$/), {
    target: { value: "reader" },
  })
  await user.click(screen.getByRole("button", { name: "添加模型" }))
  fireEvent.change(screen.getAllByLabelText(/模型 ID\s*\*?$/)[1], {
    target: { value: "second-tts" },
  })
  await user.click(screen.getByRole("switch", { name: "音色按模型配置" }))
  expect(
    screen.getByRole("button", { name: "模型设置 second-tts" }),
  ).toHaveAttribute("aria-expanded", "true")
  expect(screen.getByLabelText(/声音 ID\s*\*?$/)).toHaveValue("reader")
  fireEvent.change(screen.getByLabelText(/声音 ID\s*\*?$/), {
    target: { value: "actor" },
  })
  await user.click(
    screen.getByRole("button", { name: "模型设置 gpt-4o-mini-tts" }),
  )
  expect(screen.getByLabelText(/声音 ID\s*\*?$/)).toHaveValue("reader")
  expect(screen.queryByLabelText("默认声音")).not.toBeInTheDocument()
  await user.click(
    within(screen.getByRole("dialog")).getByRole("button", {
      name: "保存",
    }),
  )
  await waitFor(() =>
    expect(mocks.saveTtsProvider).toHaveBeenCalledWith(
      expect.objectContaining({
        provider: expect.objectContaining({
          modelScopedVoices: true,
          voices: [],
          models: [
            expect.objectContaining({
              model: "gpt-4o-mini-tts",
              voices: ["reader"],
            }),
            expect.objectContaining({
              model: "second-tts",
              voices: ["actor"],
            }),
          ],
        }),
      }),
    ),
  )
})

it("merges editable system presets with account voices and tests each unsaved voice", async () => {
  mocks.listQwenTtsModels.mockResolvedValue([
    presets[1].defaultModel,
    {
      id: "qwen-new",

      audioFormats: ["wav"],
      supportsInstructions: false,
      voiceDiscovery: true,
      voices: [{ id: "builtin", language: "mul", gender: null }],
    },
  ])
  mocks.discoverQwenTtsVoices.mockResolvedValue([
    { id: "builtin", language: "mul", gender: null },
    { id: "custom", language: "mul", gender: null },
  ])
  render(<TtsProvidersSection />)
  fireEvent.click(await screen.findByRole("button", { name: "添加语音服务" }))
  fireEvent.click(await screen.findByRole("button", { name: /^Qwen$/ }))
  fireEvent.change(screen.getByLabelText("API 密钥或访问令牌"), {
    target: { value: "draft-key" },
  })
  fireEvent.change(screen.getByLabelText(/服务器地址\s*\*?$/), {
    target: { value: presets[1].endpoint },
  })
  fireEvent.click(screen.getByRole("button", { name: "获取可用模型" }))
  fireEvent.click(await screen.findByRole("checkbox", { name: "qwen-new" }))
  fireEvent.click(screen.getByRole("button", { name: "添加所选模型" }))
  await waitFor(() =>
    expect(
      screen
        .getAllByLabelText(/声音 ID\s*\*?$/)
        .map((el) => (el as HTMLInputElement).value),
    ).toEqual(["builtin", "custom"]),
  )
  expect(mocks.discoverQwenTtsVoices).toHaveBeenCalledWith(
    expect.objectContaining({ model: "qwen-new", credential: "draft-key" }),
  )
  fireEvent.click(screen.getByRole("button", { name: "测试 custom" }))
  await waitFor(() =>
    expect(mocks.testTtsProvider).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({
        profile: expect.objectContaining({
          model: "qwen-new",
          options: expect.objectContaining({
            responseFormat: "wav",
          }),
        }),
      }),
      expect.any(String),
      "custom",
    ),
  )
  expect(mocks.saveTtsProvider).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole("button", { name: "删除声音 builtin" }))
  mocks.discoverQwenTtsVoices.mockResolvedValue([
    { id: "custom", language: "mul", gender: null },
  ])
  fireEvent.click(screen.getByRole("button", { name: "获取声音" }))
  await waitFor(() =>
    expect(mocks.discoverQwenTtsVoices).toHaveBeenCalledTimes(2),
  )
  expect(screen.getAllByLabelText(/声音 ID\s*\*?$/)).toHaveLength(1)
  expect(
    screen.getByRole("button", { name: "测试 custom" }),
  ).toBeInTheDocument()
  fireEvent.click(
    within(screen.getByRole("dialog")).getByRole("button", {
      name: "保存",
    }),
  )
  await waitFor(() =>
    expect(mocks.saveTtsProvider).toHaveBeenCalledWith(
      expect.objectContaining({
        provider: expect.objectContaining({
          models: expect.arrayContaining([
            expect.objectContaining({
              model: "qwen-new",

              voices: ["custom"],
            }),
          ]),
        }),
      }),
    ),
  )
})

it("previews a shared voice with the chosen model and preserves saved playback values when editing names", async () => {
  const models = [
    {
      id: "first",
      model: "first-model",

      voices: [],

      responseFormat: "wav",
      instructions: "Warm",
    },
    {
      id: "second",
      model: "second-model",

      voices: [],

      responseFormat: "mp3",
      instructions: null,
    },
  ]
  mocks.getTtsConfig.mockResolvedValue({
    ...config,
    providers: [
      {
        id: "existing-provider",
        name: "Voice service",
        kind: "openAiCompatible",
        endpoint: "https://example.com/v1",
        hasCredential: true,
        modelScopedVoices: false,
        voices: ["reader", "actor"],

        models,
      },
    ],
  })
  const user = userEvent.setup()
  render(<TtsProvidersSection />)
  await user.click(await screen.findByRole("button", { name: /^编辑 / }))
  expect(screen.queryByLabelText("默认声音")).not.toBeInTheDocument()
  expect(screen.queryByLabelText("音频格式")).not.toBeInTheDocument()
  expect(screen.queryByLabelText("默认朗读指令")).not.toBeInTheDocument()
  await user.click(screen.getByRole("combobox", { name: "测试模型" }))
  await user.click(screen.getByRole("option", { name: "second-model" }))
  await user.click(screen.getByRole("button", { name: "测试 actor" }))
  expect(mocks.testTtsProvider).toHaveBeenLastCalledWith(
    expect.any(String),
    expect.objectContaining({
      profile: expect.objectContaining({
        model: "second-model",
        options: expect.objectContaining({
          responseFormat: "mp3",
        }),
      }),
    }),
    expect.any(String),
    "actor",
  )
  fireEvent.change(screen.getByLabelText(/^名称\s*\*?$/), {
    target: { value: "Renamed service" },
  })
  await user.click(screen.getByRole("button", { name: "保存" }))
  await waitFor(() =>
    expect(mocks.saveTtsProvider).toHaveBeenCalledWith(
      expect.objectContaining({
        provider: expect.objectContaining({ name: "Renamed service", models }),
        credential: "fixture-key",
        clearCredential: false,
      }),
    ),
  )
})

it("shows field errors, blocks invalid URLs and clears errors when corrected or removed", async () => {
  const user = userEvent.setup()
  render(<TtsProvidersSection />)
  await user.click(await screen.findByRole("button", { name: "添加语音服务" }))
  await user.click(await screen.findByRole("button", { name: /OpenAI 兼容/ }))
  const endpoint = screen.getByLabelText(/服务器地址/)
  expect(screen.getByLabelText(/声音 ID/)).toHaveAttribute(
    "aria-invalid",
    "false",
  )
  fireEvent.change(endpoint, { target: { value: "invalid-url" } })
  await user.click(
    within(screen.getByRole("dialog")).getByRole("button", {
      name: "保存",
    }),
  )
  expect(endpoint).toHaveAttribute("aria-invalid", "true")
  expect(endpoint).toHaveAccessibleDescription("请输入有效的 URL")
  expect(mocks.saveTtsProvider).not.toHaveBeenCalled()
  fireEvent.change(endpoint, { target: { value: "https://example.com/v1" } })
  expect(endpoint).toHaveAttribute("aria-invalid", "false")

  const voice = screen.getByLabelText(/声音 ID/)
  expect(voice).toHaveAttribute("aria-invalid", "true")
  fireEvent.blur(voice)
  expect(voice).toHaveAttribute("aria-invalid", "true")
  expect(voice).toHaveAccessibleDescription("此项为必填项")
  await user.click(screen.getByRole("button", { name: "添加声音" }))
  fireEvent.change(screen.getAllByLabelText(/声音 ID/)[1], {
    target: { value: "alloy" },
  })
  await user.click(screen.getByRole("button", { name: "删除声音 1" }))
  expect(screen.getByLabelText(/声音 ID/)).toHaveValue("alloy")
  expect(screen.getByLabelText(/声音 ID/)).toHaveAttribute(
    "aria-invalid",
    "false",
  )
})

it("confirms provider deletion before removing it and notifying readers", async () => {
  mocks.getTtsConfig.mockResolvedValue({
    ...config,
    providers: [
      {
        id: "provider-id",
        name: "待删除的语音服务",
        kind: "openAiCompatible",
        endpoint: "https://example.com/v1",
        hasCredential: true,
        modelScopedVoices: false,
        voices: ["alloy"],
        models: [
          {
            id: "model-id",
            model: "tts-1",
            voices: [],
            responseFormat: "mp3",
            instructions: null,
          },
        ],
      },
    ],
  })
  render(<TtsProvidersSection />)
  fireEvent.click(
    await screen.findByRole("button", { name: "删除 待删除的语音服务" }),
  )
  expect(mocks.removeTtsProfile).not.toHaveBeenCalled()
  await waitFor(() =>
    expect(
      within(screen.getByRole("alertdialog")).getByRole("button", {
        name: "删除",
      }),
    ).toBeEnabled(),
  )
  fireEvent.click(
    within(screen.getByRole("alertdialog")).getByRole("button", {
      name: "删除",
    }),
  )
  await waitFor(() =>
    expect(mocks.removeTtsProfile).toHaveBeenCalledWith("provider-id"),
  )
  await waitFor(() =>
    expect(screen.queryByText("待删除的语音服务")).not.toBeInTheDocument(),
  )
  expect(mocks.notifyTtsConfigChanged).toHaveBeenCalledOnce()
})

it("lists all native TTS providers, discovers shared voices with display names, and saves MiniMax", async () => {
  mocks.discoverTtsVoices.mockResolvedValue([
    {
      id: "male-qn-qingse",
      name: "青涩青年",
      language: "zh-CN",
      gender: null,
    },
  ])
  mocks.saveTtsProvider.mockImplementationOnce(async ({ provider }) => ({
    ...config,
    providers: [{ ...provider, id: "saved-minimax", hasCredential: true }],
  }))
  const user = userEvent.setup()
  render(<TtsProvidersSection />)
  await user.click(await screen.findByRole("button", { name: "添加语音服务" }))
  const picker = within(screen.getByRole("dialog"))
  for (const [label, monogram] of [
    ["添加 OpenAI 兼容服务", "OA"],
    ["Qwen", "QW"],
    ["MiniMax", "MM"],
    ["火山引擎（豆包语音）", "VE"],
    ["ElevenLabs", "EL"],
    ["Fish Audio", "FA"],
    ["Google Gemini", "GM"],
  ] as const) {
    const button = picker.getByRole("button", { name: label })
    expect(button).toBeInTheDocument()
    expect(within(button).getByText(monogram)).toBeInTheDocument()
  }

  await user.click(picker.getByRole("button", { name: "MiniMax" }))
  const form = within(screen.getByRole("dialog"))
  expect(form.getByLabelText(/服务器地址\s*\*?$/)).toHaveValue(
    "https://api.minimaxi.com",
  )
  expect(form.getByLabelText(/模型 ID\s*\*?$/)).toHaveValue("speech-2.8-turbo")
  expect(
    form.queryByRole("switch", { name: "音色按模型配置" }),
  ).not.toBeInTheDocument()
  await user.type(form.getByLabelText("API 密钥或访问令牌"), "mm-key")
  await user.click(form.getByRole("button", { name: "获取声音" }))
  await waitFor(() =>
    expect(form.getByLabelText(/声音 ID\s*\*?$/)).toHaveValue("male-qn-qingse"),
  )
  expect(form.getByLabelText("显示名称")).toHaveValue("青涩青年")

  await user.click(form.getByRole("button", { name: "保存" }))
  await waitFor(() =>
    expect(mocks.saveTtsProvider).toHaveBeenCalledWith(
      expect.objectContaining({
        provider: expect.objectContaining({
          kind: "miniMax",
          endpoint: "https://api.minimaxi.com",
          voices: ["male-qn-qingse"],
          voiceNames: { "male-qn-qingse": "青涩青年" },
        }),
        credential: "mm-key",
      }),
    ),
  )
  await waitFor(() =>
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
  )
  expect(screen.queryByText("语音服务已保存。")).not.toBeInTheDocument()
  expect(screen.getByText("MM")).toBeInTheDocument()
})

it("configures Volcengine with model-scoped voices and dual-auth credential hint", async () => {
  const user = userEvent.setup()
  render(<TtsProvidersSection />)
  await user.click(await screen.findByRole("button", { name: "添加语音服务" }))
  await user.click(screen.getByRole("button", { name: "火山引擎（豆包语音）" }))
  const form = within(screen.getByRole("dialog"))
  expect(form.getByLabelText(/^名称\s*\*?$/)).toHaveValue(
    "火山引擎（豆包语音）",
  )
  expect(form.getByLabelText(/服务器地址\s*\*?$/)).toHaveValue(
    "https://openspeech.bytedance.com/api/v3/tts/unidirectional",
  )
  expect(form.getByLabelText(/模型 ID\s*\*?$/)).toHaveValue("seed-tts-2.0")
  expect(form.getByLabelText("API 密钥或访问令牌")).toHaveAttribute(
    "placeholder",
    "API Key 或 AppID:AccessKey",
  )
  expect(
    form.queryByRole("switch", { name: "音色按模型配置" }),
  ).not.toBeInTheDocument()
})

it("prefills international endpoints for Qwen and MiniMax outside Mainland China and offers blank-field suggestions", async () => {
  mockRuntimeRegion("America/New_York", "zh-CN")
  const user = userEvent.setup()
  render(<TtsProvidersSection />)
  await user.click(await screen.findByRole("button", { name: "添加语音服务" }))
  await user.click(screen.getByRole("button", { name: "MiniMax" }))
  const dialog = screen.getByRole("dialog")
  const form = within(dialog)
  const endpoint = form.getByLabelText(/服务器地址\s*\*?$/)
  expect(endpoint).toHaveValue("https://api.minimax.io")
  expect(within(dialog).queryByRole("listbox")).not.toBeInTheDocument()

  await user.clear(endpoint)
  await user.click(endpoint)
  const minimaxSuggestions = within(dialog).getByRole("listbox", {
    name: "建议服务地址",
  })
  expect(
    within(minimaxSuggestions)
      .getAllByRole("option")
      .map((option) => option.textContent),
  ).toEqual([
    expect.stringContaining("https://api.minimax.io"),
    expect.stringContaining("https://api.minimaxi.com"),
  ])
  await user.type(endpoint, "h")
  expect(within(dialog).queryByRole("listbox")).not.toBeInTheDocument()

  await user.clear(endpoint)
  await user.click(endpoint)
  await user.click(
    within(dialog).getByRole("option", {
      name: /https:\/\/api\.minimaxi\.com/,
    }),
  )
  expect(endpoint).toHaveValue("https://api.minimaxi.com")
  expect(within(dialog).queryByRole("listbox")).not.toBeInTheDocument()

  await user.click(form.getByRole("button", { name: "返回" }))
  await user.click(form.getByRole("button", { name: "Qwen" }))
  const qwenEndpoint = form.getByLabelText(/服务器地址\s*\*?$/)
  expect(qwenEndpoint).toHaveValue("https://dashscope-intl.aliyuncs.com/api/v1")
  await user.clear(qwenEndpoint)
  await user.click(qwenEndpoint)
  await user.click(
    within(dialog).getByRole("option", {
      name: /wss:\/\/token-plan\.maas\.qianwenaiapi\.com\/api-ws\/v1\/inference/,
    }),
  )
  expect(qwenEndpoint).toHaveValue(
    "wss://token-plan.maas.qianwenaiapi.com/api-ws/v1/inference",
  )
})

it("shows inline credential field errors instead of generic errors when model discovery, voice discovery, or preview require a credential", async () => {
  const credentialRequiredError = {
    kind: "Credential",
    message:
      "CREDENTIAL_ERROR: TTS_ERROR: unauthorized:TTS_CREDENTIAL_REQUIRED",
  }
  mocks.listQwenTtsModels.mockRejectedValue(credentialRequiredError)
  mocks.discoverTtsVoices.mockRejectedValue(credentialRequiredError)
  mocks.testTtsProvider.mockRejectedValue(credentialRequiredError)

  const user = userEvent.setup()
  render(<TtsProvidersSection />)
  await user.click(await screen.findByRole("button", { name: "添加语音服务" }))
  await user.click(screen.getByRole("button", { name: "Qwen" }))
  const dialog = within(screen.getByRole("dialog"))
  const credential = dialog.getByLabelText("API 密钥或访问令牌")

  await user.click(dialog.getByRole("button", { name: "获取可用模型" }))
  await waitFor(() =>
    expect(credential).toHaveAttribute("aria-invalid", "true"),
  )
  expect(credential).toHaveAccessibleDescription("该操作需要填写访问凭据。")
  expect(dialog.queryByText(/TTS_CREDENTIAL_REQUIRED/)).not.toBeInTheDocument()

  await user.type(credential, "k")
  expect(credential).toHaveAttribute("aria-invalid", "false")

  await user.click(dialog.getByRole("button", { name: "返回" }))
  await user.click(dialog.getByRole("button", { name: "MiniMax" }))
  const miniMaxCredential = dialog.getByLabelText("API 密钥或访问令牌")

  await user.click(dialog.getByRole("button", { name: "获取声音" }))
  await waitFor(() =>
    expect(miniMaxCredential).toHaveAttribute("aria-invalid", "true"),
  )
  expect(miniMaxCredential).toHaveAccessibleDescription(
    "该操作需要填写访问凭据。",
  )
  expect(dialog.queryByText(/TTS_CREDENTIAL_REQUIRED/)).not.toBeInTheDocument()

  await user.type(miniMaxCredential, "x")
  await user.clear(miniMaxCredential)
  expect(miniMaxCredential).toHaveAttribute("aria-invalid", "false")

  const voiceInput = dialog.getByLabelText(/声音 ID\s*\*?$/)
  fireEvent.change(voiceInput, { target: { value: "male-qn-qingse" } })
  await user.click(dialog.getByRole("button", { name: "测试 male-qn-qingse" }))
  await waitFor(() =>
    expect(miniMaxCredential).toHaveAttribute("aria-invalid", "true"),
  )
  expect(miniMaxCredential).toHaveAccessibleDescription(
    "该操作需要填写访问凭据。",
  )
  expect(voiceInput).toHaveAttribute("aria-invalid", "false")
  expect(dialog.queryByText(/TTS_CREDENTIAL_REQUIRED/)).not.toBeInTheDocument()
})

it("binds, switches, and resets global voice archetype slots in SpeechSection", async () => {
  let currentConfig: TtsConfigDto = {
    ...config,
    profiles: [
      {
        id: "p1",
        name: "LocalAI",
        kind: "openAiCompatible",
        model: "qwen3-tts",
        endpoint: "https://tts.example.com/v1",
        hasCredential: false,
        revision: 1,
        voiceNames: { v1: "少年A", v2: "少年B" },
        options: {
          kind: "openAiCompatible",
          responseFormat: "mp3",
          voices: ["v1", "v2"],
        },
      },
    ],
    archetypeVoices: {},
  }
  mocks.getTtsConfig.mockImplementation(async () => currentConfig)
  mocks.listTtsVoices.mockResolvedValue([
    { id: "v1", name: "少年A", language: "zh", gender: "male" },
    { id: "v2", name: "少年B", language: "zh", gender: "male" },
  ])
  mocks.setTtsArchetypeVoice.mockImplementation(
    async (
      slot: keyof NonNullable<TtsConfigDto["archetypeVoices"]>,
      voice:
        | NonNullable<TtsConfigDto["archetypeVoices"]>[keyof NonNullable<
            TtsConfigDto["archetypeVoices"]
          >]
        | null,
    ) => {
      const next = { ...(currentConfig.archetypeVoices ?? {}) }
      if (voice) next[slot] = voice
      else delete next[slot]
      currentConfig = { ...currentConfig, archetypeVoices: next }
      return currentConfig
    },
  )

  const user = userEvent.setup()
  render(<SpeechSection />)

  const engineSelect = await screen.findByRole("combobox", { name: "少年" })
  await user.click(engineSelect)
  await user.click(
    await screen.findByRole("option", { name: "LocalAI/qwen3-tts" }),
  )
  await waitFor(() =>
    expect(mocks.setTtsArchetypeVoice).toHaveBeenCalledWith("youthMale", {
      engine: "provider",
      profileId: "p1",
      voiceId: "v1",
    }),
  )

  const voiceSelect = await screen.findByRole("combobox", {
    name: "少年 · 音色",
  })
  await user.click(voiceSelect)
  await user.click(await screen.findByRole("option", { name: /少年B/ }))
  await waitFor(() =>
    expect(mocks.setTtsArchetypeVoice).toHaveBeenCalledWith("youthMale", {
      engine: "provider",
      profileId: "p1",
      voiceId: "v2",
    }),
  )

  await user.click(screen.getByRole("combobox", { name: "少年" }))
  await user.click(await screen.findByRole("option", { name: "默认" }))
  await waitFor(() =>
    expect(mocks.setTtsArchetypeVoice).toHaveBeenCalledWith("youthMale", null),
  )
})
