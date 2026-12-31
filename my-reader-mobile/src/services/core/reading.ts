import type {
  ReaderAnnotationColor,
  ReaderAnnotationKind,
} from "@my-reader/tools/reader-annotations"
import type { ReaderLocator } from "@my-reader/tools/reader-toc"
import type { Library } from "@my-reader/tools/types/library"
import {
  type ReaderAnnotation as CoreReaderAnnotation,
  type ReadingPosition as CoreReadingPosition,
  type ReadingPositionCandidate as CoreReadingPositionCandidate,
  readingAddAnnotation,
  readingAddBookmark,
  readingGetPosition,
  readingGetStatistics,
  readingListAnnotations,
  readingListBookmarks,
  readingListFavoriteBookIds,
  readingListPositionCandidates,
  readingListPositions,
  readingRemoveAnnotation,
  readingRemoveBookmark,
  readingSetFavoriteBook,
  readingSetPosition,
  readingUpdateAnnotation,
} from "my-reader-core"
import { readingAddSessionInterval } from "my-reader-core/src/generated/named"
import { librarySidecarRootUri } from "../fs/library-paths"
import { withLocalLibraryContentRoot } from "../fs/local-library-content"
import { toNativeFilesystemPath } from "../fs/path"
import { announceLocalSidecarWork } from "./sync-events"

function sidecarRootPath(library: Library): string {
  return toNativeFilesystemPath(librarySidecarRootUri(library))
}

function sidecarQuery<Args extends unknown[], Result>(
  query: (sidecar: string, ...args: Args) => Promise<Result>,
) {
  return (library: Library, ...args: Args) =>
    query(sidecarRootPath(library), ...args)
}

type ReadingOperation<T> = (sidecar: string, root: string) => Promise<T>

function withReadingRoots<T>(library: Library, operation: ReadingOperation<T>) {
  return withLocalLibraryContentRoot(library, (uri) =>
    operation(sidecarRootPath(library), toNativeFilesystemPath(uri)),
  )
}

async function mutateSidecar<T>(
  library: Library,
  mutation: ReadingOperation<T>,
) {
  const result = await withReadingRoots(library, mutation)
  announceLocalSidecarWork(library.id)
  return result
}

type Position<T> = Omit<T, "displayProgression"> & {
  displayProgression: number | null
}
export type ReadingPosition = Position<CoreReadingPosition>
export type ReadingPositionCandidate = Position<CoreReadingPositionCandidate>
export type { ReaderBookmark } from "my-reader-core"

export type ReaderAnnotation = Omit<
  CoreReaderAnnotation,
  "kind" | "color" | "note"
> & {
  kind: ReaderAnnotationKind
  color: ReaderAnnotationColor
  note: string | null
}

type SessionInput = Parameters<typeof readingAddSessionInterval>[0]
export type ReadingSessionInterval = Omit<
  SessionInput,
  "sidecarRootPath" | "libraryRootPath" | "startedAtMs" | "recordedAtMs"
> & {
  startedAt: SessionInput["startedAtMs"]
  updatedAt: SessionInput["recordedAtMs"]
}

export type ReadingStatistics = Omit<
  Awaited<ReturnType<typeof readingGetStatistics>>,
  "days"
> & {
  days: Record<string, number>
}

function positionFromCore<
  T extends CoreReadingPosition | CoreReadingPositionCandidate,
>(position: T): Position<T> {
  return {
    ...position,
    displayProgression: position.displayProgression ?? null,
  }
}

function annotationFromCore(
  annotation: CoreReaderAnnotation,
): ReaderAnnotation {
  return {
    ...annotation,
    kind: annotation.kind as ReaderAnnotationKind,
    color: annotation.color as ReaderAnnotationColor,
    note: annotation.note ?? null,
  }
}

export const listFavoriteBookIds = sidecarQuery(readingListFavoriteBookIds)
export const listReaderBookmarks = sidecarQuery(readingListBookmarks)

