import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react-native"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { View } from "react-native"
import * as tts from "@/src/services/core/tts"
import {
  showAlertWithStatusBarRestore,
  showErrorAlert,
} from "@/src/constants/alert-with-status-bar"
import TtsProviderProfileScreen from "./tts-provider-profile-screen"
import {
  closeModelDiscovery,
  useModelDiscoveryStore,
} from "./model-discovery-session"

const mockTranslate = (key: string) => key
const mockRouter = { back: jest.fn(), push: jest.fn(), dismissTo: jest.fn() }
const mockParentNav = { canGoBack: jest.fn(() => false), goBack: jest.fn() }
const mockNavigation = { getParent: () => mockParentNav }
const mockHeader = jest.fn((options: unknown) => ({ options, toolbar: null }))
let mockParams: { kind?: string; providerId?: string } = {}
let mockRegion = {
  regionCode: "CN",
  languageTag: "zh-CN",
  timeZone: "Asia/Shanghai",
}
const mockAudioListeners = new Set<(status: Record<string, unknown>) => void>()
const mockPlayer = {
  addListener: jest.fn(
    (event: string, listener: (status: Record<string, unknown>) => void) => {
      if (event === "playbackStatusUpdate") mockAudioListeners.add(listener)
      return { remove: () => mockAudioListeners.delete(listener) }
    },
  ),
  pause: jest.fn(),
  play: jest.fn(),
  replace: jest.fn(() => {
    for (const listener of mockAudioListeners) {
      listener({ isLoaded: true, didJustFinish: false })
    }
  }),
  setPlaybackRate: jest.fn(),
}
jest.mock("expo-localization", () => ({
  getLocales: () => [
    {
      regionCode: mockRegion.regionCode,
      languageTag: mockRegion.languageTag,
    },
  ],
  getCalendars: () => [{ timeZone: mockRegion.timeZone }],
}))
jest.mock("expo-audio", () => ({
  setAudioModeAsync: jest.fn().mockResolvedValue(undefined),
  useAudioPlayer: () => mockPlayer,
}))
jest.mock("expo-router", () => ({
  Stack: { Screen: () => null },
  router: {
    back: () => mockRouter.back(),
    push: (href: unknown) => mockRouter.push(href),
    dismissTo: (href: unknown) => mockRouter.dismissTo(href),
  },
  useLocalSearchParams: () => mockParams,
  useNavigation: () => mockNavigation,
}))
jest.mock("@expo/vector-icons/MaterialIcons", () => "Icon")
jest.mock("expo-crypto", () => {
  let next = 0
  return { randomUUID: () => `model-${++next}` }
})
jest.mock("react-i18next", () => ({
  useTranslation: () => ({ t: mockTranslate }),
}))
jest.mock("@/tw", () => {
  const rn = jest.requireActual("react-native")
  return { Text: rn.Text, TextInput: rn.TextInput, View: rn.View }
})
jest.mock("@/src/design/tokens", () => ({
  useTheme: () => ({
    colorScheme: "light",
    palette: { text: "#3b2f2f", surface: "#f0e8db" },
  }),
  useThemePalette: () => ({ text: "#3b2f2f", surface: "#f0e8db" }),
}))
jest.mock("@/src/navigation/hooks/use-screen-header", () => ({
  useScreenHeader: (options: unknown) => mockHeader(options),
}))
jest.mock("@/src/navigation/toolbar-action-helpers", () => ({
  createSaveAction: (action: unknown) => action,
}))
jest.mock("@/src/constants/alert-with-status-bar", () => ({
  showAlertWithStatusBarRestore: jest.fn(),
  showErrorAlert: jest.fn(),
}))
jest.mock("@/src/i18n/error-message", () => ({
  errorMessage: (error: Error) => error.message,
}))
jest.mock("@/src/services/core/tts", () => ({
  ...jest.requireActual("@/test/fixtures/qwen-tts"),
  getQwenTtsModels: jest.fn(),
  discoverTtsModels: jest.fn(),
  discoverTtsVoices: jest.fn(),
  discoverQwenTtsVoices: jest.fn(),
  getTtsConfig: jest.fn(),
  getTtsCredential: jest.fn().mockResolvedValue("saved-test-key"),
  getTtsChangeUsage: jest.fn().mockResolvedValue([]),
  saveTtsProvider: jest.fn(),
  removeTtsProfile: jest.fn(),
  previewTtsProvider: jest.fn(),
}))
jest.mock("@/src/components", () => {
  const React = jest.requireActual("react")
  const { Pressable, Text, View, Switch } = jest.requireActual("react-native")
  const Button = ({
    title,
    label,
    accessibilityLabel,
    disabled,
    onPress,
  }: any) =>
    React.createElement(
      Pressable,
      {
        accessibilityRole: "button",
        accessibilityLabel: accessibilityLabel || label || title,
        accessibilityState: { disabled },
        disabled,
        onPress,
      },
      React.createElement(Text, null, title || label),
    )
  const Row = ({ title, label, detail, icon, onPress, children }: any) =>
    React.createElement(
      View,
      null,
      icon?.render ? icon.render({ size: 22, color: "#b5651d" }) : null,
      React.createElement(Button, { title, label, onPress }),
      detail ? React.createElement(Text, null, detail) : null,
      children,
    )
  return {
    ...jest.requireActual("@/test/fixtures/form-controls"),
    ...jest.requireActual("@/src/components/ui/form-input-row"),
    ...jest.requireActual("@/src/components/ui/form-switch"),
    ...jest.requireActual("@/src/components/ui/suggestions-overlay"),
    Button,
    IconButton: ({ label, onPress, disabled, ...props }: any) =>
      React.createElement(Button, {
        ...props,
        title: label,
        label,
        onPress,
        disabled,
      }),
    RoundIconButton: Button,
    ListRow: Row,
    FormLabeledFieldRow: ({ label, children }: any) =>
      React.createElement(
        View,
        null,
        React.createElement(Text, null, label),
        children,
      ),
    FormFieldSwitch: Switch,
    Screen: View,
    SectionCard: View,
    SectionLabel: Text,
    ListMenuRow: ({ title, actions, onPressAction }: any) =>
      React.createElement(
        View,
        null,
        actions.map((action: any) =>
          React.createElement(Button, {
            key: action.id,
            title: `${title}:${action.id}`,
            onPress: () => onPressAction({ nativeEvent: { event: action.id } }),
          }),
        ),
      ),
  }
})
const clients: QueryClient[] = []
function mount(
  params: { kind?: string; providerId?: string } = { kind: "openAiCompatible" },
) {
  mockParams = params
  const client = new QueryClient({
    defaultOptions: { mutations: { retry: false, gcTime: Infinity } },
  })
  clients.push(client)
  return render(
    <QueryClientProvider client={client}>
      <TtsProviderProfileScreen />
    </QueryClientProvider>,
  )
}
function save() {
  act(() =>
    (
      mockHeader.mock.calls.at(-1)![0] as { right: { onPress: () => void }[] }
    ).right
      .at(-1)!
      .onPress(),
  )
}
function addVoice(id: string) {
  const existing = screen
    .queryAllByLabelText("providerEditor.voiceId")
    .find((input) => input.props.value === "")
  if (existing) fireEvent.changeText(existing, id)
  else {
    fireEvent.press(screen.getByText("providerEditor.addVoice"))
    fireEvent.changeText(
      screen.getAllByLabelText("providerEditor.voiceId").at(-1)!,
      id,
    )
  }
}

