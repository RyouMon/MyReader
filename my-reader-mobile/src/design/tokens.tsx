import { useEffect, useMemo, type ReactNode } from "react"
import { setBackgroundColorAsync } from "expo-system-ui"
import {
  useColorScheme,
  type ColorSchemeName,
  type ColorValue,
} from "react-native"

import {
  getSemanticDestructiveColor,
  getSemanticOnDestructiveColor,
} from "./semantic-colors"
import { useAppStore } from "../store/app-store"

export type ThemeMode = "system" | "light" | "dark"

export type ThemePalette = {
  background: string
  backgroundSecondary: string
  surface: string
  text: string
  textMuted: string
  textOnPrimary: string
  textOnDark: string
  primary: string
  secondary: string
  primaryForeground: string
  border: string
  borderStrong: string
  success: string
  successSoft: string
  warning: string
  warningSoft: string
  error: string
  danger: string
  dangerSoft: string
  brandOnedrive: string
  dataSourceLocal: string
  dataSourceWebdav: string
  destructive: ColorValue
  onDestructive: ColorValue
  overlay: string
  overlayStrong: string
}

type ThemeContextValue = {
  colorScheme: ColorSchemeName
  mode: ThemeMode
  palette: ThemePalette
  setMode: (mode: ThemeMode) => void
}

const APP_BORDER = {
  light: {
    default: "#ddd2c0",
    strong: "#d9cebb",
  },
  dark: {
    default: "rgba(245, 239, 230, 0.12)",
    strong: "rgba(245, 239, 230, 0.22)",
  },
} as const

const lightPaletteBase = {
  background: "#f5efe6",
  backgroundSecondary: "#f5efe6",
  surface: "#f0e8db",
  text: "#3b2f2f",
  textMuted: "#706255",
  textOnPrimary: "#faf5ef",
  textOnDark: "#faf5ef",
  primary: "#9e5218",
  secondary: "#866047",
  primaryForeground: "#faf5ef",
  border: APP_BORDER.light.default,
  borderStrong: APP_BORDER.light.strong,
  success: "#307452",
  successSoft: "rgba(48, 116, 82, 0.16)",
  warning: "#8b6008",
  warningSoft: "rgba(139, 96, 8, 0.16)",
  error: "#ad4637",
  danger: "#ad4637",
  dangerSoft: "rgba(173, 70, 55, 0.14)",
  brandOnedrive: "#0078d4",
  dataSourceLocal: "#5a697e",
  dataSourceWebdav: "#0f766e",
  overlay: "rgba(28,23,20,0.22)",
  overlayStrong: "rgba(28,23,20,0.50)",
} as const

const lightPalette: ThemePalette = {
  ...lightPaletteBase,
  destructive: getSemanticDestructiveColor(),
  onDestructive: getSemanticOnDestructiveColor(),
}

const darkPaletteBase = {
  background: "#1f1b17",
  backgroundSecondary: "#1f1b17",
  surface: "#2a2520",
  text: "#f5efe6",
  textMuted: "#b8afa6",
  textOnPrimary: "#3b2f2f",
  textOnDark: "#3b2f2f",
  primary: "#db863f",
  secondary: "#c09161",
  primaryForeground: "#3b2f2f",
  border: APP_BORDER.dark.default,
  borderStrong: APP_BORDER.dark.strong,
  success: "#5AAD7E",
  successSoft: "rgba(90, 173, 126, 0.18)",
  warning: "#D4A844",
  warningSoft: "rgba(212, 168, 68, 0.18)",
  error: "#e77b69",
  danger: "#e77b69",
  dangerSoft: "rgba(231, 123, 105, 0.18)",
  brandOnedrive: "#0078d4",
  dataSourceLocal: "#a8b3c1",
  dataSourceWebdav: "#5cc8be",
  overlay: "rgba(0,0,0,0.38)",
  overlayStrong: "rgba(0,0,0,0.65)",
} as const

const darkPalette: ThemePalette = {
  ...darkPaletteBase,
  destructive: getSemanticDestructiveColor(),
  onDestructive: getSemanticOnDestructiveColor(),
}

/**
 * Returns the platform palette for the active color scheme.
 */
export function getThemePalette(colorScheme: ColorSchemeName) {
  return colorScheme === "dark" ? darkPalette : lightPalette
}

/**
 * Resolves the persisted theme mode against the current system scheme.
 */
function resolveThemeMode(mode: ThemeMode, systemColorScheme: ColorSchemeName) {
  if (mode === "system") {
    return systemColorScheme ?? "light"
  }

  return mode
}

/**
 * Initializes app theme side effects for React Native surfaces.
 */
export function ThemeProvider({ children }: { children: ReactNode }) {
  const systemColorScheme = useColorScheme()
  const mode = useAppStore((s) => s.settings.themeMode)

  const colorScheme = resolveThemeMode(mode, systemColorScheme)
  const palette = useMemo(() => getThemePalette(colorScheme), [colorScheme])

  useEffect(() => {
    void setBackgroundColorAsync(palette.background)
  }, [palette.background])

  return children
}

/**
 * Returns the current theme mode, resolved color scheme, and palette.
 */
export function useTheme() {
  const systemColorScheme = useColorScheme()
  const mode = useAppStore((s) => s.settings.themeMode)
  const setThemeMode = useAppStore((s) => s.setThemeMode)
  const colorScheme = resolveThemeMode(mode, systemColorScheme)
  const palette = useMemo(() => getThemePalette(colorScheme), [colorScheme])

  return useMemo<ThemeContextValue>(
    () => ({
      colorScheme,
      mode,
      palette,
      setMode: setThemeMode,
    }),
    [colorScheme, mode, palette, setThemeMode],
  )
}

/**
 * Returns only the active semantic color palette.
 */
export function useThemePalette() {
  return useTheme().palette
}
