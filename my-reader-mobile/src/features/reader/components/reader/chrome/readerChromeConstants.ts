import type { MobileTranslationKey } from "@my-reader/i18n/mobile"
import { READER_THEME_PRESETS } from "@my-reader/tools/reader-themes"
import type { ReaderTheme } from "@/src/store/app-store.types"

export type ThemeOption = {
  key: ReaderTheme
  swatch: string
  fg: string
  label: MobileTranslationKey
}

export const READER_FLOATING_BUTTON_SIZE = 52
export const READER_FLOATING_BUTTON_RADIUS = READER_FLOATING_BUTTON_SIZE / 2
export const READER_FLOATING_BUTTON_LEFT = 32
export const READER_FLOATING_BUTTON_RIGHT = 32
export const READER_FLOATING_BUTTON_BOTTOM = 32
export const READER_FLOATING_BUTTON_ICON_SIZE = 28
export const READER_FLOATING_BUTTON_HIT_SLOP = 4
export const READER_FLOATING_BUTTON_HIDDEN_SCALE = 0.85
export const READER_FLOATING_BUTTON_VISIBLE_SCALE = 1
export const READER_FLOATING_BUTTON_VISIBLE_DELAY_MS = 50
export const READER_FLOATING_BUTTON_ENTER_DURATION_MS = 200
export const READER_FLOATING_BUTTON_EXIT_DURATION_MS = 150
export const READER_FLOATING_BUTTON_SPRING_STIFFNESS = 260
export const READER_FLOATING_BUTTON_SPRING_DAMPING = 20
export const READER_FLOATING_BUTTON_PRESS_SCALE = 0.94
export const READER_FLOATING_BUTTON_PRESS_DURATION_MS = 100
export const READER_FLOATING_BUTTON_SHADOW_COLOR = "#000000"
export const READER_FLOATING_BUTTON_SHADOW_OPACITY = 0.18
export const READER_FLOATING_BUTTON_SHADOW_RADIUS = 10
export const READER_FLOATING_BUTTON_SHADOW_OFFSET_X = 0
export const READER_FLOATING_BUTTON_SHADOW_OFFSET_Y = 3
export const READER_FLOATING_BUTTON_ELEVATION = 8

export const READER_BOTTOM_ACTION_SIZE = READER_FLOATING_BUTTON_SIZE

/**
 * Keep the floating chrome inset consistent on all three visible edges.
 * The safe-area inset is part of the bottom inset, so a device with a
 * larger navigation area still keeps the controls outside system gestures.
 */
export function readerChromeEdgeInset(
  safeAreaInset: number,
  horizontalInset = READER_FLOATING_BUTTON_LEFT,
) {
  return Math.max(0, safeAreaInset, horizontalInset)
}

export function readerBottomActionInset(
  edgeInset: number,
  actionHeight = READER_BOTTOM_ACTION_SIZE,
) {
  return Math.max(0, edgeInset) + actionHeight
}

export const READER_EXPANDED_ACTION_RIGHT = READER_FLOATING_BUTTON_RIGHT
export const READER_EXPANDED_ACTION_BOTTOM_OFFSET =
  READER_FLOATING_BUTTON_SIZE + READER_FLOATING_BUTTON_BOTTOM - 20
export const READER_EXPANDED_ACTION_SAFE_BOTTOM_MIN = 12
export const READER_EXPANDED_ACTION_WIDTH_RATIO = 0.64
export const READER_EXPANDED_ACTION_MAX_WIDTH = 360
export const READER_EXPANDED_ACTION_RADIUS = READER_FLOATING_BUTTON_RADIUS
export const READER_EXPANDED_ACTION_PADDING_HORIZONTAL = 20
export const READER_EXPANDED_ACTION_PADDING_VERTICAL = 12
export const READER_EXPANDED_ACTION_ICON_SIZE = 28
export const READER_EXPANDED_ACTION_STACK_GAP = 8
export const READER_EXPANDED_ACTION_TEXT_GAP = 8
export const READER_EXPANDED_ACTION_SHEET_SHADOW_COLOR = "#000000"
export const READER_EXPANDED_ACTION_SHEET_SHADOW_OPACITY = 0.16
export const READER_EXPANDED_ACTION_SHEET_SHADOW_RADIUS = 14
export const READER_EXPANDED_ACTION_SHEET_SHADOW_OFFSET_X = 0
export const READER_EXPANDED_ACTION_SHEET_SHADOW_OFFSET_Y = 4
export const READER_EXPANDED_ACTION_SHEET_ELEVATION = 8

export function readerExpandedActionBottomInset(edgeInset: number) {
  return (
    Math.max(edgeInset, READER_EXPANDED_ACTION_SAFE_BOTTOM_MIN) +
    READER_EXPANDED_ACTION_BOTTOM_OFFSET
  )
}

export const READER_TOC_SHEET_SNAP_POINTS: (string | number)[] = ["100%"]
export const READER_TOC_SHEET_INITIAL_INDEX = 0

export function readerExpandedActionWidth(windowWidth: number) {
  return Math.min(
    windowWidth * READER_EXPANDED_ACTION_WIDTH_RATIO,
    READER_EXPANDED_ACTION_MAX_WIDTH,
  )
}

export const READER_TTS_CONTROLS_MAX_WIDTH = 440

export function readerTtsControlLayout(
  windowWidth: number,
  leftInset = READER_FLOATING_BUTTON_LEFT,
  rightInset = READER_FLOATING_BUTTON_RIGHT,
) {
  const availableWidth = Math.min(
    READER_TTS_CONTROLS_MAX_WIDTH,
    Math.max(READER_FLOATING_BUTTON_SIZE, windowWidth - leftInset - rightInset),
  )
  const anchorStep = (availableWidth - READER_FLOATING_BUTTON_SIZE) / 4

  return { anchorStep, leftInset }
}

export const READER_THEME_OPTIONS: ThemeOption[] = READER_THEME_PRESETS.map(
  (theme) => ({
    key: theme.key,
    swatch: theme.backgroundColor,
    fg: theme.foregroundColor,
    label: `reader.themes.${theme.labelKey}` as MobileTranslationKey,
  }),
)
