import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react-native"
import * as mockReact from "react"
import {
  Pressable as mockPressable,
  Text as mockText,
  View as mockView,
} from "react-native"

import { showAlertWithStatusBarRestore } from "@/src/constants/alert-with-status-bar"
import {
  getTtsConfig,
  setTtsArchetypeVoice,
  setTtsDefaultEngine,
  synthesizeTts,
} from "@/src/services/core/tts"
import { tts as readiumTts } from "@my-reader/readium"
import TtsSettingsScreen from "./tts-settings-screen"

let mockPlaybackRate = 1
let mockFocus: (() => undefined | (() => void)) | undefined
const mockAudioListeners = new Set<(status: Record<string, unknown>) => void>()
const mockAudioPlayer = {
  addListener: jest.fn(
    (event: string, listener: (status: Record<string, unknown>) => void) => {
      if (event === "playbackStatusUpdate") mockAudioListeners.add(listener)
      return { remove: () => mockAudioListeners.delete(listener) }
    },
  ),
  pause: jest.fn(),
  play: jest.fn(() => mockPlaybackRate),
  replace: jest.fn(() => {
    for (const listener of mockAudioListeners) {
      listener({ didJustFinish: false, error: null, isLoaded: true })
    }
  }),
  // Reject assignment like the native getter-only property, even outside strict mode.
  get playbackRate() {
    return mockPlaybackRate
  },
  set playbackRate(_rate: number) {
    throw new TypeError(
      "Cannot assign to property 'playbackRate' which has only a getter",
    )
  },
  setPlaybackRate: jest.fn((rate: number) => {
    mockPlaybackRate = rate
  }),
}
const mockUseAudioPlayer = jest.fn((_source: string | null) => mockAudioPlayer)
const mockSpeechStop = jest.fn().mockResolvedValue(undefined)
const mockT = (key: string) => key
jest.mock("@expo/vector-icons/MaterialIcons", () => jest.fn(() => null))
const mockProviderConfig = {
  schemaVersion: 2,
  providers: [],
  defaultEngine: { kind: "provider" as const, profileId: "openai" },
  profiles: [
    {
      id: "openai",
      name: "OpenAI",
      kind: "openAiCompatible" as const,
      endpoint: "https://api.openai.com/v1",
      model: "gpt-4o-mini-tts",
      responseFormat: "mp3" as const,
      voices: ["other-voice", "reader-voice"],
      revision: 1,
      hasCredential: true,
    },
  ],
  voices: [
    {
      language: "und",
      engine: "provider",
      profileId: "openai",
      voiceId: "reader-voice",
    },
  ],
  playback: {
    speed: 1.25,
    pitch: 1,
    skipPageBreaks: true,
    skipFootnotes: false,
    announceContext: false,
  },
}

jest.mock("expo-audio", () => ({
  setAudioModeAsync: jest.fn().mockResolvedValue(undefined),
  useAudioPlayer: (source: string | null) => mockUseAudioPlayer(source),
}))

jest.mock("expo-speech", () => ({
  speak: jest.fn(),
  stop: () => mockSpeechStop(),
}))

jest.mock("expo-router", () => ({
  router: { push: jest.fn() },
  useFocusEffect: (callback: () => undefined | (() => void)) => {
    mockFocus = callback
    mockReact.useEffect(callback, [callback])
  },
}))

jest.mock("@my-reader/readium", () => ({
  tts: { getSystemVoices: jest.fn().mockResolvedValue([]) },
}))

jest.mock("@react-native-community/slider", () =>
  jest.fn(() => mockReact.createElement(mockView)),
)

jest.mock("react-i18next", () => ({
  ...jest.requireActual("react-i18next"),
  useTranslation: () => ({
    t: mockT,
    i18n: { resolvedLanguage: "en", language: "en" },
  }),
}))

