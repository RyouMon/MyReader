import { router, Stack } from "expo-router"
import {
  act,
  fireEvent,
  renderRouter,
  screen,
} from "expo-router/testing-library"
import { Pressable, Text } from "react-native"

import * as LlmProviderModalLayout from "@/src/app/settings/llm-provider/_layout"
import * as EditTtsProviderLayout from "@/src/app/settings/tts-provider/_layout"
import * as AddTtsProviderLayout from "@/src/app/settings/tts-provider-type/_layout"
import AddTtsProviderRoute from "@/src/app/settings/tts-provider-type/[kind]"
import * as TtsProvidersModalLayout from "@/src/app/tts-providers/_layout"
import { useDismissModal } from "@/src/navigation/hooks/use-dismiss-modal"

jest.mock("@/src/navigation/hooks/use-stack-screen-options", () => ({
  useStackScreenOptions: () => ({ headerShown: false }),
}))

jest.mock("@/src/features/settings/tts-provider-profile-screen", () => {
  const React = require("react")
  const { Pressable: MockPressable, Text: MockText } = require("react-native")
  const { useLocalSearchParams } = require("expo-router")
  const {
    useDismissModal: useMockDismiss,
  } = require("@/src/navigation/hooks/use-dismiss-modal")
  function MockTtsProviderProfileScreen() {
    const { kind, providerId } = useLocalSearchParams()
    const dismissModal = useMockDismiss("/settings/tts-providers")
    return React.createElement(
      MockPressable,
      { onPress: dismissModal },
      React.createElement(
        MockText,
        null,
        providerId
          ? `TTS edit ${providerId}`
          : kind
            ? `TTS add ${kind}`
            : "TTS types",
      ),
    )
  }
  return {
    __esModule: true,
    default: MockTtsProviderProfileScreen,
  }
})

function LlmProviderFormStub() {
  const dismissModal = useDismissModal("/settings/llm-providers")
  return (
    <Pressable onPress={dismissModal}>
      <Text>LLM form</Text>
    </Pressable>
  )
}

function renderNavigation(initialUrl: string) {
  return renderRouter(
    {
      _layout: () => <Stack screenOptions={{ headerShown: false }} />,
      "settings/index": () => <Text>Settings</Text>,
      "settings/tts-providers": () => <Text>TTS providers</Text>,
      "settings/llm-providers": () => <Text>LLM providers</Text>,
      "settings/tts-provider-type/_layout": AddTtsProviderLayout,
      "settings/tts-provider-type/index": () => <Text>TTS types</Text>,
      "settings/tts-provider-type/[kind]": AddTtsProviderRoute,
      "settings/tts-provider/_layout": EditTtsProviderLayout,
      "settings/tts-provider/[providerId]": () => {
        const Screen =
          require("@/src/features/settings/tts-provider-profile-screen").default
        return <Screen />
      },
      "settings/llm-provider/_layout": LlmProviderModalLayout,
      "settings/llm-provider/index": LlmProviderFormStub,
      "reader/[id]": () => <Text>Reader</Text>,
      "tts-providers/_layout": TtsProvidersModalLayout,
      "tts-providers/index": () => <Text>Reader TTS providers</Text>,
    },
    { initialUrl },
  )
}

describe("TTS provider navigation", () => {
  it("pushes the list on the settings stack, then opens add and edit flows as modals", () => {
    const navigation = renderNavigation("/settings")
    act(() => router.push("/settings/tts-providers"))
    expect(navigation.getPathname()).toBe("/settings/tts-providers")
    expect(screen.getByText("TTS providers")).toBeTruthy()

    act(() => router.push("/settings/tts-provider-type"))
    expect(screen.getByText("TTS types")).toBeTruthy()
    act(() =>
      router.push({
        pathname: "/settings/tts-provider-type/[kind]",
        params: { kind: "miniMax" },
      }),
    )
    expect(screen.getByText("TTS add miniMax")).toBeTruthy()
    act(() => router.back())
    expect(screen.getByText("TTS types")).toBeTruthy()
    act(() => router.back())
    expect(navigation.getPathname()).toBe("/settings/tts-providers")

    act(() =>
      router.push({
        pathname: "/settings/tts-provider/[providerId]",
        params: { providerId: "p-1" },
      }),
    )
    expect(screen.getByText("TTS edit p-1")).toBeTruthy()
    fireEvent.press(screen.getByText("TTS edit p-1"))
    expect(navigation.getPathname()).toBe("/settings/tts-providers")

    act(() => router.back())
    expect(navigation.getPathname()).toBe("/settings")
    expect(screen.getByText("Settings")).toBeTruthy()
  })

  it("keeps the picker as the back destination for a direct add link and recovers unknown kinds", async () => {
    renderNavigation("/settings/tts-provider-type/qwen")
    expect(screen.getByText("TTS add qwen")).toBeTruthy()
    act(() => router.back())
    expect(screen.getByText("TTS types")).toBeTruthy()

    const invalid = renderNavigation("/settings/tts-provider-type/unknown")
    expect(await screen.findByText("TTS types")).toBeTruthy()
    expect(invalid.getPathname()).toBe("/settings/tts-provider-type")
  })

  it("returns to the reader TTS modal when saving a provider opened from the reader", () => {
    const navigation = renderNavigation("/reader/42")
    act(() => router.push("/tts-providers"))
    expect(screen.getByText("Reader TTS providers")).toBeTruthy()
    act(() => router.push("/settings/tts-provider-type"))
    act(() =>
      router.push({
        pathname: "/settings/tts-provider-type/[kind]",
        params: { kind: "qwen" },
      }),
    )
    expect(screen.getByText("TTS add qwen")).toBeTruthy()
    fireEvent.press(screen.getByText("TTS add qwen"))
    expect(navigation.getPathname()).toBe("/tts-providers")
    expect(screen.getByText("Reader TTS providers")).toBeTruthy()
    act(() => router.back())
    expect(navigation.getPathname()).toBe("/reader/42")
    expect(screen.getByText("Reader")).toBeTruthy()
  })
})

describe("LLM provider navigation", () => {
  it("pushes the list on the settings stack and opens add and edit forms as modals", () => {
    const navigation = renderNavigation("/settings")
    act(() => router.push("/settings/llm-providers"))
    expect(navigation.getPathname()).toBe("/settings/llm-providers")
    expect(screen.getByText("LLM providers")).toBeTruthy()

    act(() => router.push("/settings/llm-provider"))
    expect(screen.getByText("LLM form")).toBeTruthy()
    fireEvent.press(screen.getByText("LLM form"))
    expect(navigation.getPathname()).toBe("/settings/llm-providers")

    act(() =>
      router.push({
        pathname: "/settings/llm-provider",
        params: { providerId: "llm-1" },
      }),
    )
    expect(screen.getByText("LLM form")).toBeTruthy()
    act(() => router.back())
    expect(navigation.getPathname()).toBe("/settings/llm-providers")

    act(() => router.back())
    expect(navigation.getPathname()).toBe("/settings")
    expect(screen.getByText("Settings")).toBeTruthy()
  })
})
