import { publication, type Locator } from "@my-reader/readium"
import { hrefRoughlyMatches } from "@my-reader/tools/reader-toc"
import {
  narrationSourceKey,
  planNarrationWindows,
} from "@my-reader/tools/narration-plan"
import type { NarrationRequest } from "my-reader-core"
import { analyzeBookNarration } from "@/src/services/core/narration"
import type { NarrationBookContext } from "./narration-playback"

const listeners = new Set<() => void>()
type AnalysisEvent = {
  book: NarrationBookContext
  signal: AbortSignal
  kind: string
  delta: string
}
const analysisListeners = new Set<(event: AnalysisEvent) => void>()
export function subscribeNarrationAnalysis(
  listener: (event: AnalysisEvent) => void,
) {
  analysisListeners.add(listener)
  return () => {
    analysisListeners.delete(listener)
  }
}
export function subscribeReadingPlan(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
export function readingPlanChanged() {
  listeners.forEach((listener) => listener())
}

export function narrationRequest(
  book: NarrationBookContext,
  locator: Locator,
  text: string,
): NarrationRequest {
  const hrefs = [...new Set(book.positions.map((item) => item.href))]
  const index = hrefs.findIndex((href) =>
    hrefRoughlyMatches(href, locator.href),
  )
  return {
    bookId: book.bookId,
    contentVersion: book.contentVersion,
    sourceKey: narrationSourceKey(locator),
    text,
    before: "",
    after: "",
    position:
      locator.locations?.totalProgression ??
      (Math.max(0, index) + (locator.locations?.progression ?? 0)) /
        Math.max(1, hrefs.length),
  }
}

export async function loadNarrationChapter(
  book: NarrationBookContext,
  locator: Locator,
): Promise<NarrationRequest[]> {
  if (!book.publicationId) return []
  const key = locator.href.split("#")[0]!
  let pending = book.chapters?.get(key)
  if (!pending) {
    pending = publication
      .getTtsContent(book.publicationId, { href: key, type: locator.type })
      .then((content) =>
        content.utterances.map((unit) =>
          narrationRequest(book, unit.locator, unit.text),
        ),
      )
    book.chapters?.set(key, pending)
    pending.catch(() => book.chapters?.delete(key))
  }
  return pending
}

export type AnalyzeNarrationOptions = {
  fullChapter?: boolean
  text?: string
}

function unitAnalysisKey(chapterKey: string, sourceKey: string): string {
  return `${chapterKey}::${sourceKey}`
}

function runAnalysisWindow(
  book: NarrationBookContext,
  chapterKey: string,
  windowRequests: NarrationRequest[],
  signal: AbortSignal,
): Promise<void> {
  const publish = (kind: string, delta: string) => {
    analysisListeners.forEach((listener) =>
      listener({ book, signal, kind, delta }),
    )
  }
  const work = analyzeBookNarration(
    book.library,
    windowRequests,
    signal,
    (kind, delta) => {
      if (signal.aborted) return
      publish(kind, delta)
    },
  )
    .then(() => {
      readingPlanChanged()
    })
    .finally(() => publish("finished", ""))
  work.catch(() => {
    for (const unit of windowRequests) {
      book.analysis?.delete(unitAnalysisKey(chapterKey, unit.sourceKey))
    }
  })
  return work
}

function resolveStartIndex(
  requests: NarrationRequest[],
  locator: Locator,
  options: AnalyzeNarrationOptions,
): number {
  if (options.fullChapter) return 0
  const matched = matchNarrationRequest(
    requests,
    locator,
    options.text ?? locator.text?.highlight ?? "",
  )
  return matched ? Math.max(0, requests.indexOf(matched)) : 0
}

function scheduleBackgroundWindows(
  book: NarrationBookContext,
  chapterKey: string,
  remaining: NarrationRequest[][],
  first: Promise<void>,
  signal: AbortSignal,
  fullChapter: boolean,
): Promise<void> {
  let tail = first
  for (const windowRequests of remaining) {
    const next = tail.then(async () => {
      if (signal.aborted) return
      const pending = book.analysis
        ? windowRequests.filter(
            (unit) =>
              book.analysis!.get(
                unitAnalysisKey(chapterKey, unit.sourceKey),
              ) === next,
          )
        : windowRequests
      if (pending.length) {
        await runAnalysisWindow(book, chapterKey, pending, signal)
      }
    })
    for (const unit of windowRequests) {
      const key = unitAnalysisKey(chapterKey, unit.sourceKey)
      if (!book.analysis?.has(key)) book.analysis?.set(key, next)
    }
    if (!fullChapter) next.catch(() => undefined)
    tail = next
  }
  return tail
}

export async function analyzeNarrationChapter(
  book: NarrationBookContext,
  locator: Locator,
  signal: AbortSignal,
  options: AnalyzeNarrationOptions = {},
) {
  const requests = await loadNarrationChapter(book, locator)
  if (signal.aborted)
    throw Object.assign(new Error("Aborted"), { name: "AbortError" })
  if (requests.length === 0) return requests
  const chapterKey = locator.href.split("#")[0]!
  const startIndex = resolveStartIndex(requests, locator, options)
  const startKey = unitAnalysisKey(chapterKey, requests[startIndex]!.sourceKey)
  if (!options.fullChapter) {
    const existing = book.analysis?.get(startKey)
    if (existing) {
      await existing
      return requests
    }
  }
  const windows = planNarrationWindows(requests, startIndex)
  const firstWindow = windows[0]!
  const first = runAnalysisWindow(book, chapterKey, firstWindow, signal)
  for (const unit of firstWindow) {
    book.analysis?.set(unitAnalysisKey(chapterKey, unit.sourceKey), first)
  }
  const backgroundSignal = options.fullChapter
    ? signal
    : (book.abort?.signal ?? new AbortController().signal)
  const tail = scheduleBackgroundWindows(
    book,
    chapterKey,
    windows.slice(1),
    first,
    backgroundSignal,
    Boolean(options.fullChapter),
  )
  await (options.fullChapter ? tail : first)
  return requests
}

export function matchNarrationRequest<
  T extends Pick<NarrationRequest, "sourceKey" | "text">,
>(requests: T[], locator: Locator, text: string) {
  const key = narrationSourceKey(locator)
  const exact = requests.find(
    (request) => request.sourceKey === key && request.text === text,
  )
  if (exact) return exact
  const selector =
    locator.locations?.cssSelector ??
    locator.locations?.domRange?.start.cssSelector
  if (!selector) return undefined
  const matches = requests.filter((request) => {
    if (!request.text.endsWith(text)) return false
    const source = JSON.parse(request.sourceKey) as Locator
    return (
      hrefRoughlyMatches(source.href, locator.href) &&
      (source.locations?.cssSelector ??
        source.locations?.domRange?.start.cssSelector) === selector &&
      (!locator.text?.before || locator.text.before === source.text?.before) &&
      (!locator.text?.after || locator.text.after === source.text?.after)
    )
  })
  return matches.length === 1 ? matches[0] : undefined
}