jest.mock("@/src/components", () => ({
  ...jest.requireActual("@/test/fixtures/form-controls"),
  ...jest.requireActual("@/src/components/ui/form-slider"),
  Button: jest.fn(
    ({
      accessibilityLabel,
      children,
      onPress,
      title,
    }: {
      accessibilityLabel?: string
      children?: mockReact.ReactNode
      onPress?: () => void
      title?: string
    }) =>
      mockReact.createElement(
        mockPressable,
        {
          accessibilityLabel: accessibilityLabel ?? title,
          accessibilityRole: "button",
          onPress,
        },
        children ?? mockReact.createElement(mockText, null, title),
      ),
  ),
  ListMenuRow: jest.fn(
    ({
      title,
      value,
      actions,
      onPressAction,
    }: {
      title: string
      value?: string
      actions?: { id: string; title: string }[]
      onPressAction?: (event: { nativeEvent: { event: string } }) => void
    }) =>
      mockReact.createElement(
        mockView,
        null,
        mockReact.createElement(mockText, null, title),
        value ? mockReact.createElement(mockText, null, value) : null,
        actions?.map((action) =>
          mockReact.createElement(
            mockPressable,
            {
              accessibilityLabel: action.id,
              accessibilityRole: "button",
              key: action.id,
              onPress: () =>
                onPressAction?.({ nativeEvent: { event: action.id } }),
            },
            mockReact.createElement(mockText, null, action.title),
          ),
        ),
      ),
  ),
  ListRow: jest.fn(({ title, value }: { title: string; value?: string }) =>
    mockReact.createElement(
      mockView,
      null,
      mockReact.createElement(mockText, null, title),
      value ? mockReact.createElement(mockText, null, value) : null,
    ),
  ),
  Screen: jest.fn(({ children }: { children: mockReact.ReactNode }) =>
    mockReact.createElement(mockView, null, children),
  ),
  SectionCard: jest.fn(({ children }: { children: mockReact.ReactNode }) =>
    mockReact.createElement(mockView, null, children),
  ),
  SectionLabel: jest.fn(({ children }: { children: mockReact.ReactNode }) =>
    mockReact.createElement(mockText, null, children),
  ),
}))

jest.mock("@/src/constants/alert-with-status-bar", () => ({
  showAlertWithStatusBarRestore: jest.fn(),
}))

jest.mock("@/src/design/tokens", () => ({
  useTheme: () => ({
    colorScheme: "light",
    palette: {
      primary: "#c4622d",
      surface: "#fff",
      text: "#111",
      textMuted: "#666",
    },
  }),
  useThemePalette: () => ({
    backgroundSecondary: "#eee",
    border: "#ddd",
    borderStrong: "#ccc",
    primary: "#c4622d",
    surface: "#fff",
    text: "#111",
    textMuted: "#666",
  }),
}))

jest.mock("@/src/services/core/tts", () => ({
  getTtsConfig: jest.fn().mockResolvedValue(mockProviderConfig),
  listTtsVoices: jest.fn().mockResolvedValue([]),
  setTtsArchetypeVoice: jest.fn(),
  setTtsDefaultEngine: jest.fn(),
  setTtsPlayback: jest.fn(),
  setTtsVoice: jest.fn(),
  synthesizeTts: jest.fn(),
}))

jest.mock("@/src/services/fs/path", () => ({
  toFileUri: (path: string) => `file://${path}`,
}))

jest.mock("@/tw", () => ({
  TouchableHighlight: jest.requireActual("react-native").TouchableHighlight,
  Text: mockText,
  View: mockView,
}))

