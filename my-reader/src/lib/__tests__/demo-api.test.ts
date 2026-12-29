import { afterEach, describe, expect, it, vi } from "vitest"
import { createDemoCommands, demoCommands } from "../demo-api"
import { commands } from "../tauri-specta"

const DEFAULT_LIBRARY_ID = "demo-library"

afterEach(async () => {
  await demoCommands.switchLibrary(DEFAULT_LIBRARY_ID)
})

it("never invokes a native command when a demo implementation is missing", async () => {
  const downloadAppUpdate = vi.fn()
  const demo = createDemoCommands({ ...commands, downloadAppUpdate })
  await expect(demo.downloadAppUpdate()).rejects.toThrow("downloadAppUpdate")
  expect(downloadAppUpdate).not.toHaveBeenCalled()
})

it("can browse a demo facet and filter the result before pagination", async () => {
  const demo = createDemoCommands(commands)
  const navigation = await demo.getCatalogNavigation(DEFAULT_LIBRARY_ID)
  if (navigation.status !== "ok") throw navigation.error
  const series = navigation.data.series[0]!
  const bookId = series.covers[0]!.id
  const query = {
    authors: [],
    tags: [],
    series: [series.name],
    bookIds: [bookId],
    offset: 0,
    limit: 1,
  }
  await expect(
    demo.queryCatalogBooks(DEFAULT_LIBRARY_ID, query),
  ).resolves.toMatchObject({
    status: "ok",
    data: { total: 1, items: [{ id: bookId }] },
  })
  await expect(
    demo.queryCatalogBooks(DEFAULT_LIBRARY_ID, { ...query, tags: ["missing"] }),
  ).resolves.toEqual({ status: "ok", data: { total: 0, items: [] } })
  await expect(
    demo.queryCatalogBooks(DEFAULT_LIBRARY_ID, { ...query, offset: 1 }),
  ).resolves.toEqual({
    status: "ok",
    data: { total: 1, items: [] },
  })
})

describe("demo bookmark commands", () => {
  it("should resolve null library id through the active library for every operation", async () => {
    const activeLibraryId = "demo-bookmark-library"
    const bookId = 99_991
    const locatorKey = "demo-bookmark-key"
    await demoCommands.switchLibrary(activeLibraryId)

    const added = await demoCommands.addReaderBookmark(
      null,
      bookId,
      "epub",
      locatorKey,
      {
        href: "chapter.xhtml",
        type: "application/xhtml+xml",
        locations: { progression: 0.5 },
      },
    )
    expect(added.data.libraryId).toBe(activeLibraryId)

    const listed = await demoCommands.listReaderBookmarks(null, bookId, "EPUB")
    expect(listed.data).toHaveLength(1)
    expect(listed.data[0]?.id).toBe(added.data.id)

    await demoCommands.deleteReaderBookmark(null, bookId, "EPUB", locatorKey)
    const afterDelete = await demoCommands.listReaderBookmarks(
      null,
      bookId,
      "EPUB",
    )
    expect(afterDelete.data).toEqual([])
  })
})
