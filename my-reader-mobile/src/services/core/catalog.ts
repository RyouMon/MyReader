import { catalogQuery as makeCatalogQuery } from "@my-reader/tools/catalog-navigation"
import type {
  BookDetail,
  CalibreBook,
  PaginatedBooks,
} from "@my-reader/tools/types/book"
import type { Library } from "@my-reader/tools/types/library"
import {
  type BookFormat,
  type BookContent,
  type BookSummary,
  type BookEntry as CoreBookEntry,
  catalogNavigation,
  catalogQueryBooks,
  catalogDeleteLocalBook,
  catalogGetBookDetail,
  catalogGetBookFormat,
  catalogGetLibraryBookDetail,
  catalogGetLibraryBookFormat,
  catalogGetMyreaderBookContent,
  catalogImportLocalBook,
  catalogStageRemoteBookImport,
  catalogListBookFormats,
  catalogListBookSummaries,
  catalogListBooksPageByLastRead,
  catalogListLibraryBookFormats,
  catalogListLibraryBookSummaries,
  catalogListLibraryBooks,
  catalogListLibraryBooksPageByLastRead,
  catalogUpdateLocalBookMetadata,
  contentGetFileState,
} from "my-reader-core"
import { appConfigPath } from "./app-config"
import { announceLocalSidecarWork } from "./sync-events"
import { toNativeFilesystemPath } from "../fs/path"
import { cacheFileState } from "../query/invalidate-table"
import type { FileState } from "./content"

export type CalibreBookSummary = BookSummary

export type CalibreBookFormat = BookFormat

function nativePath(libraryRootUri: string): string {
  return toNativeFilesystemPath(libraryRootUri)
}

function bookFromCore(book: CoreBookEntry): CalibreBook {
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
  return { items: page.items.map(bookFromCore), total: page.total }
}

export async function getCalibreBookDetail(
  libraryRootUri: string,
  bookId: number,
): Promise<BookDetail> {
  const book = await catalogGetBookDetail(nativePath(libraryRootUri), bookId)
  return {
    ...bookFromCore(book),
    titleSort: book.titleSort,
    formatSizes: book.formatSizes,
    identifiers: book.identifiers,
  }
}

export async function listCalibreBookSummaries(
  libraryRootUri: string,
): Promise<CalibreBookSummary[]> {
  return catalogListBookSummaries(nativePath(libraryRootUri))
}

export async function listCalibreBookFormats(
  libraryRootUri: string,
  bookId: number,
): Promise<CalibreBookFormat[]> {
  return catalogListBookFormats(nativePath(libraryRootUri), bookId)
}

export async function getCalibreBookFormat(
  libraryRootUri: string,
  bookId: number,
  format: string,
): Promise<CalibreBookFormat | undefined> {
  return catalogGetBookFormat(nativePath(libraryRootUri), bookId, format)
}

type CatalogLibrary = Pick<Library, "id">

export async function listLibraryBooks(
  library: CatalogLibrary,
  contentRootUri: string,
  sidecarRootUri: string,
): Promise<CalibreBook[]> {
  return (
    await catalogListLibraryBooks(
      appConfigPath,
      library.id,
      nativePath(sidecarRootUri),
      nativePath(contentRootUri),
    )
  ).map(bookFromCore)
}

export async function listLibraryBooksPageByLastRead(
  library: CatalogLibrary,
  contentRootUri: string,
  sidecarRootUri: string,
  offset: number,
  limit: number,
  search?: string,
): Promise<PaginatedBooks> {
  const page = await catalogListLibraryBooksPageByLastRead(
    appConfigPath,
    library.id,
    nativePath(sidecarRootUri),
    nativePath(contentRootUri),
    offset,
    limit,
    search,
  )
  return { items: page.items.map(bookFromCore), total: page.total }
}

export async function getLibraryBookDetail(
  library: CatalogLibrary,
  contentRootUri: string,
  sidecarRootUri: string,
  bookId: number,
): Promise<BookDetail> {
  const book = await catalogGetLibraryBookDetail(
    appConfigPath,
    library.id,
    nativePath(sidecarRootUri),
    nativePath(contentRootUri),
    bookId,
  )
  return {
    ...bookFromCore(book),
    titleSort: book.titleSort,
    formatSizes: book.formatSizes,
    identifiers: book.identifiers,
  }
}

export function listLibraryBookSummaries(
  library: CatalogLibrary,
  contentRootUri: string,
  sidecarRootUri: string,
): Promise<CalibreBookSummary[]> {
  return catalogListLibraryBookSummaries(
    appConfigPath,
    library.id,
    nativePath(sidecarRootUri),
    nativePath(contentRootUri),
  )
}

export function listLibraryBookFormats(
  library: CatalogLibrary,
  contentRootUri: string,
  sidecarRootUri: string,
  bookId: number,
): Promise<CalibreBookFormat[]> {
  return catalogListLibraryBookFormats(
    appConfigPath,
    library.id,
    nativePath(sidecarRootUri),
    nativePath(contentRootUri),
    bookId,
  )
}