beforeEach(() => {
  jest.clearAllMocks()
  mockParentNav.canGoBack.mockReturnValue(false)
  closeModelDiscovery()
  jest.spyOn(View.prototype, "measureInWindow").mockImplementation(function (
    this: View,
    callback,
  ) {
    callback(
      0,
      this.props.testID === "tts-suggestions-host" ? 0 : 120,
      360,
      this.props.testID === "tts-suggestions-host" ? 720 : 56,
    )
  })
  mockRegion = {
    regionCode: "CN",
    languageTag: "zh-CN",
    timeZone: "Asia/Shanghai",
  }
  jest.mocked(tts.saveTtsProvider).mockResolvedValue({} as never)
  jest
    .mocked(tts.discoverQwenTtsVoices)
    .mockResolvedValue([{ id: "account", language: "zh" }])
  jest.mocked(tts.discoverTtsVoices).mockResolvedValue([])
  jest.mocked(tts.getQwenTtsModels).mockResolvedValue([
    {
      id: "qwen-new",
      audioFormats: ["wav"],
      supportsInstructions: true,
      voiceDiscovery: true,
      voices: [{ id: "preset", language: "zh" }],
    },
  ])
  jest.mocked(tts.previewTtsProvider).mockResolvedValue({
    path: "/cache/voice.wav",
    mimeType: "audio/wav",
    timings: [],
  })
})
afterEach(() => {
  jest.restoreAllMocks()
  clients.forEach((client) => client.clear())
  clients.length = 0
})