// The native timestamp precedes UniFFI's optional cancellation argument.
// Supply it only once access to the current library root has been granted.
function timedMutation<Args extends unknown[], Result, Options>(
  operation: (
    sidecar: string,
    root: string,
    ...args: [...Args, recordedAtMs: number, ...[options?: Options]]
  ) => Promise<Result>,
) {
  return (library: Library, ...args: Args) =>
    mutateSidecar(library, (sidecar, root) =>
      operation(sidecar, root, ...args, Date.now()),
    )
}

export const setFavoriteBook = timedMutation(readingSetFavoriteBook)
export const addReaderBookmark = timedMutation(readingAddBookmark)
export const removeReaderBookmark = timedMutation(readingRemoveBookmark)
export const removeReaderAnnotation = timedMutation(readingRemoveAnnotation)

export async function getReadingPosition(
  library: Library,
  bookId: number,
  format: string,
): Promise<ReadingPosition | null> {
  const position = await readingGetPosition(
    sidecarRootPath(library),
    bookId,
    format,
  )
  return position ? positionFromCore(position) : null
}

export async function listReadingPositions(
  library: Library,
): Promise<ReadingPosition[]> {
  return (await readingListPositions(sidecarRootPath(library))).map(
    positionFromCore,
  )
}

export function setReadingPosition(
  library: Library,
  bookId: number,
  format: string,
  locator: ReaderLocator,
  displayProgression: number | null,
): Promise<void> {
  return mutateSidecar(library, (sidecar, root) =>
    readingSetPosition(
      sidecar,
      root,
      bookId,
      format,
      locator,
      displayProgression ?? undefined,
      Date.now(),
    ),
  )
}

export async function listReadingPositionCandidates(
  library: Library,
  bookId: number,
  format: string,
): Promise<ReadingPositionCandidate[]> {
  const candidates = await withReadingRoots(library, (sidecar, root) =>
    readingListPositionCandidates(sidecar, root, bookId, format, Date.now()),
  )
  return candidates.map(positionFromCore)
}

export async function listReaderAnnotations(
  library: Library,
  bookId: number,
  format: string,
): Promise<ReaderAnnotation[]> {
  return (
    await readingListAnnotations(sidecarRootPath(library), bookId, format)
  ).map(annotationFromCore)
}

export function addReaderAnnotation(
  library: Library,
  bookId: number,
  format: string,
  locator: ReaderLocator,
  color: ReaderAnnotationColor,
  note: string | null,
): Promise<ReaderAnnotation> {
  return mutateSidecar(library, (sidecar, root) =>
    readingAddAnnotation(
      sidecar,
      root,
      bookId,
      format,
      locator,
      color,
      note ?? undefined,
      Date.now(),
    ).then(annotationFromCore),
  )
}

export function updateReaderAnnotation(
  library: Library,
  bookId: number,
  format: string,
  id: string,
  color: ReaderAnnotationColor,
  note: string | null,
): Promise<ReaderAnnotation> {
  return mutateSidecar(library, (sidecar, root) =>
    readingUpdateAnnotation(
      sidecar,
      root,
      bookId,
      format,
      id,
      color,
      note ?? undefined,
      Date.now(),
    ).then(annotationFromCore),
  )
}

export function addReadingSessionInterval(
  library: Library,
  interval: ReadingSessionInterval,
): Promise<void> {
  const { startedAt, updatedAt, ...session } = interval
  return mutateSidecar(library, (sidecarRootPath, libraryRootPath) =>
    readingAddSessionInterval({
      ...session,
      sidecarRootPath,
      libraryRootPath,
      startedAtMs: startedAt,
      recordedAtMs: updatedAt,
    }),
  )
}

export async function getReadingStatistics(
  library: Library,
  startDay: string,
  endDay: string,
): Promise<ReadingStatistics> {
  const statistics = await withReadingRoots(library, (sidecar, root) =>
    readingGetStatistics(sidecar, root, startDay, endDay),
  )
  return {
    ...statistics,
    days: Object.fromEntries(
      statistics.days.map(({ day, durationSeconds }) => [day, durationSeconds]),
    ),
  }
}
