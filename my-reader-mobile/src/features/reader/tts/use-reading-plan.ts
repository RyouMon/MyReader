import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { useQuery } from "@tanstack/react-query"
import { useTranslation } from "react-i18next"
import type { Locator, DecorationGroup } from "@my-reader/readium"
import {
  narrationCharacterColor,
  narrationPlanLocator,
  narrationPlanIndex,
} from "@my-reader/tools/narration-plan"
import {
  getBookReadingPlan,
  clearBookReadingPlan,
  reassignBookReadingPlanEntry,
  type NarrationVoice,
  type NarrationPlanEntry,
} from "@/src/services/core/narration"
import { getTtsConfig } from "@/src/services/core/tts"
import { useBookNarration } from "@/src/domain/llm/use-book-narration"
import { errorMessage } from "@/src/i18n/error-message"
import { useAppStore } from "@/src/store/app-store"
import { resolveReaderTtsSelection } from "./reader-tts"
import type { NarrationBookContext } from "./narration-playback"
import {
  analyzeNarrationChapter,
  subscribeReadingPlan,
} from "./narration-chapter"
import { useNarrationAnalysisProgress } from "./use-narration-analysis-progress"

export function useReadingPlan(
  book: NarrationBookContext | undefined,
  locator: Locator | undefined,
  language: string,
  stop: () => void,
  play: (locator: Locator, entry: NarrationPlanEntry) => void,
  navigate: (locator: Locator) => void,
) {
  const { t } = useTranslation()
  const libraryId = book?.library.id
  const { query: settings } = useBookNarration(
    book?.library ?? null,
    book?.bookId ?? 0,
    !!book,
  )
  const shown = useAppStore((s) => s.settings.narrationShowMarks === true)
  const setShown = useCallback(
    (next: boolean | ((prev: boolean) => boolean)) => {
      const store = useAppStore.getState()
      const current = store.settings.narrationShowMarks === true
      store.setNarrationShowMarks(
        typeof next === "function" ? next(current) : next,
      )
    },
    [],
  )
  const [analyzing, setAnalyzing] = useState(false)
  const progress = useNarrationAnalysisProgress(book)
  const resetProgress = progress.reset
  const isAnalyzing = analyzing || progress.signal !== null
  const stopRef = useRef(stop)
  stopRef.current = stop
  const [failure, setFailure] = useState<unknown>(null)
  const controller = useRef<AbortController | null>(null)
  const query = useQuery({
    queryKey: [
      "reading-plan",
      libraryId,
      book?.bookId,
      book?.contentVersion,
      settings.data?.revision,
      language,
    ],
    enabled: !!book && settings.data?.enabled === true,
    queryFn: async () => {
      const selected = resolveReaderTtsSelection(await getTtsConfig(), language)
      const voice: NarrationVoice = {
        engine: selected.kind,
        voiceId: selected.voiceId ?? "",
        profileId:
          selected.kind === "provider" ? selected.profile.id : undefined,
      }
      return getBookReadingPlan(
        book!.library,
        book!.bookId,
        book!.contentVersion,
        voice,
      )
    },
  })
  const refetch = useRef(query.refetch)
  refetch.current = query.refetch
  const cancel = useCallback(() => {
    const observed = resetProgress(true)
    if (observed && observed !== controller.current?.signal) stopRef.current()
    controller.current?.abort()
    controller.current = null
    setAnalyzing(false)
  }, [resetProgress])
  useEffect(() => {
    cancel()
    return cancel
  }, [libraryId, book?.bookId, book?.contentVersion, cancel])
  useEffect(
    () =>
      subscribeReadingPlan(() => {
        if (settings.data?.enabled) void refetch.current()
      }),
    [settings.data?.enabled],
  )
  const decorations = useMemo<DecorationGroup[]>(
    () => [
      {
        name: "narration-plan",
        decorations:
          shown && settings.data?.enabled
            ? (query.data ?? []).flatMap((entry) => {
                const source = narrationPlanLocator(entry)
                return source
                  ? [
                      {
                        id: entry.id,
                        locator: source,
                        style: {
                          type: "myreader-narration",
                          tint: narrationCharacterColor(entry.characterId),
                        },
                        extras: {
                          characterName:
                            entry.characterId === "narrator"
                              ? t("narration.narrator")
                              : entry.characterName,
                        },
                      },
                    ]
                  : []
              })
            : [],
      },
    ],
    [query.data, shown, settings.data?.enabled, t],
  )
  return {
    entries: query.data ?? [],
    currentIndex: narrationPlanIndex(query.data ?? [], locator),
    shown,
    setShown,
    analyzing: isAnalyzing,
    progress: progress.text,
    busy: isAnalyzing || query.isFetching,
    decorations,
    error:
      failure || query.error ? errorMessage(failure ?? query.error) : undefined,
    cancel: () => {
      cancel()
      void query.refetch()
    },
    refresh: query.refetch,
    analyze: async () => {
      if (!book || !locator) return
      cancel()
      const abort = new AbortController()
      controller.current = abort
      setAnalyzing(true)
      setFailure(null)
      try {
        await analyzeNarrationChapter(book, locator, abort.signal, {
          fullChapter: true,
        })
      } catch (error) {
        if (!abort.signal.aborted) setFailure(error)
      } finally {
        if (controller.current === abort) {
          await query.refetch()
          if (controller.current === abort) {
            controller.current = null
            setAnalyzing(false)
          }
        }
      }
    },
    clear: async (ids: string[]) => {
      if (!book) return
      stop()
      cancel()
      setFailure(null)
      try {
        await clearBookReadingPlan(
          book.library,
          book.bookId,
          book.contentVersion,
          ids,
        )
        await query.refetch()
      } catch (error) {
        setFailure(error)
        throw error
      }
    },
    reassign: async (entryId: string, characterId: string) => {
      if (!book) return
      setFailure(null)
      try {
        await reassignBookReadingPlanEntry(
          book.library,
          book.bookId,
          book.contentVersion,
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
      const source = entry && narrationPlanLocator(entry)
      if (source && entry) play(source, entry)
    },
    jump: (id: string) => {
      const entry = query.data?.find((item) => item.id === id)
      const source = entry && narrationPlanLocator(entry)
      if (source) navigate(source)
    },
  }
}
export type ReadingPlanController = ReturnType<typeof useReadingPlan>