it("persists model and voice IDs, keeps a failed draft open, and exposes only per-voice previews", async () => {
  mount()
  expect(mockHeader.mock.calls.at(-1)?.[0]).not.toHaveProperty("close")
  fireEvent.changeText(
    screen.getByLabelText("providerEditor.modelId"),
    "custom-model",
  )
  addVoice("custom-voice")
  expect(
    screen.getByLabelText("settings.tts.previewAction custom-voice"),
  ).toBeTruthy()
  expect(screen.queryByText("settings.tts.defaultVoice")).toBeNull()
  expect(screen.queryByText("settings.tts.instructions")).toBeNull()
  expect(screen.queryByText("ttsSettings.test")).toBeNull()
  expect(screen.queryByText("aiProviders.endpointHint")).toBeNull()
  jest.mocked(tts.saveTtsProvider).mockRejectedValueOnce(new Error("offline"))
  save()
  await waitFor(() => expect(showErrorAlert).toHaveBeenCalled())
  expect(mockRouter.dismissTo).not.toHaveBeenCalled()
  expect(screen.getByLabelText("providerEditor.voiceId").props.value).toBe(
    "custom-voice",
  )
  save()
  await waitFor(() =>
    expect(mockRouter.dismissTo).toHaveBeenCalledWith(
      "/settings/tts-providers",
    ),
  )
  expect(tts.saveTtsProvider).toHaveBeenLastCalledWith(
    expect.objectContaining({
      provider: expect.objectContaining({
        voices: ["custom-voice"],
        models: [
          expect.objectContaining({
            model: "custom-model",
          }),
        ],
      }),
    }),
  )
})

it("saves catalog models added after the shared voices without assigning a voice to any model", async () => {
  const additions = ["tts-b", "tts-c", "tts-d"]
  jest.mocked(tts.discoverTtsModels).mockResolvedValueOnce(additions)
  mount()
  fireEvent.changeText(screen.getByTestId("provider-model-id-0"), "tts-a")
  addVoice("warm")
  addVoice("bright")
  fireEvent.press(screen.getByText("providerEditor.fetchModels"))
  await waitFor(() =>
    expect(mockRouter.push).toHaveBeenCalledWith("/model-discovery"),
  )
  const session = useModelDiscoveryStore.getState().session
  expect(session?.models.map((item) => item.id)).toEqual(additions)
  await act(async () => {
    await session?.onAdd(additions)
  })
  await screen.findByDisplayValue("tts-d")
  save()
  await waitFor(() => expect(tts.saveTtsProvider).toHaveBeenCalledTimes(1))
  const { provider } = jest.mocked(tts.saveTtsProvider).mock.calls[0]![0]
  expect(provider.voices).toEqual(["warm", "bright"])
  expect(provider.models.map((model) => model.model)).toEqual([
    "tts-a",
    ...additions,
  ])
  for (const model of provider.models)
    expect(model).not.toHaveProperty("defaultVoice")
})

