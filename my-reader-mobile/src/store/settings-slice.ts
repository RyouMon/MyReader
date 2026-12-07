import { clampCoverThumbnailGenerationConcurrency } from "../config/library-list-performance"
import type { ThemeMode } from "../design/tokens"
import {
  DEFAULT_LIBRARY_VIEW_MODE,
  defaultSettings,
} from "./app-store.constants"
import type {
  AppStateSlice,
  FixedReaderSettings,
  HomeCardStyle,
  LibraryViewMode,
  ReaderSettings,
  ReflowableReaderSettings,
} from "./app-store.types"

export type SettingsSlice = {
  settings: ReaderSettings
  setThemeMode: (mode: ThemeMode) => void
  setLanguage: (language: string) => void
  setDiagnosticsEnabled: (enabled: boolean) => void
  setSyncOnStartup: (enabled: boolean) => void
  setEnableAutoSync: (enabled: boolean) => void
  setHomeCardStyle: (style: HomeCardStyle) => void
  setCoverLoadingSkeletonPulseEnabled: (enabled: boolean) => void
  setCoverThumbnailGenerationConcurrency: (concurrency: number) => void
  setLibraryPerformanceProfilerEnabled: (enabled: boolean) => void
  setNarrationShowMarks: (enabled: boolean) => void
  rememberNarrationConsentedLlm: (profileId: string) => void
  patchReflowableReaderSettings: (
    patch: Partial<ReflowableReaderSettings>,
  ) => void
  patchFixedReaderSettings: (patch: Partial<FixedReaderSettings>) => void
}

export const createSettingsSlice: AppStateSlice<SettingsSlice> = (set) => ({
  settings: defaultSettings,
  setThemeMode(mode) {
    set((state) => ({ settings: { ...state.settings, themeMode: mode } }))
  },
  setLanguage(language) {
    set((state) => ({ settings: { ...state.settings, language } }))
  },
  setDiagnosticsEnabled(enabled) {
    set((state) => ({
      settings: { ...state.settings, diagnosticsEnabled: enabled },
    }))
  },
  setSyncOnStartup(enabled) {
    set((state) => ({
      settings: { ...state.settings, syncOnStartup: enabled },
    }))
  },
  setEnableAutoSync(enabled) {
    set((state) => ({
      settings: { ...state.settings, enableAutoSync: enabled },
    }))
  },
  setHomeCardStyle(style) {
    set((state) => ({ settings: { ...state.settings, homeCardStyle: style } }))
  },
  setCoverLoadingSkeletonPulseEnabled(enabled) {
    set((state) => ({
      settings: {
        ...state.settings,
        coverLoadingSkeletonPulseEnabled: enabled,
      },
    }))
  },
  setCoverThumbnailGenerationConcurrency(concurrency) {
    const nextConcurrency =
      clampCoverThumbnailGenerationConcurrency(concurrency)
    set((state) => ({
      settings: {
        ...state.settings,
        coverThumbnailGenerationConcurrency: nextConcurrency,
      },
    }))
  },
  setLibraryPerformanceProfilerEnabled(enabled) {
    set((state) => ({
      settings: {
        ...state.settings,
        libraryPerformanceProfilerEnabled: enabled,
      },
    }))
  },
  setNarrationShowMarks(enabled) {
    set((state) => ({
      settings: {
        ...state.settings,
        narrationShowMarks: enabled,
      },
    }))
  },
  rememberNarrationConsentedLlm(profileId) {
    set((state) => {
      const existing = state.settings.narrationConsentedLlmIds ?? []
      if (existing.includes(profileId)) return state
      return {
        settings: {
          ...state.settings,
          narrationConsentedLlmIds: [...existing, profileId],
        },
      }
    })
  },
  patchReflowableReaderSettings(patch) {
    set((state) => ({
      settings: {
        ...state.settings,
        reflowable: {
          ...state.settings.reflowable,
          ...patch,
        },
      },
    }))
  },
  patchFixedReaderSettings(patch) {
    set((state) => ({
      settings: {
        ...state.settings,
        fixed: {
          ...state.settings.fixed,
          ...patch,
        },
      },
    }))
  },
})

export type ProgramSlice = {
  libraryViewMode: LibraryViewMode
  setLibraryViewMode: (mode: LibraryViewMode) => void
}

export const createProgramSlice: AppStateSlice<ProgramSlice> = (set) => ({
  libraryViewMode: DEFAULT_LIBRARY_VIEW_MODE,
  setLibraryViewMode(mode) {
    set({ libraryViewMode: mode })
  },
})
