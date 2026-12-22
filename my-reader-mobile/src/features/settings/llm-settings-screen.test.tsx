import { Text } from "react-native"
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react-native"
import {
  QueryClient,
  QueryClientProvider,
  notifyManager,
} from "@tanstack/react-query"
import * as llm from "@/src/services/core/llm"
import * as narration from "@/src/services/core/narration"
import { showAlertWithStatusBarRestore } from "@/src/constants/alert-with-status-bar"
import type { MobileTtsConfig } from "@/src/services/core/tts"
import type { ReaderChromePalette } from "@/src/design/reader-chrome-palette"
import type { Library } from "@my-reader/tools/types/library"
import LlmSettingsScreen from "./llm-settings-screen"
import LlmProviderFormScreen from "./llm-provider-form-screen"
import {
  closeModelDiscovery,
  useModelDiscoveryStore,
} from "./model-discovery-session"
import { BookNarrationSettings } from "../reader/components/reader/chrome/BookNarrationSettings"

const mockRouter = { push: jest.fn(), back: jest.fn(), dismissTo: jest.fn() }
const mockParentNavigation = {
  canGoBack: jest.fn(() => false),
  goBack: jest.fn(),
}
const mockHeader = jest.fn((_options: unknown) => ({
  options: {},
  toolbar: null,
}))
let mockParams: { providerId?: string } = {}
jest.mock("expo-router", () => ({
  router: {
    push: (route: unknown) => mockRouter.push(route),
    back: () => mockRouter.back(),
    dismissTo: (route: unknown) => mockRouter.dismissTo(route),
  },
  Stack: { Screen: () => null },
  useLocalSearchParams: () => mockParams,
  useNavigation: () => ({ getParent: () => mockParentNavigation }),
}))
jest.mock("@/src/navigation/hooks/use-screen-header", () => ({
  useScreenHeader: (options: unknown) => mockHeader(options),
}))