it("keeps model fields visible and expands voices only in model-scoped mode", () => {
  mount()
  const details = "providerEditor.modelDetails gpt-4o-mini-tts"
  expect(screen.queryByLabelText(details)).toBeNull()
  addVoice("alloy")
  fireEvent(
    screen.getByLabelText("aiProviders.modelScopedVoices"),
    "valueChange",
    true,
  )
  expect(screen.getByDisplayValue("alloy")).toBeTruthy()
  fireEvent.press(screen.getByLabelText(details))
  expect(screen.queryByDisplayValue("alloy")).toBeNull()
  expect(screen.getByDisplayValue("gpt-4o-mini-tts")).toBeTruthy()
  fireEvent.press(screen.getByLabelText(details))
  expect(screen.getByDisplayValue("alloy")).toBeTruthy()
  fireEvent(
    screen.getByLabelText("aiProviders.modelScopedVoices"),
    "valueChange",
    false,
  )
  expect(screen.queryByLabelText(details)).toBeNull()
  expect(screen.getByDisplayValue("alloy")).toBeTruthy()
})

it("blocks saving blank model and voice IDs in either voice scope", async () => {
  mount()
  fireEvent.changeText(screen.getByLabelText("providerEditor.modelId"), " ")
  save()
  expect(tts.saveTtsProvider).not.toHaveBeenCalled()
  fireEvent.changeText(
    screen.getByLabelText("providerEditor.modelId"),
    "manual",
  )
  addVoice(" ")
  save()
  expect(tts.saveTtsProvider).not.toHaveBeenCalled()
  fireEvent(
    screen.getByLabelText("aiProviders.modelScopedVoices"),
    "valueChange",
    true,
  )
  save()
  expect(tts.saveTtsProvider).not.toHaveBeenCalled()
  fireEvent.changeText(
    screen.getByLabelText("providerEditor.voiceId"),
    "future-voice",
  )
  save()
  await waitFor(() => expect(tts.saveTtsProvider).toHaveBeenCalled())
})

it.each([
  "wss://token-plan.maas.qianwenaiapi.com/api-ws/v1/inference",
  "https://maas.qianwenaiapi.com/api/v1",
  "https://dashscope.aliyuncs.com/api/v1",
])("fetches %s models explicitly and imports both preset and account voices", async (endpoint) => {
  mount({ kind: "qwen" })
  fireEvent.changeText(screen.getByTestId("tts-provider-endpoint"), endpoint)
  expect(tts.getQwenTtsModels).not.toHaveBeenCalled()
  fireEvent.changeText(
    screen.getByTestId("tts-provider-credential"),
    "draft-key",
  )
  fireEvent.press(screen.getByText("providerEditor.fetchModels"))
  await waitFor(() =>
    expect(mockRouter.push).toHaveBeenCalledWith("/model-discovery"),
  )
  const session = useModelDiscoveryStore.getState().session
  expect(session?.models.map((item) => item.id)).toContain("qwen-new")
  await act(async () => {
    await session?.onAdd(["qwen-new"])
  })
  await screen.findByDisplayValue("account")
  expect(screen.getByDisplayValue("preset")).toBeTruthy()
  fireEvent.changeText(screen.getByDisplayValue("preset"), "future-voice")
  fireEvent.changeText(
    screen.getAllByLabelText("providerEditor.voiceName")[0]!,
    "Narrator",
  )
  save()
  await waitFor(() =>
    expect(tts.saveTtsProvider).toHaveBeenCalledWith(
      expect.objectContaining({
        provider: expect.objectContaining({
          models: [
            expect.objectContaining({
              model: "qwen-new",
              voiceNames: { "future-voice": "Narrator" },
              voices: ["future-voice", "account"],
            }),
          ],
        }),
      }),
    ),
  )
})

