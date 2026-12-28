import type { DataSource } from "@my-reader/tools/types/data-source"
import {
  COVER_LOADING_SKELETON_PULSE_ENABLED,
  COVER_THUMBNAIL_GENERATION_CONCURRENCY,
} from "../config/library-list-performance"
import { LOCAL_LIBRARY_DATA_SOURCE_ID } from "../constants/local-library-data-source"

import type { ReaderSettings } from "./app-store.types"

export const MOBILE_CONFIG_KEY = "mobile"

export const defaultSettings: ReaderSettings = {
  themeMode: "system",
  language: "",
  diagnosticsEnabled: false,
  syncOnStartup: true,
  enableAutoSync: true,
  homeCardStyle: "adaptive",
  coverLoadingSkeletonPulseEnabled: COVER_LOADING_SKELETON_PULSE_ENABLED,
  coverThumbnailGenerationConcurrency: COVER_THUMBNAIL_GENERATION_CONCURRENCY,
  libraryPerformanceProfilerEnabled: false,
  reflowable: {
    theme: "paper",
    fontFamily: "default",
    fontFamiliesByLanguage: {},
    fontSize: 18,
    lineHeight: 1.85,
    paddingX: 20,
    textAlign: "auto",
    columnCount: "auto",
    navigationMode: "horizontal",
  },
  fixed: {
    background: "auto",
    navigationMode: "horizontal",
    readingProgression: "ltr",
    spread: "auto",
  },
}

/** Diagnostic sharing is opt-in; only a literal persisted true enables it. */
export function coerceDiagnosticsEnabled(value: unknown): boolean {
  return value === true
}

export const DEFAULT_LIBRARY_VIEW_MODE = "grid"

/** Exclude the synthetic local-library source from legacy state and UI caches. */
export function excludeLocalLibrarySource(dataSources: DataSource[]) {
  return dataSources.filter(
    (source) => source.id !== LOCAL_LIBRARY_DATA_SOURCE_ID,
  )
}
