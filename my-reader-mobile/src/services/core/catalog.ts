import type { catalogQuery as makeCatalogQuery } from "@my-reader/tools/catalog-navigation"
import type {
  BookDetail,
  CalibreBook,
  PaginatedBooks,
} from "@my-reader/tools/types/book"
import type { Library } from "@my-reader/tools/types/library"
import {
  type BookContent,
  type CatalogContext,
  type BookEntry as CoreBookEntry,
  type PaginatedBooks as CorePage,
  catalogDeleteLocalBook,
  catalogGetBookDetail,
  catalogGetBookFormat,
  catalogGetLibraryBookDetail,
  catalogGetLibraryBookFormat,
  catalogGetMyreaderBookContent,
  catalogImportLocalBook,
  catalogListBookFormats,
  catalogListBookSummaries,
  catalogListBooksPageByLastRead,
  catalogListLibraryBooks,
  catalogListLibraryBooksPageByLastRead,
  catalogQueryBooks,
  catalogStageRemoteBookImport,
  catalogUpdateLocalBookMetadata,
  contentGetFileState,
  type ImportBookRequest,
  type UpdateBookMetadataRequest,
} from "my-reader-core"
import { librarySidecarRootUri } from "../fs/library-paths"
import { withLocalLibraryContentRoot } from "../fs/local-library-content"
import { toNativeFilesystemPath as nativePath } from "../fs/path"
import { cacheFileState } from "../query/invalidate-table"
import { appConfigPath } from "./app-config"
import { fileStateFromCore } from "./content"
import { announceLocalSidecarWork } from "./sync-events"

export {
  catalogGetLibraryBookFormat as getLibraryBookFormat,
  catalogListLibraryBookFormats as listLibraryBookFormats,
  catalogListLibraryBookSummaries as listLibraryBookSummaries,
  catalogNavigation as getCatalogNavigation,
  catalogRefreshBookCount as refreshLibraryBookCount,
} from "my-reader-core"

function bookFromCore<T extends CoreBookEntry>(
  book: T,
): CalibreBook & Omit<T, keyof CalibreBook> {
  return {
    ...book,
    series: book.series ?? null,
    seriesIndex: book.seriesIndex ?? null,
    timestamp: book.timestamp ?? null,
    pubdate: book.pubdate ?? null,
    lastModified: book.lastModified ?? null,
    comment: book.comment ?? null,
    publisher: book.publisher ?? null,
    preferredFormat: book.preferredFormat ?? null,
    rating: book.rating ?? null,
    uuid: book.uuid ?? null,
  }
}

function pageFromCore(page: CorePage): PaginatedBooks {
  return { ...page, items: page.items.map(bookFromCore) }
}

export async function listCalibreBooksPageByLastRead(
  libraryRootUri: string,
  sidecarRootUri: string,
  offset: number,
  limit: number,
  search?: string,
): Promise<PaginatedBooks> {
  const page = await catalogListBooksPageByLastRead(
    nativePath(libraryRootUri),
    nativePath(sidecarRootUri),
    offset,
    limit,
    search,
  )
  return pageFromCore(page)
}

export async function getCalibreBookDetail(
  libraryRootUri: string,
  bookId: number,
): Promise<BookDetail> {
  const book = await catalogGetBookDetail(nativePath(libraryRootUri), bookId)
  return bookFromCore(book)
}

function calibreQuery<Args extends unknown[], Result>(
  query: (root: string, ...args: Args) => Promise<Result>,
) {
  return async (libraryRootUri: string, ...args: Args) =>
    query(nativePath(libraryRootUri), ...args)
}

export const listCalibreBookSummaries = calibreQuery(catalogListBookSummaries)
export const listCalibreBookFormats = calibreQuery(catalogListBookFormats)
export const getCalibreBookFormat = calibreQuery(catalogGetBookFormat)