jest.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}))
jest.mock("@/tw", () => {
  const rn = jest.requireActual("react-native")
  return {
    Text: rn.Text,
    TextInput: rn.TextInput,
    View: rn.View,
    Pressable: rn.Pressable,
    TouchableHighlight: rn.TouchableHighlight,
  }
})
jest.mock("@/src/design/tokens", () => ({ useThemePalette: () => ({}) }))
jest.mock("@/src/i18n/error-message", () => ({
  errorMessage: (error: Error) => error.message,
}))
jest.mock("@/src/constants/alert-with-status-bar", () => ({
  showAlertWithStatusBarRestore: jest.fn(),
}))
jest.mock("@my-reader/readium", () => ({
  tts: {
    getSystemVoices: jest
      .fn()
      .mockResolvedValue([{ id: "system-a", name: "System A" }]),
  },
}))
jest.mock("@/src/services/core/tts", () => ({
  listTtsVoices: jest
    .fn()
    .mockResolvedValue([{ id: "voice-a", name: "Voice A" }]),
}))
jest.mock("@/src/services/core/llm", () => ({
  getLlmConfig: jest.fn(),
  getLlmCredential: jest.fn().mockResolvedValue("saved-test-key"),
  saveLlmProvider: jest.fn(),
  removeLlmProfile: jest.fn(),
  selectLlmProfile: jest.fn(),
  listLlmModels: jest.fn(),
  probeLlmProfile: jest.fn(),
}))
jest.mock("@/src/services/core/narration", () => ({
  getBookNarration: jest.fn(),
  saveBookNarration: jest.fn(),
  importBookCharacters: jest.fn(),
  searchBookCharacterSources: jest.fn(),
  draftBookCharacters: jest.fn(),
  previewBookNarrationMerge: jest.fn(),
  mergeBookNarration: jest.fn(),
}))
jest.mock("@/src/components", () => {
  const React = jest.requireActual("react")
  const { Pressable, Text, View } = jest.requireActual("react-native")
  const Button = ({ children, title, disabled, onPress }: any) =>
    React.createElement(
      Pressable,
      {
        accessibilityRole: "button",
        accessibilityState: { disabled: Boolean(disabled) },
        disabled,
        onPress,
      },
      children ?? React.createElement(Text, null, title),
    )
  const Row = ({ title, onPress, children, label }: any) =>
    React.createElement(
      View,
      null,
      React.createElement(Button, { title: title ?? label, onPress }),
      children,
    )
  const Menu = ({ title, detail, actions, onPressAction }: any) =>
    React.createElement(
      View,
      { testID: title },
      detail ? React.createElement(Text, null, detail) : null,
      actions.map((action: any) =>
        React.createElement(Button, {
          key: action.id,
          title: `${title}:${action.id}`,
          onPress: () => onPressAction({ nativeEvent: { event: action.id } }),
        }),
      ),
    )
  return {
    ...jest.requireActual("@/test/fixtures/form-controls"),
    ...jest.requireActual("@/src/components/ui/form-input-row"),
    ...jest.requireActual("@/src/components/ui/form-switch"),
    AnchoredSuggestions: () => null,
    Button,
    EmptyState: ({ title, detail, action }: any) =>
      React.createElement(
        View,
        null,
        React.createElement(Text, null, title),
        React.createElement(Text, null, detail),
        action,
      ),
    PrimaryButton: Button,
    Screen: View,
    SectionCard: View,
    SectionLabel: Text,
    SuggestionsOverlayHost: View,
    IconButton: ({ label, onPress, disabled, ...props }: any) =>
      React.createElement(Button, {
        ...props,
        title: label,
        label,
        onPress,
        disabled,
      }),
    RoundIconButton: ({ label, onPress }: any) =>
      React.createElement(Button, { title: label, onPress }),
    FormLabeledFieldRow: Row,
    FormFieldSwitch: jest.requireActual("react-native").Switch,
    ListRow: Row,
    ListMenuRow: Menu,
  }
})
jest.mock("../reader/components/reader/chrome/ReaderTtsSettingsFields", () => {
  const React = jest.requireActual("react")
  const { Pressable, Text, TextInput, View } =
    jest.requireActual("react-native")
  return {
    ProviderTextField: ({ label, ...props }: any) =>
      React.createElement(TextInput, { ...props, accessibilityLabel: label }),
    ReaderTtsMenuRow: ({ title, actions, onSelect }: any) =>
      React.createElement(
        View,
        null,
        actions.map((action: any) =>
          React.createElement(
            Pressable,
            { key: action.id, onPress: () => onSelect(action.id) },
            React.createElement(Text, null, `${title}:${action.id}`),
          ),
        ),
      ),
  }
})
const profile: llm.LlmProfile = {
  id: "p",
  name: "Provider",
  protocol: "chatCompletions",
  endpoint: "http://localhost/v1",
  model: "model",
  contextWindow: 32768,
  revision: 1,
  hasCredential: true,
}
const config: llm.LlmSettings = {
  profiles: [profile],
  providers: [
    {
      ...profile,
      models: [
        {
          id: profile.id,
          model: profile.model,

          contextWindow: profile.contextWindow,
        },
      ],
    },
  ],
  defaultProfileId: "p",
}
const narrator: narration.BookCharacter = {
  id: "narrator",
  name: "Narrator",
  nicknames: [],
  description: "",
  instructions: "",
}
const alice: narration.BookCharacter = {
  id: "stable-alice",
  name: "Alice",
  nicknames: ["A"],
  description: "manual identity",
  instructions: "gentle",
  voice: { engine: "provider", profileId: "tts-a", voiceId: "voice-a" },
}
const settings: narration.BookNarrationSettings = {
  bookId: 7,
  enabled: true,
  revision: 2,
  scopeId: "book:fixture",
  mergeSources: [],
  identityRevision: 1,
  characters: [narrator, alice],
}
const book = {
  library: { id: "library" } as Library,
  bookId: 7,
  title: "Novel",
  authors: ["Writer"],
  language: "en",
}
const tts = {
  profiles: [
    { id: "tts-a", name: "A" },
    { id: "tts-b", name: "B" },
  ],
} as MobileTtsConfig
const clients: QueryClient[] = []
beforeAll(() => notifyManager.setNotifyFunction((notify) => act(notify)))
afterAll(() => notifyManager.setNotifyFunction((notify) => notify()))
afterEach(() => {
  clients.forEach((client) => client.clear())
  clients.length = 0
})
function mount(kind: "settings" | "form" | "reader" = "settings") {
  const ui =
    kind === "reader" ? (
      reader()
    ) : kind === "form" ? (
      <LlmProviderFormScreen />
    ) : (
      <LlmSettingsScreen />
    )
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: Infinity },
      mutations: { retry: false, gcTime: Infinity },
    },
  })
  clients.push(client)
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>)
}

function headerAction(label: string) {
  const actions = (
    mockHeader.mock.calls.at(-1)![0] as {
      right: { label: string; onPress: () => void }[]
    }
  ).right
  act(() => actions.find((action) => action.label === label)!.onPress())
}

