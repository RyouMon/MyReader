import type { Library } from "@my-reader/tools/types/library"
import {
  type BookCoverThumbnailCachePatch,
  type FileState as CoreFileState,
  type FileStateUpdate as CoreFileStateUpdate,
  contentClearCoverThumbnailCache,
  contentDeleteCoverThumbnailCache,
  contentFinalizeDownloadedFile,
  contentGetFileState,
  contentInstallVerifiedDownloadedFile,
  contentListCoverThumbnailCache,
  contentListFileStates,
  contentListReadingFormats,
  contentMarkFileRemoteOnly,
  contentMarkFileSourceMissing,
  contentSetReadingFormat,
  contentUpsertCoverThumbnailCache,
  contentUpsertFileState,
  type DownloadedFile,
} from "my-reader-core"
import { librarySidecarRootUri } from "../fs/library-paths"
import { withLocalLibraryContentRoot } from "../fs/local-library-content"
import { toNativeFilesystemPath } from "../fs/path"
import {
  invalidateBookReadingFormat,
  invalidateFileStates,
} from "../query/invalidate-table"

export type {
  BookCoverThumbnailCache,
  BookCoverThumbnailCachePatch,
  DownloadedFile,
} from "my-reader-core"

type NullableOptionals<T> = {
  [K in keyof T]: undefined extends T[K] ? T[K] | null : T[K]
}

export type FileState = Required<NullableOptionals<CoreFileState>>
export type FileStateUpdate = NullableOptionals<CoreFileStateUpdate>

function sidecarRootPath(library: Library): string {
  return toNativeFilesystemPath(librarySidecarRootUri(library))
}

export function fileStateFromCore(state: CoreFileState): FileState {
  return {
    ...state,
    localSha256: state.localSha256 ?? null,
    localSize: state.localSize ?? null,
    localMtime: state.localMtime ?? null,
  }
}

export async function listBookReadingFormats(
  library: Library,
): Promise<Record<string, string>> {
  const formats = await withLocalLibraryContentRoot(library, (libraryRootUri) =>
    contentListReadingFormats(
      sidecarRootPath(library),
      toNativeFilesystemPath(libraryRootUri),
    ),
  )
  return Object.fromEntries(
    formats.map(({ bookId, format }) => [bookId, format]),
  )
}

export async function setBookReadingFormat(
  library: Library,
  bookId: number,
  format: string | null,
): Promise<void> {
  await withLocalLibraryContentRoot(library, (libraryRootUri) =>
    contentSetReadingFormat(
      sidecarRootPath(library),
      toNativeFilesystemPath(libraryRootUri),
      bookId,
      format ?? undefined,
    ),
  )
  await invalidateBookReadingFormat(library.id)
}

export function getFileState(
  library: Library,
  path: string,
): Promise<FileState | null> {
  return contentGetFileState(sidecarRootPath(library), path).then((state) =>
    state ? fileStateFromCore(state) : null,
  )
}

export async function listFileStates(library: Library): Promise<FileState[]> {
  return (await contentListFileStates(sidecarRootPath(library))).map(
    fileStateFromCore,
  )
}

export async function upsertFileState(
  library: Library,
  path: string,
  update: FileStateUpdate,
): Promise<void> {
  await contentUpsertFileState(sidecarRootPath(library), path, {
    ...update,
    localSha256: update.localSha256 ?? undefined,
    localSize: update.localSize ?? undefined,
    localMtime: update.localMtime ?? undefined,
  })
  await invalidateFileStates(library.id)
}

export async function finalizeDownloadedFile(
  library: Library,
  relativePath: string,
  localFileUri: string,
): Promise<DownloadedFile> {
  const downloaded = await contentFinalizeDownloadedFile(
    sidecarRootPath(library),
    relativePath,
    toNativeFilesystemPath(localFileUri),
  )
  await invalidateFileStates(library.id)
  return downloaded
}

export async function installVerifiedDownloadedFile(
  library: Library,
  relativePath: string,
  partialFileUri: string,
  finalFileUri: string,
  expectedSize: number,
  expectedSha256: string,
): Promise<DownloadedFile> {
  const downloaded = await contentInstallVerifiedDownloadedFile(
    sidecarRootPath(library),
    relativePath,
    toNativeFilesystemPath(partialFileUri),
    toNativeFilesystemPath(finalFileUri),
    expectedSize,
    expectedSha256,
  )
  await invalidateFileStates(library.id)
  return downloaded
}

function markFile(operation: typeof contentMarkFileRemoteOnly) {
  return async (library: Library, relativePath: string) => {
    await operation(sidecarRootPath(library), relativePath)
    await invalidateFileStates(library.id)
  }
}

export const markFileRemoteOnly = markFile(contentMarkFileRemoteOnly)
export const markFileSourceMissing = markFile(contentMarkFileSourceMissing)

type ThumbnailSize = Pick<
  BookCoverThumbnailCachePatch,
  "thumbnailVersion" | "widthPx" | "heightPx"
>

export function listBookCoverThumbnailCache(
  library: Library,
  input: ThumbnailSize,
) {
  return contentListCoverThumbnailCache(
    sidecarRootPath(library),
    input.thumbnailVersion,
    input.widthPx,
    input.heightPx,
  )
}

export function upsertBookCoverThumbnailCache(
  library: Library,
  patch: BookCoverThumbnailCachePatch,
): Promise<void> {
  return contentUpsertCoverThumbnailCache(sidecarRootPath(library), patch)
}

export function deleteBookCoverThumbnailCache(
  library: Library,
  input: ThumbnailSize & Pick<BookCoverThumbnailCachePatch, "bookId">,
) {
  return contentDeleteCoverThumbnailCache(
    sidecarRootPath(library),
    input.bookId,
    input.thumbnailVersion,
    input.widthPx,
    input.heightPx,
  )
}

export function clearBookCoverThumbnailCache(library: Library): Promise<void> {
  return contentClearCoverThumbnailCache(sidecarRootPath(library))
}
