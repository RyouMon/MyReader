import { fireEvent, render, screen } from "@testing-library/react-native"
import type { UseScreenHeaderOptions } from "@/src/navigation/hooks/use-screen-header"
import * as tts from "@/src/services/core/tts"
import TtsProvidersScreen from "./tts-providers-screen"

const mockRouter = { push: jest.fn() }
const mockTranslate = (key: string) => key
let mockHeader: UseScreenHeaderOptions

jest.mock("expo-router", () => ({
  Stack: { Screen: () => null },
  router: {
    push: (href: unknown) => mockRouter.push(href),
  },
  useFocusEffect: (effect: () => undefined | (() => void)) => {
    const React = jest.requireActual("react")
    React.useEffect(effect, [effect])
  },
}))

jest.mock("react-i18next", () => ({
  useTranslation: () => ({ t: mockTranslate }),
}))

jest.mock("@/src/design/tokens", () => ({
  useThemePalette: () => ({
    border: "#ddd2c0",
    primary: "#b5651d",
    surface: "#f0e8db",
    text: "#3b2f2f",
  }),
}))

jest.mock("@/src/navigation/hooks/use-screen-header", () => ({
  useScreenHeader: (options: UseScreenHeaderOptions) => {
    mockHeader = options
    return { options, toolbar: null }
  },
}))

jest.mock("@/src/constants/alert-with-status-bar", () => ({
  showErrorAlert: jest.fn(),
}))

jest.mock("@/src/i18n/error-message", () => ({
  errorMessage: (error: Error) => error.message,
}))

jest.mock("@/src/services/core/tts", () => ({
  getTtsConfig: jest.fn(),
}))

jest.mock("@/src/components", () => {
  const React = jest.requireActual("react")
  const { Pressable, Text, View } = jest.requireActual("react-native")
  return {
    EmptyState: ({ title, detail, action }: any) =>
      React.createElement(
        View,
        null,
        React.createElement(Text, null, title),
        React.createElement(Text, null, detail),
        action,
      ),
    ListRow: ({ title, detail, icon, onPress }: any) =>
      React.createElement(
        Pressable,
        { onPress },
        icon?.render ? icon.render({ size: 22, color: "#b5651d" }) : null,
        React.createElement(Text, null, title),
        detail ? React.createElement(Text, null, detail) : null,
      ),
    PrimaryButton: ({ title, onPress }: any) =>
      React.createElement(
        Pressable,
        { onPress },
        React.createElement(Text, null, title),
      ),
    Screen: View,
    SectionCard: View,
  }
})

describe("TtsProvidersScreen", () => {
  beforeEach(() => {
    jest.clearAllMocks()
  })

  it("renders configured TTS providers as a stack screen with a top-right toolbar add action", async () => {
    jest.mocked(tts.getTtsConfig).mockResolvedValueOnce({
      providers: [
        {
          id: "mm-1",
          name: "MiniMax",
          kind: "miniMax",
          endpoint: "https://api.minimaxi.com",
          hasCredential: true,
          modelScopedVoices: false,
          voices: ["v1"],
          models: [],
        },
        {
          id: "gm-1",
          name: "Google Gemini",
          kind: "gemini",
          endpoint: "https://generativelanguage.googleapis.com",
          hasCredential: true,
          modelScopedVoices: false,
          voices: ["Kore"],
          models: [],
        },
      ],
    } as never)

    render(<TtsProvidersScreen />)

    expect(await screen.findByText("MM")).toBeTruthy()
    expect(screen.getByText("GM")).toBeTruthy()
    expect(screen.queryByText("settings.tts.addProvider")).toBeNull()
    expect(mockHeader.close).toBeUndefined()
    expect(mockHeader.right?.map((action) => action.label)).toEqual([
      "settings.tts.addProvider",
    ])

    fireEvent.press(screen.getByText("MiniMax"))
    expect(mockRouter.push).toHaveBeenCalledWith({
      pathname: "/settings/tts-provider/[providerId]",
      params: { providerId: "mm-1" },
    })

    mockHeader.right?.[0]?.onPress()
    expect(mockRouter.push).toHaveBeenCalledWith("/settings/tts-provider-type")
  })

  it("shows an empty state with a primary add button and hides the toolbar add action when no providers exist", async () => {
    jest.mocked(tts.getTtsConfig).mockResolvedValueOnce({
      providers: [],
    } as never)

    render(<TtsProvidersScreen />)

    expect(await screen.findByText("settings.tts.noProviders")).toBeTruthy()
    expect(screen.getByText("settings.tts.noProvidersDetail")).toBeTruthy()
    expect(mockHeader.right).toEqual([])

    fireEvent.press(screen.getByText("settings.tts.addProvider"))
    expect(mockRouter.push).toHaveBeenCalledWith("/settings/tts-provider-type")
  })

  it("shows a close action when presented as a modal from the reader", async () => {
    jest.mocked(tts.getTtsConfig).mockResolvedValueOnce({
      providers: [],
    } as never)

    render(<TtsProvidersScreen modal />)

    expect(await screen.findByText("settings.tts.noProviders")).toBeTruthy()
    expect(mockHeader.close).toEqual({ target: "/settings/tts-providers" })
    expect(mockHeader.right).toEqual([])
  })
})
