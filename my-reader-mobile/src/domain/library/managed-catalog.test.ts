import type { Library } from "../types"
import { announceLocalSidecarWork } from "@/src/services/core/sync-events"
import {
  deleteBookFromLibrary,
  fetchCatalogNavigation,
  getAllBookFormats,
  getBookFormatPaths,
  importBookIntoLibrary,
  readBookDetailFromMetadata,
  refreshLibraryBookCount,
  resolveBookFileForRead,
  updateBookMetadataInLibrary,
} from "./catalog"

const mockBook = {
  id: 42,
  title: "Earthsea",
  readableFormats: ["EPUB"],
  formats: ["epub", "AZW"],
}
const mockFormat = { format: "epub", relativePath: "Books/Earthsea.epub" }
const mockDelete = jest.fn()
const mockUpdate = jest.fn()
const mockImport = jest.fn()
const mockDetail = jest.fn()
const library: Library = {
  id: "managed",
  name: "Archive",
  path: "file:///stale",
  libraryType: "myreader",
  bookCount: 1,
}
const context = {
  configPath: "/config.json",
  libraryId: "managed",
  sidecarRootPath: "/sidecar/managed",
  contentRootPath: "/relocated",
}

jest.mock("my-reader-core", () => ({
  catalogGetLibraryBookDetail: (...args: unknown[]) => mockDetail(...args),
  catalogGetLibraryBookFormat: async () => mockFormat,
  catalogListLibraryBookFormats: async () => [mockFormat],
  catalogListLibraryBookSummaries: async () => [mockBook],
  catalogNavigation: async () => ({
    tags: [{ name: "Fantasy", bookCount: 1 }],
  }),
  catalogRefreshBookCount: async () => 1,
  catalogImportLocalBook: (...args: unknown[]) => mockImport(...args),
  catalogUpdateLocalBookMetadata: (...args: unknown[]) => mockUpdate(...args),
  catalogDeleteLocalBook: (...args: unknown[]) => mockDelete(...args),
}))
jest.mock("@/src/services/core/app-config", () => ({
  appConfigPath: "/config.json",
}))
jest.mock("@/src/services/core/sync-events", () => ({
  announceLocalSidecarWork: jest.fn(),
}))
jest.mock("@/src/services/core/remote", () => ({}))
jest.mock("@/src/domain/sync/book-upload-store", () => ({}))
jest.mock("@/src/services/query/invalidate-table", () => ({}))
jest.mock("@/src/services/fs/library-paths", () => ({
  ensureLibrarySidecarDirectory: jest.fn(),
  librarySidecarRootUri: ({ id }: Library) => "file:///sidecar/" + id,
}))
jest.mock("@/src/services/fs/local-library-content", () => ({
  withLocalLibraryContentRoot: (
    _library: Library,
    action: (uri: string) => unknown,
  ) => action("file:///relocated"),
}))
jest.mock("expo-file-system", () => ({
  File: jest.fn((uri: string) => ({ uri, exists: true })),
}))

beforeEach(() => jest.clearAllMocks())

it("uses the resolved content root and managed sidecar without a Calibre metadata file", async () => {
  mockDetail.mockResolvedValue(mockBook)
  expect(await readBookDetailFromMetadata(library, 42)).toMatchObject({
    title: "Earthsea",
    series: null,
  })
  expect(mockDetail).toHaveBeenCalledWith(context, 42)
  expect(await getAllBookFormats(library)).toEqual({ "42": ["EPUB"] })
  expect(await getBookFormatPaths(library, 42)).toEqual([
    { format: "EPUB", relativePath: "Books/Earthsea.epub" },
  ])
  expect((await resolveBookFileForRead(library, 42, "EPUB")).uri).toBe(
    "file:///relocated/Books/Earthsea.epub",
  )
  expect(await fetchCatalogNavigation(library, [])).toMatchObject({
    tags: [{ name: "Fantasy", bookCount: 1 }],
  })
  expect(await refreshLibraryBookCount(library)).toBe(1)
  expect(announceLocalSidecarWork).not.toHaveBeenCalled()
})

it("keeps local import, edit and delete in one library and only signals successful writes", async () => {
  mockImport.mockResolvedValue(mockBook)
  const book = await importBookIntoLibrary(library, {
    sourceFileUri: "file:///inbox/a.epub",
    authors: ["Le Guin"],
    consumeSourceFile: false,
  })
  expect(mockImport).toHaveBeenCalledWith(
    context,
    expect.objectContaining({
      sourceFilePath: "/inbox/a.epub",
      consumeSourceFile: false,
    }),
  )
  const edit = {
    bookId: book.id,
    title: "A Wizard of Earthsea",
    authors: ["Le Guin"],
  }
  mockUpdate.mockResolvedValue({ ...mockBook, title: edit.title })
  expect((await updateBookMetadataInLibrary(library, edit)).title).toBe(
    edit.title,
  )
  expect(mockUpdate).toHaveBeenCalledWith(context, {
    ...edit,
    recordedAtMs: expect.any(Number),
  })
  mockDelete.mockRejectedValueOnce(new Error("locked"))
  await expect(deleteBookFromLibrary(library, book.id)).rejects.toThrow(
    "locked",
  )
  expect(announceLocalSidecarWork).toHaveBeenCalledTimes(2)
  await deleteBookFromLibrary(library, book.id)
  expect(mockDelete).toHaveBeenCalledWith(context, 42, expect.any(Number))
  expect(jest.mocked(announceLocalSidecarWork).mock.calls).toEqual([
    ["managed"],
    ["managed"],
    ["managed"],
  ])
})
