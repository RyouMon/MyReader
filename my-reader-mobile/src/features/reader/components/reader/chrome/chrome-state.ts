/**
 * Reader chrome state machine:
 *   Reading        — Chapter/page labels + active bookmark affordance
 *   Chrome         — + Close button (top-right) + More button (bottom-right)
 *   Expanded       — + navigation/settings pills and bookmark button
 *   NavigationSheet — Table of contents bottom sheet open
 *   AnnotationsSheet — Bookmarks and annotations bottom sheet open
 *   SettingsSheet  — Settings bottom sheet open
 *   SearchSheet    — In-book search bottom sheet open
 */
export enum ChromeState {
  Reading = 1,
  Chrome = 2,
  Expanded = 3,
  NavigationSheet = 4,
  AnnotationsSheet = 5,
  SettingsSheet = 6,
  SearchSheet = 7,
  TtsSettingsSheet = 8,
}

export type ChromeAction =
  | { type: "contentTap" }
  | { type: "moreButtonTap" }
  | { type: "navigationPillTap" }
  | { type: "annotationsPillTap" }
  | { type: "settingsPillTap" }
  | { type: "searchPillTap" }
  | { type: "ttsSettingsPillTap" }
  | { type: "sharePillTap" }
  | { type: "closeButtonTap" }
  | { type: "navigationSelect" }
  | { type: "navigationDismiss" }
  | { type: "annotationSelect" }
  | { type: "annotationsDismiss" }
  | { type: "settingsDismiss" }
  | { type: "searchSelect" }
  | { type: "searchDismiss" }
  | { type: "ttsSettingsDismiss" }

const PILL_SHEETS = {
  navigationPillTap: ChromeState.NavigationSheet,
  annotationsPillTap: ChromeState.AnnotationsSheet,
  settingsPillTap: ChromeState.SettingsSheet,
  searchPillTap: ChromeState.SearchSheet,
  ttsSettingsPillTap: ChromeState.TtsSettingsSheet,
} as const

const DISMISSED_SHEETS = {
  navigationDismiss: ChromeState.NavigationSheet,
  annotationsDismiss: ChromeState.AnnotationsSheet,
  settingsDismiss: ChromeState.SettingsSheet,
  searchDismiss: ChromeState.SearchSheet,
  ttsSettingsDismiss: ChromeState.TtsSettingsSheet,
} as const

const SELECT_ACTIONS = new Set<ChromeAction["type"]>([
  "navigationSelect",
  "annotationSelect",
  "searchSelect",
])

export function isSheet(state: ChromeState) {
  return (
    state >= ChromeState.NavigationSheet &&
    state <= ChromeState.TtsSettingsSheet
  )
}

export function chromeReducer(
  state: ChromeState,
  action: ChromeAction,
): ChromeState {
  if (action.type === "contentTap") {
    return isSheet(state) || state === ChromeState.Reading
      ? ChromeState.Chrome
      : ChromeState.Reading
  }
  if (action.type === "moreButtonTap") {
    return isSheet(state) || state === ChromeState.Chrome
      ? ChromeState.Expanded
      : state
  }
  if (action.type in PILL_SHEETS) {
    return state === ChromeState.Expanded
      ? PILL_SHEETS[action.type as keyof typeof PILL_SHEETS]
      : state
  }
  if (action.type === "sharePillTap") {
    return state === ChromeState.Expanded ? ChromeState.Chrome : state
  }
  if (action.type in DISMISSED_SHEETS) {
    return state ===
      DISMISSED_SHEETS[action.type as keyof typeof DISMISSED_SHEETS]
      ? ChromeState.Chrome
      : state
  }
  if (SELECT_ACTIONS.has(action.type)) {
    return ChromeState.Reading
  }
  return state
}