it("keeps the voice ID placeholder separate from edited names", () => {
  mount({ kind: "qwen" })
  fireEvent.changeText(screen.getByTestId("tts-voice-id-0"), "Bunny")
  expect(screen.getByTestId("tts-voice-id-0").props.value).toBe("Bunny")
  expect(screen.getByTestId("tts-voice-name-0").props.value).toBe("")
  fireEvent.changeText(screen.getByTestId("tts-voice-id-0"), "custom-voice")
  expect(screen.getByTestId("tts-voice-name-0").props.value).toBe("")
  expect(screen.getByTestId("tts-voice-name-0").props.placeholder).toBe(
    "custom-voice",
  )
  fireEvent.changeText(screen.getByTestId("tts-voice-name-0"), "自定义名称")
  fireEvent.changeText(screen.getByTestId("tts-voice-id-0"), "Cherry")
  expect(screen.getByTestId("tts-voice-name-0").props.value).toBe("自定义名称")
})

it("supports manually entering future model and voice IDs without fetching catalogs", async () => {
  mount({ kind: "qwen" })
  fireEvent.changeText(
    screen.getByTestId("tts-provider-endpoint"),
    "https://dashscope.aliyuncs.com/api/v1",
  )
  expect(screen.getAllByLabelText("providerEditor.modelId")).toHaveLength(1)
  expect(screen.getAllByLabelText("providerEditor.voiceId")).toHaveLength(1)
  fireEvent.changeText(
    screen.getByLabelText("providerEditor.modelId"),
    "qwen-future",
  )
  addVoice("new-voice")
  save()
  await waitFor(() => expect(tts.saveTtsProvider).toHaveBeenCalled())
  expect(tts.getQwenTtsModels).not.toHaveBeenCalled()
  expect(tts.discoverQwenTtsVoices).not.toHaveBeenCalled()
})

it("previews unsaved voice IDs with current credentials and surfaces API failures", async () => {
  mount()
  fireEvent.changeText(
    screen.getByTestId("tts-provider-credential"),
    "draft-key",
  )
  fireEvent.changeText(
    screen.getByTestId("tts-provider-endpoint"),
    "https://draft.example/v1",
  )
  addVoice("first-voice")
  addVoice("unknown-voice")
  jest
    .mocked(tts.previewTtsProvider)
    .mockRejectedValueOnce(new Error("VoiceNotFound"))
  fireEvent.press(
    screen.getByLabelText("settings.tts.previewAction unknown-voice"),
  )
  await screen.findByText("VoiceNotFound")
  fireEvent.press(
    screen.getByLabelText("settings.tts.previewAction unknown-voice"),
  )
  await waitFor(() => expect(mockPlayer.play).toHaveBeenCalled())
  expect(tts.previewTtsProvider).toHaveBeenCalledWith(
    expect.objectContaining({
      credential: "draft-key",
      profile: expect.objectContaining({
        endpoint: "https://draft.example/v1",
      }),
    }),
    "settings.tts.previewText",
    "unknown-voice",
    expect.any(AbortSignal),
  )
  expect(tts.saveTtsProvider).not.toHaveBeenCalled()
})

it("discards fetched models after the endpoint changes", async () => {
  let resolve!: (models: string[]) => void
  jest.mocked(tts.discoverTtsModels).mockReturnValueOnce(
    new Promise((done) => {
      resolve = done
    }),
  )
  mount()
  fireEvent.press(screen.getByText("providerEditor.fetchModels"))
  await waitFor(() => expect(tts.discoverTtsModels).toHaveBeenCalled())
  const signal = jest.mocked(tts.discoverTtsModels).mock.calls[0]![1]!
  fireEvent.changeText(
    screen.getByTestId("tts-provider-endpoint"),
    "https://other.example/v1",
  )
  await act(async () => resolve(["stale-model"]))
  expect(signal.aborted).toBe(true)
  expect(mockRouter.push).not.toHaveBeenCalledWith("/model-discovery")
  expect(useModelDiscoveryStore.getState().session).toBeNull()
})