const onSubviewChange = jest.fn()
function reader() {
  return (
    <BookNarrationSettings
      book={book}
      onSubviewChange={onSubviewChange}
      config={tts}
      palette={{} as ReaderChromePalette}
    />
  )
}
beforeEach(() => {
  jest.clearAllMocks()
  mockParentNavigation.canGoBack.mockReturnValue(false)
  mockParams = {}
  jest.mocked(llm.getLlmConfig).mockResolvedValue(config)
  jest.mocked(llm.saveLlmProvider).mockResolvedValue(config)
  jest
    .mocked(llm.removeLlmProfile)
    .mockResolvedValue({ ...config, profiles: [] })
  jest.mocked(llm.selectLlmProfile).mockResolvedValue(config)
  jest.mocked(llm.listLlmModels).mockResolvedValue(["discovered"])
  jest.mocked(llm.probeLlmProfile).mockResolvedValue(undefined)
  jest.mocked(narration.getBookNarration).mockResolvedValue(settings)
  jest
    .mocked(narration.saveBookNarration)
    .mockImplementation(async (_library, value) => value)
})
it("reloads providers from Core when the cache contains the old flat profile schema", async () => {
  mockParams = { providerId: "p" }
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity } },
  })
  clients.push(client)
  client.setQueryData(["llm-settings"], {
    profiles: [profile],
    defaultProfileId: profile.id,
  })
  render(
    <QueryClientProvider client={client}>
      <LlmProviderFormScreen />
    </QueryClientProvider>,
  )
  await screen.findByLabelText("providerEditor.modelId")
  expect(screen.getByLabelText("providerEditor.modelId").props.value).toBe(
    "model",
  )
  expect(llm.getLlmConfig).toHaveBeenCalledTimes(1)
})

it("preserves each model when switching and saves one provider with multiple models", async () => {
  mockParams = { providerId: "p" }
  mount("form")
  await screen.findByLabelText("providerEditor.modelId")
  fireEvent.press(screen.getByText("aiProviders.addModel"))
  fireEvent.changeText(
    screen.getByTestId("provider-model-id-1"),
    "second-model",
  )
  expect(screen.queryByLabelText("llm.context")).toBeNull()
  fireEvent.press(screen.getByText("providerEditor.modelDetails second-model"))
  fireEvent.changeText(screen.getByLabelText("llm.context"), "65536")
  fireEvent.press(screen.getByText("providerEditor.modelDetails model"))
  expect(screen.getByLabelText("llm.context").props.value).toBe("32768")
  expect(screen.getByDisplayValue("second-model")).toBeTruthy()
  fireEvent.press(screen.getByText("providerEditor.modelDetails second-model"))
  expect(screen.getByLabelText("llm.context").props.value).toBe("65536")
  expect(screen.getByDisplayValue("model")).toBeTruthy()
  headerAction("llm.save")
  await waitFor(() =>
    expect(llm.saveLlmProvider).toHaveBeenCalledWith(
      expect.objectContaining({
        provider: expect.objectContaining({
          id: "p",
          models: [
            { id: "p", model: "model", contextWindow: 32768 },
            expect.objectContaining({
              model: "second-model",
              contextWindow: 65536,
            }),
          ],
        }),
      }),
      expect.anything(),
    ),
  )
})

it("accepts only integer digits for token limits and requires a model ID before saving", async () => {
  mount("form")
  fireEvent.changeText(screen.getByLabelText("llm.name"), "Local")
  headerAction("llm.save")
  expect(llm.saveLlmProvider).not.toHaveBeenCalled()
  fireEvent.changeText(
    screen.getByLabelText("providerEditor.modelId"),
    "manual",
  )
  fireEvent.press(screen.getByText("providerEditor.modelDetails manual"))
  fireEvent.changeText(
    screen.getByLabelText("providerEditor.maxOutput"),
    "4096",
  )
  for (const value of [
    "abc",
    "1e4",
    "-8192",
    "8192.5",
    "12345678901234567890",
  ]) {
    fireEvent.changeText(screen.getByLabelText("llm.context"), value)
    fireEvent.changeText(
      screen.getByLabelText("providerEditor.maxOutput"),
      value,
    )
  }
  expect(screen.getByLabelText("llm.context").props.value).toBe("32768")
  expect(screen.getByLabelText("providerEditor.maxOutput").props.value).toBe(
    "4096",
  )
  fireEvent.changeText(screen.getByLabelText("llm.context"), "")
  expect(screen.getByLabelText("llm.context").props.value).toBe("")
  headerAction("llm.save")
  expect(llm.saveLlmProvider).not.toHaveBeenCalled()
  fireEvent.changeText(screen.getByLabelText("llm.context"), "65536")
  fireEvent.changeText(screen.getByLabelText("providerEditor.maxOutput"), "")
  headerAction("llm.save")
  await waitFor(() =>
    expect(llm.saveLlmProvider).toHaveBeenCalledWith(
      expect.objectContaining({
        provider: expect.objectContaining({
          models: [
            expect.objectContaining({
              model: "manual",
              contextWindow: 65536,
              maxOutputTokens: undefined,
            }),
          ],
        }),
      }),
      expect.anything(),
    ),
  )
})