describe("TtsSettingsScreen preview", () => {
  beforeEach(() => {
    jest.clearAllMocks()
    mockPlaybackRate = 1
    jest.mocked(getTtsConfig).mockResolvedValue(mockProviderConfig)
    jest.mocked(synthesizeTts).mockResolvedValue({
      path: "/tmp/preview.mp3",
      mimeType: "audio/mpeg",
      timings: [],
    })
  })

  it.each([
    undefined,
    1.5,
  ])("previews with the selected provider, voice and artifact playback rate %s", async (playbackRate) => {
    jest.mocked(synthesizeTts).mockResolvedValue({
      path: "/tmp/preview.mp3",
      mimeType: "audio/mpeg",
      timings: [],
      playbackRate,
    })
    render(<TtsSettingsScreen />)
    await act(async () => {
      await Promise.resolve()
    })
    expect(
      screen.getByRole("button", { name: "settings.tts.voice" }).props
        .accessibilityValue,
    ).toEqual({ text: "reader-voice · Multilingual" })

    const action = await screen.findByRole("button", {
      name: "settings.tts.previewAction",
    })
    fireEvent.press(action)

    await waitFor(() =>
      expect(synthesizeTts).toHaveBeenCalledWith(
        expect.objectContaining({
          profileId: "openai",
          voiceId: "reader-voice",
          speed: 1.25,
          text: "settings.tts.previewText",
          language: "en",
        }),
        expect.objectContaining({ signal: expect.any(AbortSignal) }),
      ),
    )
    await waitFor(() =>
      expect(mockAudioPlayer.replace).toHaveBeenLastCalledWith(
        "file:///tmp/preview.mp3",
      ),
    )
    await waitFor(() => {
      expect(showAlertWithStatusBarRestore).not.toHaveBeenCalled()
      expect(mockAudioPlayer.play).toHaveBeenCalledTimes(1)
    })
    expect(mockAudioPlayer.play).toHaveReturnedWith(playbackRate ?? 1)
    expect(screen.queryByText("settings.tts.volume")).toBeNull()
    expect(screen.queryByText("settings.tts.followText")).toBeNull()
  })

  it("cancels an in-flight provider preview from the unified control", async () => {
    jest.mocked(synthesizeTts).mockImplementation(() => new Promise(() => {}))
    render(<TtsSettingsScreen />)
    await act(async () => {
      await Promise.resolve()
    })

    fireEvent.press(
      await screen.findByRole("button", {
        name: "settings.tts.previewAction",
      }),
    )
    const generating = await screen.findByRole("button", {
      name: "settings.tts.previewGenerating",
    })
    const signal = jest.mocked(synthesizeTts).mock.calls[0]?.[1]?.signal

    fireEvent.press(generating)

    expect(signal?.aborted).toBe(true)
    expect(mockAudioPlayer.pause).not.toHaveBeenCalled()
    expect(mockAudioPlayer.replace).not.toHaveBeenCalled()
  })

  it("switches to a provider without a confirmation or refresh action", async () => {
    jest.mocked(getTtsConfig).mockResolvedValue({
      ...mockProviderConfig,
      defaultEngine: { kind: "system" },
    })
    jest.mocked(setTtsDefaultEngine).mockResolvedValue(mockProviderConfig)

    render(<TtsSettingsScreen />)

    fireEvent.press(
      await screen.findByRole("button", {
        name: "engine:provider:openai",
      }),
    )

    await waitFor(() =>
      expect(setTtsDefaultEngine).toHaveBeenCalledWith({
        kind: "provider",
        profileId: "openai",
      }),
    )
    expect(showAlertWithStatusBarRestore).not.toHaveBeenCalled()
    expect(screen.queryByText("settings.tts.refreshVoices")).toBeNull()
  })

  it("keeps preview on defaults without supplier management controls", async () => {
    render(<TtsSettingsScreen />)
    await screen.findByRole("button", { name: "settings.tts.previewAction" })
    expect(
      screen.queryByRole("button", { name: "settings.tts.addProvider" }),
    ).toBeNull()
  })

  it("keeps the settings content visible while refreshing after a child sheet closes", async () => {
    render(<TtsSettingsScreen />)
    await screen.findByRole("button", { name: "settings.tts.previewAction" })
    let finishRefresh!: (config: typeof mockProviderConfig) => void
    jest.mocked(getTtsConfig).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finishRefresh = resolve
        }),
    )

    act(() => {
      mockFocus?.()
    })

    expect(
      screen.getByRole("button", { name: "settings.tts.previewAction" }),
    ).toBeTruthy()
    expect(screen.getByText("settings.tts.defaultSpeed")).toBeTruthy()
    await act(async () => {
      finishRefresh({
        ...mockProviderConfig,
        profiles: mockProviderConfig.profiles.map((profile) => ({
          ...profile,
          name: "Updated provider",
        })),
      })
    })
    expect(
      screen.getAllByText("Updated provider/gpt-4o-mini-tts").length,
    ).toBeGreaterThan(0)
  })

  it("configures, previews, switches to system, and resets a global voice archetype slot", async () => {
    jest
      .mocked(readiumTts.getSystemVoices)
      .mockResolvedValue([
        { id: "com.apple.voice.tingting", name: "Tingting", language: "zh-CN" },
      ])
    let currentConfig: Record<string, unknown> = {
      ...mockProviderConfig,
      archetypeVoices: [],
    }
    jest
      .mocked(getTtsConfig)
      .mockImplementation(async () => currentConfig as never)
    jest
      .mocked(setTtsArchetypeVoice)
      .mockImplementation(async (_slot, voice) => {
        currentConfig = {
          ...currentConfig,
          archetypeVoices: voice ? [voice] : [],
        }
        return currentConfig as never
      })

    render(<TtsSettingsScreen />)
    const row = await screen.findByTestId("tts-archetype-row-youthMale")
    expect(row.props.accessibilityValue).toEqual({
      text: "narration.defaultModel",
    })

    fireEvent.press(row)
    await screen.findByText(
      "narration.archetypeAgeGroups.youth · narration.archetypes.youthMale",
    )

    // Bind slot to OpenAI provider -> auto-picks first voice ("other-voice")
    fireEvent.press(screen.getByRole("radio", { name: "OpenAI" }))
    await waitFor(() =>
      expect(setTtsArchetypeVoice).toHaveBeenCalledWith("youthMale", {
        archetype: "youthMale",
        engine: "provider",
        profileId: "openai",
        voiceId: "other-voice",
      }),
    )

    // Audition and select second voice ("reader-voice") inside the picker
    const previewButtons = await screen.findAllByLabelText(
      /settings\.tts\.previewAction · reader-voice/,
    )
    fireEvent.press(previewButtons[previewButtons.length - 1]!)
    await waitFor(() =>
      expect(synthesizeTts).toHaveBeenCalledWith(
        expect.objectContaining({
          profileId: "openai",
          voiceId: "reader-voice",
        }),
        expect.any(Object),
      ),
    )

    const readerRadios = screen.getAllByRole("radio", {
      name: /reader-voice · Multilingual/,
    })
    fireEvent.press(readerRadios[readerRadios.length - 1]!)
    await waitFor(() =>
      expect(setTtsArchetypeVoice).toHaveBeenCalledWith("youthMale", {
        archetype: "youthMale",
        engine: "provider",
        profileId: "openai",
        voiceId: "reader-voice",
      }),
    )

    // Switch slot to system voice -> loads system voices and persists first voice
    fireEvent.press(screen.getByRole("radio", { name: "narration.system" }))
    await waitFor(() =>
      expect(setTtsArchetypeVoice).toHaveBeenCalledWith("youthMale", {
        archetype: "youthMale",
        engine: "system",
        voiceId: "com.apple.voice.tingting",
      }),
    )

    // Reset back to default inheritance and close modal
    fireEvent.press(
      screen.getByRole("radio", { name: "narration.defaultModel" }),
    )
    await waitFor(() =>
      expect(setTtsArchetypeVoice).toHaveBeenCalledWith("youthMale", undefined),
    )
    const closeButtons = screen.getAllByRole("button", { name: "common.close" })
    fireEvent.press(closeButtons[closeButtons.length - 1]!)
    expect(
      screen.queryByText(
        "narration.archetypeAgeGroups.youth · narration.archetypes.youthMale",
      ),
    ).toBeNull()
  })
})