/** Keep native calls within the lifetime of the resolved iOS bookmark. */
export function withLibraryCatalog<T>(
  library: Library,
  operation: (context: CatalogContext) => Promise<T>,
): Promise<T> {
  return withLocalLibraryContentRoot(library, (contentRootUri) =>
    operation({
      configPath: appConfigPath,
      libraryId: library.id,
      sidecarRootPath: nativePath(librarySidecarRootUri(library)),
      contentRootPath: nativePath(contentRootUri),
    }),
  )
}

export async function listLibraryBooks(
  context: CatalogContext,
): Promise<CalibreBook[]> {
  return (await catalogListLibraryBooks(context)).map(bookFromCore)
}

export async function listLibraryBooksPageByLastRead(
  context: CatalogContext,
  offset: number,
  limit: number,
  search?: string,
): Promise<PaginatedBooks> {
  const page = await catalogListLibraryBooksPageByLastRead(
    context,
    offset,
    limit,
    search,
  )
  return pageFromCore(page)
}

export async function getLibraryBookDetail(
  context: CatalogContext,
  bookId: number,
): Promise<BookDetail> {
  const book = await catalogGetLibraryBookDetail(context, bookId)
  return bookFromCore(book)
}

export function getMyreaderBookContent(
  contentRootUri: string,
  sidecarRootUri: string,
  bookId: number,
  format: string,
): Promise<BookContent> {
  return catalogGetMyreaderBookContent(
    nativePath(sidecarRootUri),
    nativePath(contentRootUri),
    bookId,
    format,
  )
}

type ImportBookInput = Omit<
  ImportBookRequest,
  "sourceFilePath" | "recordedAtMs"
> & {
  sourceFileUri: string
}

function importRequest({
  sourceFileUri,
  ...input
}: ImportBookInput): ImportBookRequest {
  return {
    ...input,
    sourceFilePath: nativePath(sourceFileUri),
    recordedAtMs: Date.now(),
  }
}

export async function importLocalBook(
  context: CatalogContext,
  input: ImportBookInput,
): Promise<CalibreBook> {
  const book = await catalogImportLocalBook(context, importRequest(input))
  announceLocalSidecarWork(context.libraryId)
  return bookFromCore(book)
}

export async function importRemoteBook(
  context: CatalogContext,
  input: ImportBookInput,
): Promise<CalibreBook> {
  const book = await catalogStageRemoteBookImport(context, importRequest(input))
  const format = book.formats[0]
  if (format) {
    const importedFormat = await catalogGetLibraryBookFormat(
      context,
      book.id,
      format,
    )
    const state = importedFormat
      ? await contentGetFileState(
          context.sidecarRootPath,
          importedFormat.relativePath,
        )
      : undefined
    if (state) {
      cacheFileState(context.libraryId, fileStateFromCore(state))
    }
  }
  return bookFromCore(book)
}

export type UpdateLocalBookMetadataInput = Omit<
  UpdateBookMetadataRequest,
  "recordedAtMs"
>

export async function updateLocalBookMetadata(
  context: CatalogContext,
  input: UpdateLocalBookMetadataInput,
): Promise<CalibreBook> {
  const book = await catalogUpdateLocalBookMetadata(context, {
    ...input,
    recordedAtMs: Date.now(),
  })
  announceLocalSidecarWork(context.libraryId)
  return bookFromCore(book)
}

export async function deleteLocalBook(
  context: CatalogContext,
  bookId: number,
): Promise<void> {
  await catalogDeleteLocalBook(context, bookId, Date.now())
  announceLocalSidecarWork(context.libraryId)
}

export async function queryCatalogBooks(
  context: CatalogContext,
  request: ReturnType<typeof makeCatalogQuery>,
): Promise<PaginatedBooks> {
  const page = await catalogQueryBooks(context, {
    ...request,
    search: request.search ?? undefined,
    bookIds: request.bookIds ?? undefined,
    sortBy: request.sortBy ?? undefined,
    limit: request.limit ?? undefined,
  })
  return pageFromCore(page)
}