it("saves a manually entered model without discovery, and clears connection success after changing the draft", async () => {
  mount("form")
  fireEvent.changeText(screen.getByLabelText("llm.name"), "Local")
  fireEvent.changeText(
    screen.getByLabelText("providerEditor.modelId"),
    "manual-model",
  )
  fireEvent.changeText(screen.getByLabelText("llm.key"), "secret")
  fireEvent.press(screen.getByText("llm.test"))
  await screen.findByText("llm.testPassed")
  fireEvent.changeText(
    screen.getByLabelText("providerEditor.modelId"),
    "manual-model-2",
  )
  expect(screen.queryByText("llm.testPassed")).toBeNull()
  headerAction("llm.save")
  await waitFor(() =>
    expect(llm.saveLlmProvider).toHaveBeenCalledWith(
      expect.objectContaining({
        provider: expect.objectContaining({
          models: [expect.objectContaining({ model: "manual-model-2" })],
        }),
        credential: "secret",
      }),
      expect.anything(),
    ),
  )
  expect(llm.listLlmModels).not.toHaveBeenCalled()
})
it("loads the saved key, discovers models, and clears the key by saving an empty field", async () => {
  mockParams = { providerId: "p" }
  mount("form")
  await screen.findByLabelText("llm.key")
  expect(screen.getByLabelText("llm.key").props.value).toBe("saved-test-key")
  fireEvent.press(screen.getByText("providerEditor.fetchModels"))
  await waitFor(() =>
    expect(mockRouter.push).toHaveBeenCalledWith("/model-discovery"),
  )
  const discovery = useModelDiscoveryStore.getState().session
  expect(discovery?.models.map((item) => item.id)).toEqual(["discovered"])
  await act(async () => {
    await discovery?.onAdd(["discovered"])
    closeModelDiscovery()
  })
  fireEvent.press(screen.getByText("providerEditor.modelDetails discovered"))
  fireEvent.press(screen.getByText("llm.protocol:responses"))
  fireEvent.changeText(screen.getByLabelText("llm.context"), "65536")
  fireEvent.changeText(screen.getByLabelText("llm.key"), "")
  headerAction("llm.save")
  await waitFor(() =>
    expect(llm.saveLlmProvider).toHaveBeenCalledWith(
      expect.objectContaining({
        clearCredential: true,
        provider: expect.objectContaining({
          id: "p",
          protocol: "responses",
          models: [
            expect.objectContaining({ model: "model" }),
            expect.objectContaining({
              model: "discovered",
              contextWindow: 65536,
            }),
          ],
        }),
      }),
      expect.anything(),
    ),
  )
  expect(mockRouter.dismissTo).toHaveBeenCalledWith("/settings/llm-providers")
})

it("opens provider forms as modals from the stack list and exposes add in the top-right toolbar", async () => {
  mount()
  fireEvent.press(await screen.findByText("Provider"))
  expect(mockRouter.push).toHaveBeenLastCalledWith({
    pathname: "/settings/llm-provider",
    params: { providerId: "p" },
  })
  expect(screen.queryByLabelText("llm.key")).toBeNull()
  expect(screen.queryByText("llm.add")).toBeNull()
  expect(mockHeader.mock.calls.at(-1)?.[0]).not.toHaveProperty("close")
  expect(mockHeader.mock.calls.at(-1)?.[0]).not.toHaveProperty("back")
  headerAction("llm.add")
  expect(mockRouter.push).toHaveBeenLastCalledWith("/settings/llm-provider")
  expect(screen.getByText("Provider/model")).toBeTruthy()
  fireEvent.press(screen.getByText("llm.default:none"))
  await waitFor(() =>
    expect(llm.selectLlmProfile).toHaveBeenLastCalledWith(
      undefined,
      expect.anything(),
    ),
  )
  fireEvent.press(screen.getByText("llm.default:p"))
  await waitFor(() =>
    expect(llm.selectLlmProfile).toHaveBeenLastCalledWith(
      "p",
      expect.anything(),
    ),
  )
})

it("shows an empty state with an add button and hides the toolbar add action when no LLM providers exist", async () => {
  jest.mocked(llm.getLlmConfig).mockResolvedValueOnce({
    profiles: [],
    providers: [],
    defaultProfileId: undefined,
  })
  mount()
  expect(await screen.findByText("settings.llm.noProviders")).toBeTruthy()
  expect(screen.getByText("settings.llm.noProvidersDetail")).toBeTruthy()
  expect(screen.queryByText("llm.default:none")).toBeNull()
  expect(
    (mockHeader.mock.calls.at(-1)?.[0] as { right?: unknown[] }).right,
  ).toEqual([])
  fireEvent.press(screen.getByText("llm.add"))
  expect(mockRouter.push).toHaveBeenLastCalledWith("/settings/llm-provider")
})