it("requires confirmation and successful persistence before leaving a deleted provider", async () => {
  jest.mocked(tts.getTtsConfig).mockResolvedValue({
    providers: [
      {
        id: "p",
        name: "Saved",
        kind: "openAiCompatible",
        endpoint: "http://localhost/v1",
        hasCredential: true,
        modelScopedVoices: false,
        voices: ["v"],

        models: [
          {
            id: "m",
            model: "tts",

            responseFormat: "mp3",
            voices: [],
          },
        ],
      },
    ],
  } as never)
  mount({ providerId: "p" } as never)
  await screen.findByLabelText("settings.tts.previewAction v")
  await screen.findByTestId("tts-provider-name")
  expect(mockHeader.mock.calls.at(-1)?.[0]).toEqual(
    expect.objectContaining({
      close: { target: "/settings/tts-providers" },
    }),
  )
  act(() =>
    (
      mockHeader.mock.calls.at(-1)![0] as { right: { onPress: () => void }[] }
    ).right[0]!.onPress(),
  )
  expect(tts.removeTtsProfile).not.toHaveBeenCalled()
  await waitFor(() => expect(showAlertWithStatusBarRestore).toHaveBeenCalled())
  const remove = jest
    .mocked(showAlertWithStatusBarRestore)
    .mock.calls.at(-1)![2]!
    .find((button) => button.style === "destructive")!
  jest.mocked(tts.removeTtsProfile).mockRejectedValueOnce(new Error("storage"))
  await act(async () => remove.onPress?.())
  await waitFor(() => expect(showErrorAlert).toHaveBeenCalled())
  expect(mockRouter.dismissTo).not.toHaveBeenCalled()
  jest.mocked(tts.removeTtsProfile).mockResolvedValue({} as never)
  await act(async () => remove.onPress?.())
  await waitFor(() =>
    expect(mockRouter.dismissTo).toHaveBeenCalledWith(
      "/settings/tts-providers",
    ),
  )
})

it("discovers shared voices with display names for native providers and saves them", async () => {
  jest.mocked(tts.discoverTtsVoices).mockResolvedValueOnce([
    {
      id: "male-qn-qingse",
      name: "青涩青年",
      language: "zh-CN",
    },
  ])
  mount({ kind: "miniMax" })
  expect(screen.getByTestId("tts-provider-endpoint").props.value).toBe(
    "https://api.minimaxi.com",
  )
  expect(screen.queryByLabelText("aiProviders.modelScopedVoices")).toBeNull()
  fireEvent.changeText(screen.getByTestId("tts-provider-credential"), "mm-key")
  fireEvent.press(screen.getByText("providerEditor.fetchVoices"))
  await screen.findByDisplayValue("male-qn-qingse")
  expect(screen.getByDisplayValue("青涩青年")).toBeTruthy()
  save()
  await waitFor(() =>
    expect(tts.saveTtsProvider).toHaveBeenCalledWith(
      expect.objectContaining({
        provider: expect.objectContaining({
          kind: "miniMax",
          voices: ["male-qn-qingse"],
          voiceNames: { "male-qn-qingse": "青涩青年" },
        }),
        credential: "mm-key",
      }),
    ),
  )
})

it("configures Volcengine with model-scoped voices and credential format hint", () => {
  mount({ kind: "volcengine" })
  expect(screen.getByTestId("tts-provider-endpoint").props.value).toBe(
    "https://openspeech.bytedance.com/api/v3/tts/unidirectional",
  )
  expect(screen.getByTestId("tts-provider-credential").props.placeholder).toBe(
    "ttsProviders.volcengineCredentialHint",
  )
  expect(screen.queryByLabelText("aiProviders.modelScopedVoices")).toBeNull()
})

