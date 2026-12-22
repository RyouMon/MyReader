import { appendLlmProgress } from "@my-reader/tools/llm-progress"
import { captureEpubViewportStartLocator } from "@/lib/readium/epubBookmarkAnchor"
import { useCallback, useEffect, useRef, useState, type RefObject } from "react"
import { useQuery } from "@tanstack/react-query"
import { listen } from "@tauri-apps/api/event"
import { useTranslation } from "react-i18next"
import { Locator } from "@readium/shared"
import type { EpubNavigator } from "@readium/navigator"
import type { EpubTtsUtterance } from "@/lib/readium/epubTts"
import type { EpubTextResource } from "@/lib/readium/epubContentLocators"
import type { TtsVoiceRefDto, NarrationPlanEntryDto } from "@/lib/tauri-specta"
import { api } from "@/lib/tauri-api"
import { contentVersion, narrationContext } from "@/lib/tts/narration-context"
import { TTS_CONFIG_CHANGED_EVENT } from "@/lib/tts/events"
import {
  narrationPlanLocator,
  narrationPlanIndex,
  narrationSpeechForEntry,
  planNarrationWindows,
} from "@my-reader/tools/narration-plan"
import { applyNarrationDecorations } from "@/lib/readium/narrationDecorations"
import { errorMessage } from "@/lib/error-presentation"

const SHOW_MARKS_STORAGE_KEY = "myreader-narration-show-marks"

function readStoredShowMarks(): boolean {
  try {
    return window.localStorage.getItem(SHOW_MARKS_STORAGE_KEY) === "1"
  } catch {
    return false
  }
}

function writeStoredShowMarks(value: boolean) {
  try {
    window.localStorage.setItem(SHOW_MARKS_STORAGE_KEY, value ? "1" : "0")
  } catch {
    // Ignore storage quota or private-mode failures.
  }
}

function unitPromiseKey(href: string, id: string): string {
  return `${href}::${id}`
}