it("shows a modal close action and confirms deletion before removing the provider", async () => {
  mockParams = { providerId: "p" }
  mount("form")
  await screen.findByLabelText("llm.key")
  expect(screen.queryByText("llm.cancel")).toBeNull()
  expect(mockHeader.mock.calls.at(-1)?.[0]).toEqual(
    expect.objectContaining({
      close: { target: "/settings/llm-providers" },
    }),
  )
  const right = (
    mockHeader.mock.calls.at(-1)![0] as { right: { label: string }[] }
  ).right
  expect(right.map((action) => action.label)).toEqual([
    "rowActions.delete",
    "llm.save",
  ])
  headerAction("rowActions.delete")
  expect(llm.removeLlmProfile).not.toHaveBeenCalled()
  const remove = jest
    .mocked(showAlertWithStatusBarRestore)
    .mock.calls.at(-1)![2]!
    .find((button) => button.style === "destructive")!
  jest.mocked(llm.removeLlmProfile).mockRejectedValueOnce(new Error("offline"))
  act(() => remove.onPress?.())
  await screen.findByText("offline")
  expect(mockRouter.dismissTo).not.toHaveBeenCalled()
  headerAction("rowActions.delete")
  act(() =>
    jest
      .mocked(showAlertWithStatusBarRestore)
      .mock.calls.at(-1)![2]!
      .find((button) => button.style === "destructive")!
      .onPress?.(),
  )
  await waitFor(() =>
    expect(mockRouter.dismissTo).toHaveBeenCalledWith(
      "/settings/llm-providers",
    ),
  )
})
it("shows role controls only after enabling a book with a configured LLM and acceptance", async () => {
  const completeSave: ((value: narration.BookNarrationSettings) => void)[] = []
  jest
    .mocked(narration.saveBookNarration)
    .mockImplementation(
      () => new Promise((resolve) => completeSave.push(resolve)),
    )
  jest
    .mocked(narration.getBookNarration)
    .mockResolvedValue({ ...settings, enabled: false })
  jest
    .mocked(llm.getLlmConfig)
    .mockResolvedValueOnce({ ...config, defaultProfileId: undefined })
  mount("reader")
  const toggle = await screen.findByLabelText("narration.enabled")
  expect(screen.queryByText("narration.edit")).toBeNull()
  fireEvent(toggle, "valueChange", true)
  await screen.findByText("narration.llmRequired")
  expect(narration.saveBookNarration).not.toHaveBeenCalled()
  fireEvent(toggle, "valueChange", true)
  await waitFor(() => expect(showAlertWithStatusBarRestore).toHaveBeenCalled())
  const buttons = jest.mocked(showAlertWithStatusBarRestore).mock.calls[0]![2]!
  await act(async () => buttons[1]!.onPress?.())
  await waitFor(() => expect(completeSave).toHaveLength(1))
  await waitFor(() =>
    expect(screen.getByLabelText("narration.enabled")).toHaveProp(
      "disabled",
      true,
    ),
  )
  expect(screen.queryByText("narration.edit")).toBeNull()
  await act(async () => completeSave[0]!({ ...settings, enabled: true }))
  await screen.findByText("narration.edit")
  await waitFor(() =>
    expect(screen.getByLabelText("narration.enabled")).toHaveProp(
      "disabled",
      false,
    ),
  )
  fireEvent(screen.getByLabelText("narration.enabled"), "valueChange", false)
  await waitFor(() =>
    expect(narration.saveBookNarration).toHaveBeenLastCalledWith(
      book.library,
      expect.objectContaining({ enabled: false }),
    ),
  )
  await waitFor(() => expect(completeSave).toHaveLength(2))
  await act(async () => completeSave[1]!({ ...settings, enabled: false }))
  await waitFor(() => expect(screen.queryByText("narration.edit")).toBeNull())
})
it("preserves a character ID, resets voice after provider changes and saves fixed instructions", async () => {
  mount("reader")
  fireEvent.press(await screen.findByText("narration.edit"))
  fireEvent.press(await screen.findByText("Alice"))
  fireEvent.changeText(screen.getByLabelText("narration.name"), "Alice edited")
  fireEvent.changeText(screen.getByLabelText("narration.nicknames"), "A， Ally")
  fireEvent.changeText(
    screen.getByLabelText("narration.description"),
    "same person",
  )
  fireEvent.press(screen.getByText("narration.provider:tts-b"))
  fireEvent.press(screen.getByText("llm.save"))
  expect(llm.saveLlmProvider).not.toHaveBeenCalled()
  fireEvent.press(await screen.findByText("narration.voice:voice-a"))
  fireEvent.changeText(
    screen.getByLabelText("narration.instructions"),
    "soft male voice",
  )
  fireEvent.press(screen.getByText("llm.save"))
  await waitFor(() =>
    expect(narration.saveBookNarration).toHaveBeenCalledWith(
      book.library,
      expect.objectContaining({
        characters: [
          narrator,
          expect.objectContaining({
            id: "stable-alice",
            nicknames: ["A", "Ally"],
            instructions: "soft male voice",
            voice: {
              engine: "provider",
              profileId: "tts-b",
              voiceId: "voice-a",
            },
          }),
        ],
      }),
    ),
  )
  fireEvent.press(await screen.findByText("narration.add"))
  fireEvent.press(screen.getByText("narration.manualAdd"))
  fireEvent.changeText(screen.getByLabelText("narration.name"), "New")
  fireEvent.press(screen.getByText("narration.provider:system"))
  expect(screen.queryByLabelText("narration.instructions")).toBeNull()
  fireEvent.press(await screen.findByText("narration.voice:system-a"))
  fireEvent.press(screen.getByText("llm.save"))
  await screen.findByText("New")
  await waitFor(() =>
    expect(screen.getByLabelText("narration.select")).toBeEnabled(),
  )
  fireEvent.press(screen.getByLabelText("narration.select"))
  fireEvent.press(screen.getByText("Alice edited"))
  fireEvent.press(screen.getByLabelText("narration.deleteSelected"))
  act(() =>
    jest
      .mocked(showAlertWithStatusBarRestore)
      .mock.calls.at(-1)![2]!
      .find((button) => button.style === "destructive")!
      .onPress?.(),
  )
  await waitFor(() => expect(screen.queryByText("Alice edited")).toBeNull())
})
it("imports selected sourced candidates without overwriting manually edited identities", async () => {
  const source = {
    title: "Encyclopedia",
    url: "https://en.wikipedia.org/wiki/Novel",
  }
  jest.mocked(narration.searchBookCharacterSources).mockResolvedValue([source])
  jest.mocked(narration.draftBookCharacters).mockResolvedValue([
    {
      id: alice.id,
      name: "Alice",
      nicknames: [],
      instructions: "",
      description: "overwrite",
      source,
    },
    {
      id: "",
      name: "Bob",
      instructions: "",
      nicknames: [],
      description: "friend",
      source,
    },
    {
      id: "",
      name: "Skip",
      instructions: "",
      nicknames: [],
      description: "skip",
      source,
    },
  ])
  mount("reader")
  fireEvent.press(await screen.findByText("narration.edit"))
  fireEvent.press(screen.getByText("narration.add"))
  expect(screen.queryByText("narration.organize")).toBeNull()
  expect(screen.queryByText("narration.extractFromStory")).toBeNull()
  fireEvent.press(screen.getByText("narration.import"))
  fireEvent.press(await screen.findByText("Encyclopedia"))
  fireEvent.press(screen.getByText("narration.extract"))
  await screen.findByText("Bob")
  fireEvent.press(screen.getByLabelText("Skip"))
  fireEvent.press(screen.getByText("narration.importSelected"))
  await waitFor(() =>
    expect(narration.saveBookNarration).toHaveBeenCalledWith(
      book.library,
      expect.objectContaining({
        characters: [
          narrator,
          alice,
          expect.objectContaining({ name: "Bob", source }),
        ],
      }),
    ),
  )
  expect(narration.searchBookCharacterSources).toHaveBeenCalledWith(
    book.library,
    {
      bookId: 7,
      title: "Novel",
      authors: ["Writer"],
      language: "en",
    },
    expect.any(AbortSignal),
  )
})

