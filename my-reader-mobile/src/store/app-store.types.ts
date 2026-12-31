import type { ReaderFontFamilyKey } from "@my-reader/fonts"
import type { ReaderThemeKey } from "@my-reader/tools/reader-themes"
import type { StateCreator } from "zustand"

import type { ThemeMode } from "../design/tokens"
import type { DataSourceSlice } from "./data-source-slice"
import type { LibrarySlice } from "./library-slice"
import type { ProgramSlice, SettingsSlice } from "./settings-slice"
import type { StatusSlice } from "./status-slice"
import type { LibrarySyncHistory, SyncStatusSlice } from "./sync-status-slice"

export type ReaderTheme = ReaderThemeKey
export type FixedNavigationMode = "horizontal" | "vertical"
export type LibraryViewMode = "grid" | "list"
export type HomeCardStyle = "adaptive" | "coverBlur"

export type TextAlignment = "auto" | "justify" | "start"
export type ColumnCount = "auto" | "1" | "2"
export type FontFamilyKey = ReaderFontFamilyKey
export type FixedBackground = "auto" | "black" | "white"
export type Spread = "auto" | "never" | "always"
export type ReadingProgression = "ltr" | "rtl"

export type ReflowableReaderSettings = {
  theme: ReaderTheme
  fontFamily: FontFamilyKey
  fontFamiliesByLanguage: Record<string, FontFamilyKey>
  fontSize: number
  lineHeight: number
  paddingX: number
  textAlign: TextAlignment
  columnCount: ColumnCount
  navigationMode?: FixedNavigationMode
}

export type FixedReaderSettings = {
  background: FixedBackground
  navigationMode: FixedNavigationMode
  readingProgression: ReadingProgression
  spread: Spread
}

export type ReaderSettings = {
  themeMode: ThemeMode
  language: string
  diagnosticsEnabled: boolean
  syncOnStartup: boolean
  enableAutoSync: boolean
  homeCardStyle: HomeCardStyle
  coverLoadingSkeletonPulseEnabled: boolean
  coverThumbnailGenerationConcurrency: number
  libraryPerformanceProfilerEnabled: boolean
  narrationShowMarks?: boolean
  narrationConsentedLlmIds?: string[]
  reflowable: ReflowableReaderSettings
  fixed: FixedReaderSettings
}

export type PersistedAppState = {
  settings: ReaderSettings
  /** Runtime projection of the top-level app config, omitted from the mobile node on write. */
  dataSources?: import("@my-reader/tools/types/data-source").DataSource[]
  libraries?: import("@my-reader/tools/types/library").Library[]
  activeLibraryId?: string | null
  libraryViewMode: LibraryViewMode
  librarySyncHistoryById?: Record<string, LibrarySyncHistory>
}

export type AppState = StatusSlice &
  DataSourceSlice &
  LibrarySlice &
  SyncStatusSlice &
  SettingsSlice &
  ProgramSlice

export type AppStateSlice<TSlice> = StateCreator<AppState, [], [], TSlice>
