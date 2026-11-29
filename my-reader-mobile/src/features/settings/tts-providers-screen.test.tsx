import { fireEvent, render, screen } from "@testing-library/react-native"
import * as tts from "@/src/services/core/tts"
import TtsProvidersScreen from "./tts-providers-screen"

const mockRouter = { push: jest.fn() }
const mockTranslate = (key: string) => key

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

jest.mock("@/tw", () => {
  const rn = jest.requireActual("react-native")
  return { Text: rn.Text, View: rn.View }
})

jest.mock("@/src/design/tokens", () => ({
  useThemePalette: () => ({
    border: "#ddd2c0",
    primary: "#b5651d",
    surface: "#f0e8db",
    text: "#3b2f2f",
  }),
}))

jest.mock("@/src/navigation/hooks/use-screen-header", () => ({
  useScreenHeader: (options: unknown) => ({ options, toolbar: null }),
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
    Button: ({ title, onPress }: any) =>
      React.createElement(
        Pressable,
        { onPress },
        React.createElement(Text, null, title),
      ),
    ListRow: ({ title, detail, icon, onPress }: any) =>
      React.createElement(
        Pressable,
        { onPress },
        icon?.render ? icon.render({ size: 22, color: "#b5651d" }) : null,
        React.createElement(Text, null, title),
        detail ? React.createElement(Text, null, detail) : null,
      ),
    Screen: View,
    SectionCard: View,
  }
})

describe("TtsProvidersScreen", () => {
  beforeEach(() => {
    jest.clearAllMocks()
  })

  it("renders configured TTS providers with monogram icons and opens edit/add flows", async () => {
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

    fireEvent.press(screen.getByText("MiniMax"))
    expect(mockRouter.push).toHaveBeenCalledWith({
      pathname: "/tts-providers/form",
      params: { providerId: "mm-1" },
    })

    fireEvent.press(screen.getByText("settings.tts.addProvider"))
    expect(mockRouter.push).toHaveBeenCalledWith("/tts-providers/profile")
  })
})