it("identifies narrator and named role editing and returns to the character list", async () => {
  mount("reader")
  fireEvent.press(await screen.findByText("narration.edit"))
  fireEvent.press(await screen.findByText("narration.narrator"))
  expect(onSubviewChange).toHaveBeenLastCalledWith(
    expect.objectContaining({ title: "narration.narrator" }),
  )
  expect(screen.queryByLabelText("narration.enabled")).toBeNull()
  act(() => onSubviewChange.mock.calls.at(-1)![0].onBack())
  fireEvent.press(screen.getByText("Alice"))
  expect(onSubviewChange).toHaveBeenLastCalledWith(
    expect.objectContaining({ title: "Alice" }),
  )
  expect(screen.getByLabelText("narration.name")).toHaveProp("value", "Alice")
})

it("reviews a series merge and applies only after confirmation", async () => {
  const current = {
    ...settings,
    scopeId: "series",
    mergeSources: [
      {
        scopeId: "book:8",
        title: "Volume 2",
        characters: [{ ...alice, id: "other-alice" }],
      },
    ],
  }
  const plan = {
    scopeId: "series",
    sourceScopeId: "book:8",
    revision: 2,
    choices: [
      {
        characterId: "other-alice",
        targetCharacterId: "stable-alice",
        preferIncoming: false,
      },
    ],
  }
  jest.mocked(narration.getBookNarration).mockResolvedValue(current)
  jest.mocked(narration.previewBookNarrationMerge).mockResolvedValue(plan)
  jest
    .mocked(narration.mergeBookNarration)
    .mockResolvedValue({ ...settings, scopeId: "series", revision: 3 })
  mount("reader")
  fireEvent.press(await screen.findByText("narration.edit"))
  fireEvent.press(await screen.findByText("narration.manualMerge"))
  await screen.findByText("Volume 2")
  expect(narration.previewBookNarrationMerge).toHaveBeenCalledWith(
    book.library,
    7,
    false,
  )
  expect(narration.mergeBookNarration).not.toHaveBeenCalled()
  fireEvent.press(screen.getByText("narration.confirmMerge"))
  await waitFor(() =>
    expect(narration.mergeBookNarration).toHaveBeenCalledWith(
      book.library,
      7,
      plan,
    ),
  )
  await screen.findByText("narration.add")
})

