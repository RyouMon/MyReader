import chroma from "chroma-js"

const MIN_CHROMA = 12

export function mixReaderChromeColor(
  ink: string,
  background: string,
  inkPercent: number,
): string {
  return chroma.mix(background, ink, inkPercent / 100, "rgb").hex()
}

export function readerChromeUnderlay(
  surface: string,
  background: string,
): string {
  return mixReaderChromeColor(surface, background, 12)
}

function actionTextColor(
  surface: string,
  ink: string,
  inkTone: number,
  toneHex: (tone: number) => string,
): string {
  if (chroma.contrast(surface, ink) >= 4.5) return ink
  for (let tone = inkTone; tone >= 0; tone -= 1) {
    if (chroma.contrast(surface, toneHex(tone)) >= 4.5) return toneHex(tone)
  }
  return ink
}

const WARM_TERRACOTTA_HUE = 56

function accessibleAccent(
  sheetSurface: string,
  isLight: boolean,
  hue: number,
  targetChroma: number,
): string {
  const startTone = isLight ? 40 : 80
  const step = isLight ? -1 : 1
  for (let tone = startTone; isLight ? tone >= 12 : tone <= 96; tone += step) {
    const candidate = chroma.lch(tone, targetChroma, hue).hex()
    if (chroma.contrast(sheetSurface, candidate) >= 4.5) {
      return candidate
    }
  }
  return chroma.lch(isLight ? 24 : 90, targetChroma, hue).hex()
}

function resolveChromeHue(
  isAchromatic: boolean,
  backgroundChroma: number,
  backgroundHue: number,
  inkHue: number,
): number {
  if (isAchromatic) return WARM_TERRACOTTA_HUE
  if (Number.isFinite(backgroundHue) && backgroundChroma >= 4) {
    return backgroundHue
  }
  return Number.isFinite(inkHue) ? inkHue : WARM_TERRACOTTA_HUE
}

function resolveSurfaceChroma(
  isAchromatic: boolean,
  isHighContrastYellowBlack: boolean,
  maxInputChroma: number,
  backgroundChroma: number,
  inkChroma: number,
): number {
  if (isAchromatic) return 0
  if (isHighContrastYellowBlack) return Math.min(maxInputChroma, 14)
  return Math.max(backgroundChroma, Math.min(inkChroma, MIN_CHROMA), 6)
}

function resolveActionTone(
  background: string,
  backgroundTone: number,
  toneHex: (tone: number) => string,
): number {
  for (let tone = backgroundTone + 1; tone <= 100; tone += 1) {
    if (chroma.contrast(background, toneHex(tone)) >= 3) {
      return Math.min(100, tone + 8)
    }
  }
  return Math.min(100, backgroundTone + 8)
}

function resolveProgressTone(
  background: string,
  actionTone: number,
  isLight: boolean,
  toneHex: (tone: number) => string,
): number {
  const step = isLight ? -1 : 1
  const actionHex = toneHex(actionTone)
  for (
    let tone = actionTone + step;
    isLight ? tone >= 0 : tone <= 100;
    tone += step
  ) {
    const color = toneHex(tone)
    if (
      chroma.contrast(actionHex, color) >= 3 &&
      chroma.contrast(background, color) >= 3
    ) {
      return tone
    }
  }
  return Math.min(100, Math.max(0, actionTone + step * 12))
}

/** Derives accessible reader chrome colors from the reading foreground/background. */
export function readerChromePalette(ink: string, background: string) {
  const [backgroundTone, backgroundChroma, backgroundHue] =
    chroma(background).lch()
  const [inkTone, inkChroma, inkHue] = chroma(ink).lch()
  const isLight = backgroundTone > 50
  const maxInputChroma = Math.max(backgroundChroma, inkChroma)
  const isAchromatic = maxInputChroma < 4
  const isHighContrastBlackWhite =
    isAchromatic && backgroundTone < 2 && inkTone > 98
  const isHighContrastYellowBlack =
    backgroundTone < 2 && !isAchromatic && inkChroma > 70

  const hue = resolveChromeHue(
    isAchromatic,
    backgroundChroma,
    backgroundHue,
    inkHue,
  )
  const surfaceChroma = resolveSurfaceChroma(
    isAchromatic,
    isHighContrastYellowBlack,
    maxInputChroma,
    backgroundChroma,
    inkChroma,
  )
  const toneHex = (tone: number) => chroma.lch(tone, surfaceChroma, hue).hex()
  const sheetSurface = mixReaderChromeColor(ink, background, 4)

  const accentHue =
    !isAchromatic && hue >= 60 && hue <= 105 ? WARM_TERRACOTTA_HUE : hue
  const accent = isHighContrastBlackWhite
    ? "#ffffff"
    : isHighContrastYellowBlack
      ? ink
      : accessibleAccent(
          sheetSurface,
          isLight,
          accentHue,
          isAchromatic ? 38 : Math.max(surfaceChroma, 36),
        )

  const actionTone = resolveActionTone(background, backgroundTone, toneHex)
  const progressTone = resolveProgressTone(
    background,
    actionTone,
    isLight,
    toneHex,
  )
  const actionSurface = toneHex(actionTone)
  const actionText = actionTextColor(actionSurface, ink, inkTone, toneHex)

  return {
    bg: background,
    sheetSurface,
    handle: mixReaderChromeColor(ink, background, 20),
    tocRowIdle: mixReaderChromeColor(ink, background, 4),
    tocRowActive: chroma.mix(background, accent, 0.12, "rgb").hex(),
    segmentIdle: mixReaderChromeColor(ink, background, 8),
    segmentActive: chroma.mix(background, accent, 0.12, "rgb").hex(),
    actionSurface,
    sliderTrack: mixReaderChromeColor(ink, background, 12),
    stepperBtn: mixReaderChromeColor(ink, background, 10),
    border: mixReaderChromeColor(ink, background, 10),
    text: ink,
    actionText,
    textMuted: mixReaderChromeColor(ink, background, 55),
    textFaint: mixReaderChromeColor(ink, background, 40),
    accent,
    accentText: accent,
    progressFill: toneHex(progressTone),
    progressText: actionSurface,
  } as const
}

export type ReaderChromePalette = ReturnType<typeof readerChromePalette>