it("prefills region-specific endpoints for Qwen and MiniMax and manages blank-field suggestions", () => {
  mockRegion = {
    regionCode: "US",
    languageTag: "zh-CN",
    timeZone: "America/New_York",
  }
  const first = mount({ kind: "miniMax" })
  expect(screen.getByTestId("tts-provider-endpoint").props.value).toBe(
    "https://api.minimax.io",
  )
  expect(screen.queryByTestId("tts-endpoint-suggestions")).toBeNull()
  first.unmount()

  mount({ kind: "qwen" })
  const endpoint = screen.getByTestId("tts-provider-endpoint")
  expect(endpoint.props.value).toBe(
    "https://dashscope-intl.aliyuncs.com/api/v1",
  )
  expect(screen.queryByTestId("tts-endpoint-suggestions")).toBeNull()

  fireEvent.changeText(endpoint, "")
  fireEvent(endpoint, "focus")
  const host = screen.getByTestId("tts-suggestions-host")
  expect(within(host).getByTestId("tts-endpoint-suggestions")).toBeTruthy()
  expect(
    within(host).getByText("https://dashscope-intl.aliyuncs.com/api/v1"),
  ).toBeTruthy()
  expect(
    within(host).getByText("https://dashscope.aliyuncs.com/api/v1"),
  ).toBeTruthy()

  fireEvent.press(within(host).getByTestId("tts-endpoint-suggestions-dismiss"))
  expect(screen.queryByTestId("tts-endpoint-suggestions")).toBeNull()

  fireEvent(endpoint, "pressIn")
  expect(within(host).getByTestId("tts-endpoint-suggestions")).toBeTruthy()

  fireEvent.changeText(endpoint, "h")
  expect(screen.queryByTestId("tts-endpoint-suggestions")).toBeNull()

  fireEvent.changeText(endpoint, "")
  fireEvent(endpoint, "focus")
  fireEvent.press(
    within(host).getByLabelText(
      "ttsProviders.endpoints.dashscopeChina, https://dashscope.aliyuncs.com/api/v1",
    ),
  )
  expect(screen.getByTestId("tts-provider-endpoint").props.value).toBe(
    "https://dashscope.aliyuncs.com/api/v1",
  )
  expect(screen.queryByTestId("tts-endpoint-suggestions")).toBeNull()
})

it("shows inline credential field errors instead of generic errors when discovery or preview require a credential", async () => {
  const credentialError = new Error(
    "CREDENTIAL_ERROR: TTS_ERROR: unauthorized:TTS_CREDENTIAL_REQUIRED",
  )
  jest.mocked(tts.getQwenTtsModels).mockRejectedValue(credentialError)
  jest.mocked(tts.discoverTtsVoices).mockRejectedValue(credentialError)
  jest.mocked(tts.previewTtsProvider).mockRejectedValue(credentialError)

  const qwen = mount({ kind: "qwen" })
  fireEvent.press(screen.getByText("providerEditor.fetchModels"))
  await screen.findByText("ttsProviders.credentialRequired")
  expect(screen.queryByText(/TTS_CREDENTIAL_REQUIRED/)).toBeNull()

  fireEvent.changeText(screen.getByTestId("tts-provider-credential"), "k")
  expect(screen.queryByText("ttsProviders.credentialRequired")).toBeNull()
  qwen.unmount()

  mount({ kind: "miniMax" })
  fireEvent.press(screen.getByText("providerEditor.fetchVoices"))
  await screen.findByText("ttsProviders.credentialRequired")
  expect(screen.queryByText(/TTS_CREDENTIAL_REQUIRED/)).toBeNull()

  fireEvent.changeText(screen.getByTestId("tts-provider-credential"), "x")
  fireEvent.changeText(screen.getByTestId("tts-provider-credential"), "")
  expect(screen.queryByText("ttsProviders.credentialRequired")).toBeNull()

  addVoice("male-qn-qingse")
  fireEvent.press(
    screen.getByLabelText("settings.tts.previewAction male-qn-qingse"),
  )
  await screen.findByText("ttsProviders.credentialRequired")
  expect(screen.queryByText(/TTS_CREDENTIAL_REQUIRED/)).toBeNull()
})

