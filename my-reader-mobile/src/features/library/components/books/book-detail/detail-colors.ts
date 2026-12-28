import type { ThemePalette } from "@/src/design/tokens"
import type { DetailColors } from "./types"

export function getDetailColors(
  palette: ThemePalette,
  colorScheme: string | null | undefined,
): DetailColors {
  const isDark = colorScheme === "dark"

  return {
    accent: palette.primary,
    accentPressed: palette.secondary,
    accentText: palette.primaryForeground,
    background: palette.background,
    border: palette.border,
    borderSubtle: isDark
      ? "rgba(245, 239, 230, 0.06)"
      : "rgba(59, 47, 47, 0.06)",
    muted: palette.textMuted,
    palette,
    progressTrack: palette.border,
    success: palette.success,
    tertiary: palette.textMuted,
    text: palette.text,
  }
}