export function useReadingPlan({
  libraryId,
  bookId,
  enabled,
  resources,
  utterances,
  voice,
  navigatorRef,
  currentLocator,
  stop,
  playEntry,
  navigate,
}: {
  libraryId?: string | null
  bookId?: number
  enabled: boolean
  resources: EpubTextResource[]
  utterances: EpubTtsUtterance[]
  voice: TtsVoiceRefDto
  navigatorRef: RefObject<EpubNavigator | null>
  currentLocator: Locator | null
  playEntry: (entry: NarrationPlanEntryDto, locator: Locator) => void
  navigate: (locator: Locator) => void
  stop: () => void
}) {
  const { t } = useTranslation()
  const [version, setVersion] = useState("")
  const [shown, setShownState] = useState(readStoredShowMarks)
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState({ kind: "", text: "" })
  const [failure, setFailure] = useState<unknown>(null)
  const activeControllers = useRef(new Set<AbortController>())
  const unitPromises = useRef(new Map<string, Promise<void>>())
  const generation = useRef(0)
  const setShown = useCallback(
    (next: boolean | ((prev: boolean) => boolean)) => {
      setShownState((previous) => {
        const value = typeof next === "function" ? next(previous) : next
        writeStoredShowMarks(value)
        return value
      })
    },
    [],
  )
  useEffect(() => {
    let active = true
    setVersion("")
    if (!enabled) return
    void contentVersion(resources).then((value) => {
      if (active) setVersion(value)
    })
    return () => {
      active = false
    }
  }, [resources, enabled])
  const query = useQuery({
    queryKey: ["reading-plan", libraryId, bookId, version, voice],
    queryFn: () => api.getBookReadingPlan(libraryId!, bookId!, version, voice),
    enabled: enabled && !!libraryId && bookId !== undefined && !!version,
  })
  const reset = useCallback(() => {
    generation.current++
    activeControllers.current.forEach((abort) => abort.abort())
    activeControllers.current.clear()
    unitPromises.current.clear()
    setBusy(false)
    setProgress({ kind: "", text: "" })
  }, [])
  useEffect(() => {
    reset()
    return reset
  }, [libraryId, bookId, version, enabled, reset])
  const refreshRef = useRef(query.refetch)
  refreshRef.current = query.refetch
  useEffect(() => {
    if (!enabled) return
    const changed = () => {
      reset()
      if (enabled) void refreshRef.current()
    }
    let disposed = false
    let unlisten: (() => void) | undefined
    void listen(TTS_CONFIG_CHANGED_EVENT, changed).then((cleanup) => {
      if (disposed) cleanup()
      else unlisten = cleanup
    })
    return () => {
      disposed = true
      unlisten?.()
    }
  }, [reset, enabled])

  const finalizeWindow = useCallback(
    async (abort: AbortController, current: number) => {
      activeControllers.current.delete(abort)
      if (generation.current !== current) return
      await refreshRef.current()
      if (
        generation.current === current &&
        activeControllers.current.size === 0
      ) {
        setBusy(false)
        setProgress({ kind: "", text: "" })
      }
    },
    [],
  )

  const runWindow = useCallback(
    async (
      windowUnits: EpubTtsUtterance[],
      current: number,
      signal?: AbortSignal,
    ) => {
      if (!libraryId || bookId === undefined || windowUnits.length === 0) return
      const abort = new AbortController()
      activeControllers.current.add(abort)
      const cancel = () => abort.abort()
      signal?.addEventListener("abort", cancel, { once: true })
      if (signal?.aborted) abort.abort()
      if (generation.current === current) {
        setBusy(true)
        setProgress({ kind: "", text: "" })
        setFailure(null)
      }
      const onProgress = (event: Parameters<typeof appendLlmProgress>[1]) => {
        if (generation.current === current && !abort.signal.aborted) {
          setProgress((previous) => appendLlmProgress(previous, event))
        }
      }
      try {
        const requests = await Promise.all(
          windowUnits.map((item) =>
            narrationContext(bookId, item, utterances, resources),
          ),
        )
        if (abort.signal.aborted || generation.current !== current) return
        if (requests.length) {
          await api.analyzeBookNarration(
            libraryId,
            requests,
            abort.signal,
            onProgress,
          )
        }
      } catch (error) {
        if (generation.current === current) {
          windowUnits.forEach((unit) =>
            unitPromises.current.delete(
              unitPromiseKey(unit.locator.href, unit.id),
            ),
          )
          if (!abort.signal.aborted) setFailure(error)
        }
        throw error
      } finally {
        signal?.removeEventListener("abort", cancel)
        await finalizeWindow(abort, current)
      }
    },
    [bookId, finalizeWindow, libraryId, resources, utterances],
  )

  const scheduleChapterWindows = useCallback(
    (
      href: string,
      startIndex: number,
      signal?: AbortSignal,
    ): { first: Promise<void>; all: Promise<void> } => {
      const chapterUnits = utterances.filter(
        (item) => item.locator.href === href,
      )
      const windows = planNarrationWindows(chapterUnits, startIndex)
      if (windows.length === 0) {
        const done = Promise.resolve()
        return { first: done, all: done }
      }
      const current = generation.current
      const firstWindow = windows[0]!
      const first = runWindow(firstWindow, current, signal)
      for (const unit of firstWindow) {
        unitPromises.current.set(unitPromiseKey(href, unit.id), first)
      }
      let tail = first
      for (const windowUnits of windows.slice(1)) {
        const next = tail.then(async () => {
          if (generation.current !== current || signal?.aborted) return
          const pending = windowUnits.filter(
            (unit) =>
              unitPromises.current.get(unitPromiseKey(href, unit.id)) === next,
          )
          if (pending.length) await runWindow(pending, current)
        })
        for (const unit of windowUnits) {
          const key = unitPromiseKey(href, unit.id)
          if (!unitPromises.current.has(key)) {
            unitPromises.current.set(key, next)
          }
        }
        // Prevent unhandled rejection if caller only awaits `first`.
        next.catch(() => undefined)
        tail = next
      }
      return { first, all: tail }
    },
    [runWindow, utterances],
  )

  const ensureChapter = useCallback(
    async (utterance: EpubTtsUtterance, signal?: AbortSignal) => {
      if (!libraryId || bookId === undefined || !enabled) return
      const href = utterance.locator.href
      const existing = unitPromises.current.get(
        unitPromiseKey(href, utterance.id),
      )
      if (existing) return existing
      const chapterUnits = utterances.filter(
        (item) => item.locator.href === href,
      )
      const startIndex = Math.max(
        0,
        chapterUnits.findIndex((item) => item.id === utterance.id),
      )
      return scheduleChapterWindows(href, startIndex, signal).first
    },
    [bookId, enabled, libraryId, scheduleChapterWindows, utterances],
  )

  useEffect(() => {
    const navigator = navigatorRef.current
    if (!navigator) return
    const render = () =>
      applyNarrationDecorations(
        navigator,
        shown && enabled
          ? (query.data ?? []).map((entry) => ({
              ...entry,
              characterName:
                entry.characterId === "narrator"
                  ? t("narration.narrator")
                  : entry.characterName,
            }))
          : [],
      )
    render()
    const frame = requestAnimationFrame(render)
    window.addEventListener("resize", render)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener("resize", render)
      applyNarrationDecorations(navigator, [])
    }
  }, [shown, enabled, query.data, currentLocator, navigatorRef, t])

  const locateCurrent = useCallback(() => {
    let locator = currentLocator?.serialize()
    if (locator && navigatorRef.current) {
      try {
        locator =
          captureEpubViewportStartLocator(navigatorRef.current, locator) ??
          locator
      } catch {
        // A resource navigation may be replacing the frame; keep its Readium locator.
      }
    }
    return narrationPlanIndex(query.data ?? [], locator)
  }, [currentLocator, navigatorRef, query.data])

  return {
    entries: query.data ?? [],
    resolveSpeech: async (
      entry: NarrationPlanEntryDto,
      defaultVoice: TtsVoiceRefDto,
    ) => {
      if (!libraryId || bookId === undefined || !version)
        throw new Error("NARRATION_PLAN_INVALID")
      const entries = await api.getBookReadingPlan(
        libraryId,
        bookId,
        version,
        defaultVoice,
      )
      return narrationSpeechForEntry(entries, entry)
    },
    locateCurrent,
    currentIndex: narrationPlanIndex(
      query.data ?? [],
      currentLocator?.serialize(),
    ),
    shown,
    setShown,
    busy: busy || query.isFetching,
    analyzing: busy,
    progress: progress.text,
    error: failure || query.error ? errorMessage(failure ?? query.error) : null,
    ensureChapter,
    cancel: () => {
      reset()
      void refreshRef.current()
    },
    analyze: async () => {
      const unit =
        utterances.find((item) => item.locator.href === currentLocator?.href) ??
        utterances[0]
      if (unit && libraryId && bookId !== undefined && enabled) {
        try {
          await scheduleChapterWindows(unit.locator.href, 0).all
        } catch {
          /* Displayed above. */
        }
      }
    },
    clear: async (ids: string[]) => {
      if (!libraryId || bookId === undefined) return
      stop()
      reset()
      setFailure(null)
      try {
        await api.clearBookReadingPlan(libraryId, bookId, version, ids)
        await query.refetch()
      } catch (error) {
        setFailure(error)
        throw error
      }
    },
    reassign: async (entryId: string, characterId: string) => {
      if (!libraryId || bookId === undefined || !version) return
      setFailure(null)
      try {
        await api.reassignBookReadingPlanEntry(
          libraryId,
          bookId,
          version,
          entryId,
          characterId,
        )
        await query.refetch()
      } catch (error) {
        setFailure(error)
        throw error
      }
    },
    play: (id: string) => {
      const entry = query.data?.find((item) => item.id === id)
      const locator = entry && narrationPlanLocator(entry)
      const target = locator && Locator.deserialize(locator)
      if (entry && target) playEntry(entry, target)
    },
    jump: (id: string) => {
      const entry = query.data?.find((item) => item.id === id)
      const locator = entry && narrationPlanLocator(entry)
      const target = locator && Locator.deserialize(locator)
      if (target) navigate(target)
    },
  }
}

export type ReadingPlanController = ReturnType<typeof useReadingPlan>