it("virtualizes large shared and model-scoped voice catalogs on initial mount without losing voices on save", async () => {
  const voiceIds = Array.from({ length: 150 }, (_, i) => `voice-${i}`)
  const voiceNames = Object.fromEntries(
    voiceIds.map((id, i) => [id, `Voice ${i}`]),
  )

  jest.mocked(tts.getTtsConfig).mockResolvedValueOnce({
    providers: [
      {
        id: "mm-large",
        name: "MiniMax",
        kind: "miniMax",
        endpoint: "https://api.minimaxi.com",
        hasCredential: true,
        modelScopedVoices: false,
        voices: voiceIds,
        voiceNames,
        models: [
          {
            id: "m-1",
            model: "speech-2.8-hd",
            responseFormat: "mp3",
            voices: [],
          },
        ],
      },
    ],
  } as never)

  const shared = mount({ providerId: "mm-large" })
  await screen.findByTestId("tts-voice-id-0")
  expect(screen.getByTestId("tts-provider-form-list")).toBeTruthy()
  const mountedSharedInputs = screen.getAllByLabelText("providerEditor.voiceId")
  expect(mountedSharedInputs.length).toBeGreaterThan(0)
  expect(mountedSharedInputs.length).toBeLessThan(20)
  expect(screen.queryByTestId("tts-voice-id-149")).toBeNull()

  fireEvent.changeText(screen.getByTestId("tts-voice-id-0"), "voice-0-edited")
  save()
  await waitFor(() => expect(tts.saveTtsProvider).toHaveBeenCalledTimes(1))
  const savedShared = jest.mocked(tts.saveTtsProvider).mock.calls[0]![0]
  expect(savedShared.provider.voices).toHaveLength(150)
  expect(savedShared.provider.voices[0]).toBe("voice-0-edited")
  expect(savedShared.provider.voices[149]).toBe("voice-149")
  shared.unmount()

  jest.mocked(tts.getTtsConfig).mockResolvedValueOnce({
    providers: [
      {
        id: "volc-large",
        name: "Volcengine",
        kind: "volcengine",
        endpoint: "https://openspeech.bytedance.com/api/v3/tts/unidirectional",
        hasCredential: true,
        modelScopedVoices: true,
        voices: [],
        models: [
          {
            id: "vm-1",
            model: "seed-tts-2.0",
            responseFormat: "mp3",
            voices: voiceIds,
            voiceNames,
          },
        ],
      },
    ],
  } as never)

  mount({ providerId: "volc-large" })
  await screen.findByTestId("tts-voice-id-0")
  const mountedScopedInputs = screen.getAllByLabelText("providerEditor.voiceId")
  expect(mountedScopedInputs.length).toBeGreaterThan(0)
  expect(mountedScopedInputs.length).toBeLessThan(20)
  expect(screen.queryByTestId("tts-voice-id-149")).toBeNull()

  save()
  await waitFor(() => expect(tts.saveTtsProvider).toHaveBeenCalledTimes(2))
  const savedScoped = jest.mocked(tts.saveTtsProvider).mock.calls[1]![0]
  expect(savedScoped.provider.models[0]?.voices).toHaveLength(150)
})

it("renders provider type options with monogram icons and navigates to the chosen form", () => {
  mount({})
  expect(mockHeader.mock.calls.at(-1)?.[0]).toEqual(
    expect.objectContaining({
      close: { target: "/settings/tts-providers" },
    }),
  )
  for (const monogram of ["OA", "QW", "MM", "VE", "EL", "FA", "GM"]) {
    expect(screen.getByText(monogram)).toBeTruthy()
  }
  fireEvent.press(screen.getByText("MiniMax"))
  expect(mockRouter.push).toHaveBeenCalledWith({
    pathname: "/settings/tts-provider-type/[kind]",
    params: { kind: "miniMax" },
  })
})