export function getLibraryBookFormat(
  library: CatalogLibrary,
  contentRootUri: string,
  sidecarRootUri: string,
  bookId: number,
  format: string,
): Promise<CalibreBookFormat | undefined> {
  return catalogGetLibraryBookFormat(
    appConfigPath,
    library.id,
    nativePath(sidecarRootUri),
    nativePath(contentRootUri),
    bookId,
    format,
  )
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

export async function importLocalBook(
  library: CatalogLibrary,
  contentRootUri: string,
  sidecarRootUri: string,
  input: {
    sourceFileUri: string
    sourceFileName?: string
    title?: string
    authors: string[]
    consumeSourceFile: boolean
  },
): Promise<CalibreBook> {
  const book = await catalogImportLocalBook(
    appConfigPath,
    library.id,
    nativePath(sidecarRootUri),
    nativePath(contentRootUri),
    {
      sourceFilePath: nativePath(input.sourceFileUri),
      sourceFileName: input.sourceFileName,
      title: input.title,
      authors: input.authors,
      recordedAtMs: Date.now(),
      consumeSourceFile: input.consumeSourceFile,
    },
  )
  announceLocalSidecarWork(library.id)
  return bookFromCore(book)
}

export async function importRemoteBook(
  library: CatalogLibrary,
  contentRootUri: string,
  sidecarRootUri: string,
  input: {
    sourceFileUri: string
    sourceFileName?: string
    title?: string
    authors: string[]
    consumeSourceFile: boolean
  },
): Promise<CalibreBook> {
  const book = await catalogStageRemoteBookImport(
    appConfigPath,
    library.id,
    nativePath(sidecarRootUri),
    nativePath(contentRootUri),
    {
      sourceFilePath: nativePath(input.sourceFileUri),
      sourceFileName: input.sourceFileName,
      title: input.title,
      authors: input.authors,
      recordedAtMs: Date.now(),
      consumeSourceFile: input.consumeSourceFile,
    },
  )
  const format = book.formats[0]
  if (format) {
    const importedFormat = await catalogGetLibraryBookFormat(
      appConfigPath,
      library.id,
      nativePath(sidecarRootUri),
      nativePath(contentRootUri),
      book.id,
      format,
    )
    const state = importedFormat
      ? await contentGetFileState(
          nativePath(sidecarRootUri),
          importedFormat.relativePath,
        )
      : undefined
    if (state) {
      const cachedState: FileState = {
        ...state,
        localSha256: state.localSha256 ?? null,
        localSize: state.localSize ?? null,
        localMtime: state.localMtime ?? null,
      }
      cacheFileState(library.id, cachedState)
    }
  }
  return bookFromCore(book)
}

export type UpdateLocalBookMetadataInput = {
  bookId: number
  title: string
  authors: string[]
  comment?: string
  tags?: string[]
  series?: string
  seriesIndex?: number
  publisher?: string
}

export async function updateLocalBookMetadata(
  library: CatalogLibrary,
  contentRootUri: string,
  sidecarRootUri: string,
  input: UpdateLocalBookMetadataInput,
): Promise<CalibreBook> {
  const book = await catalogUpdateLocalBookMetadata(
    appConfigPath,
    library.id,
    nativePath(sidecarRootUri),
    nativePath(contentRootUri),
    {
      bookId: input.bookId,
      title: input.title,
      authors: input.authors,
      comment: input.comment,
      tags: input.tags,
      series: input.series,
      seriesIndex: input.seriesIndex,
      publisher: input.publisher,
      recordedAtMs: Date.now(),
    },
  )
  announceLocalSidecarWork(library.id)
  return bookFromCore(book)
}

export async function deleteLocalBook(
  library: CatalogLibrary,
  contentRootUri: string,
  sidecarRootUri: string,
  bookId: number,
): Promise<void> {
  await catalogDeleteLocalBook(
    appConfigPath,
    library.id,
    nativePath(sidecarRootUri),
    nativePath(contentRootUri),
    bookId,
    Date.now(),
  )
  announceLocalSidecarWork(library.id)
}

export function getCatalogNavigation(
  library: CatalogLibrary,
  contentRootUri: string,
  sidecarRootUri: string,
) {
  return catalogNavigation(
    appConfigPath,
    library.id,
    nativePath(sidecarRootUri),
    nativePath(contentRootUri),
  )
}

export async function queryCatalogBooks(
  library: CatalogLibrary,
  contentRootUri: string,
  sidecarRootUri: string,
  request: ReturnType<typeof makeCatalogQuery>,
): Promise<PaginatedBooks> {
  const page = await catalogQueryBooks(
    appConfigPath,
    library.id,
    nativePath(sidecarRootUri),
    nativePath(contentRootUri),
    {
      ...request,
      search: request.search ?? undefined,
      bookIds: request.bookIds ?? undefined,
      sortBy: request.sortBy ?? undefined,
      limit: request.limit ?? undefined,
    },
  )
  return { total: page.total, items: page.items.map(bookFromCore) }
}