const mockStopPreview = jest.fn()
jest.mock("@/src/domain/tts/use-tts-preview", () => ({
  useTtsPreview: () => ({
    canPreview: true,
    state: "idle",
    start: jest.fn(),
    stop: mockStopPreview,
  }),
}))
jest.mock("@expo/ui/community/bottom-sheet", () => ({
  BottomSheetScrollView: jest.requireActual("react-native").ScrollView,
  BottomSheetTextInput: jest.requireActual("react-native").TextInput,
}))
jest.mock("@/src/components/streaming-status-line", () => ({
  StreamingStatusLine: ({ label, text }: any) =>
    jest
      .requireActual("react")
      .createElement(
        jest.requireActual("react-native").Text,
        null,
        text || label,
      ),
}))
jest.mock("@/src/components/ui/native-select-menu", () => ({
  NativeSelectMenu: ({ children, actions, onSelect }: any) => {
    const React = jest.requireActual("react")
    const { View, Pressable, Text } = jest.requireActual("react-native")
    const [open, setOpen] = React.useState(false)
    return React.createElement(
      View,
      null,
      children(() => setOpen(true)),
      open
        ? actions.map((action: any) =>
            React.createElement(
              Pressable,
              {
                key: action.id,
                accessibilityRole: "button",
                accessibilityLabel: action.title,
                disabled: action.attributes?.disabled,
                onPress: () => {
                  setOpen(false)
                  onSelect(action.id)
                },
              },
              React.createElement(Text, null, action.title),
            ),
          )
        : null,
    )
  },
}))

it("selects all removable characters, excludes narrator, and cancels without deleting", async () => {
  mount("reader")
  fireEvent.press(await screen.findByText("narration.edit"))
  expect(screen.getByText("narration.add")).toBeTruthy()
  fireEvent.press(screen.getByLabelText("narration.select"))
  expect(screen.queryByText("narration.add")).toBeNull()
  expect(
    screen.getByRole("checkbox", { name: "narration.narrator" }),
  ).toBeDisabled()
  fireEvent.press(screen.getByLabelText("common.selectAll"))
  expect(screen.getByRole("checkbox", { name: "Alice" })).toBeChecked()
  expect(
    screen.getByRole("checkbox", { name: "narration.narrator" }),
  ).not.toBeChecked()
  fireEvent.press(screen.getByLabelText("common.deselectAll"))
  expect(screen.getByRole("checkbox", { name: "Alice" })).not.toBeChecked()
  expect(screen.getByLabelText("narration.deleteSelected")).toBeDisabled()
  fireEvent.press(screen.getByLabelText("common.cancel"))
  expect(screen.getByText("narration.add")).toBeTruthy()
  expect(narration.saveBookNarration).not.toHaveBeenCalled()
})

it("explicitly replaces a normalized duplicate while retaining its voice and reading instructions", async () => {
  const source = {
    title: "Encyclopedia",
    url: "https://en.wikipedia.org/wiki/Novel",
  }
  jest.mocked(narration.searchBookCharacterSources).mockResolvedValue([source])
  jest.mocked(narration.draftBookCharacters).mockResolvedValue([
    {
      ...alice,
      name: "Ａｌｉｃｅ",
      nicknames: ["Ally"],
      description: "New identity",
      voice: undefined,
      instructions: "",
      source,
    },
  ])
  mount("reader")
  fireEvent.press(await screen.findByText("narration.edit"))
  fireEvent.press(screen.getByText("narration.add"))
  expect(screen.queryByText("narration.organize")).toBeNull()
  expect(screen.queryByText("narration.extractFromStory")).toBeNull()
  fireEvent.press(screen.getByText("narration.import"))
  fireEvent.press(await screen.findByText("Encyclopedia"))
  fireEvent.press(screen.getByText("narration.extract"))
  const candidate = await screen.findByRole("checkbox", {
    name: "narration.replaceCharacter",
  })
  expect(candidate).not.toBeChecked()
  expect(screen.getByText(/narration.alreadyExists/)).toBeTruthy()
  expect(
    screen.getByRole("button", { name: "narration.importSelected" }),
  ).toBeDisabled()
  fireEvent.press(candidate)
  expect(screen.getByText(/narration.willReplace/)).toBeTruthy()
  fireEvent.press(screen.getByText("narration.importSelected"))
  await waitFor(() =>
    expect(narration.saveBookNarration).toHaveBeenCalledWith(
      book.library,
      expect.objectContaining({
        characters: [
          narrator,
          {
            ...alice,
            name: "Ａｌｉｃｅ",
            nicknames: ["Ally"],
            description: "New identity",
            source,
          },
        ],
      }),
    ),
  )
})

it("allows fetching LLM models with an empty name and infers name from endpoint", async () => {
  jest
    .mocked(llm.listLlmModels)
    .mockResolvedValue(["deepseek-chat", "deepseek-reasoner"])
  mount("form")
  fireEvent.changeText(
    screen.getByLabelText("llm.endpoint"),
    "https://api.deepseek.com/v1",
  )
  fireEvent.press(screen.getByText("providerEditor.fetchModels"))
  await waitFor(() => expect(llm.listLlmModels).toHaveBeenCalledTimes(1))
  expect(screen.getByLabelText("llm.name")).toHaveProp("value", "DeepSeek")
})

it("offers configure-LLM CTA when missing and renders children while narration settings are loading", async () => {
  const onConfigureLlm = jest.fn()
  jest
    .mocked(narration.getBookNarration)
    .mockReturnValueOnce(new Promise(() => {}))
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity } },
  })
  const view = render(
    <QueryClientProvider client={client}>
      <BookNarrationSettings
        book={book}
        config={tts}
        palette={{} as ReaderChromePalette}
        onConfigureLlm={onConfigureLlm}
      >
        <Text>ordinary-tts-child</Text>
      </BookNarrationSettings>
    </QueryClientProvider>,
  )
  expect(screen.getByText("ordinary-tts-child")).toBeTruthy()
  view.unmount()

  jest
    .mocked(narration.getBookNarration)
    .mockResolvedValue({ ...settings, enabled: false })
  jest
    .mocked(llm.getLlmConfig)
    .mockResolvedValueOnce({ ...config, defaultProfileId: undefined })
  render(
    <QueryClientProvider
      client={
        new QueryClient({
          defaultOptions: { queries: { retry: false, gcTime: Infinity } },
        })
      }
    >
      <BookNarrationSettings
        book={book}
        config={tts}
        palette={{} as ReaderChromePalette}
        onConfigureLlm={onConfigureLlm}
      />
    </QueryClientProvider>,
  )
  const toggle = await screen.findByLabelText("narration.enabled")
  fireEvent(toggle, "valueChange", true)
  const cta = await screen.findByText("narration.configureLlm")
  fireEvent.press(cta)
  expect(onConfigureLlm).toHaveBeenCalledTimes(1)
})

it("mounts a suggestions overlay host and dismisses back to the modal presenter on save", async () => {
  mockParentNavigation.canGoBack.mockReturnValue(true)
  mount("form")
  expect(screen.getByTestId("llm-suggestions-host")).toBeTruthy()
  fireEvent.changeText(screen.getByLabelText("llm.name"), "Local")
  fireEvent.changeText(
    screen.getByLabelText("providerEditor.modelId"),
    "qwen-test",
  )
  headerAction("llm.save")
  await waitFor(() => expect(llm.saveLlmProvider).toHaveBeenCalledTimes(1))
  expect(mockParentNavigation.goBack).toHaveBeenCalledTimes(1)
  expect(mockRouter.dismissTo).not.toHaveBeenCalled()
})
