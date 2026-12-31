import { cancel, enqueue } from "./download-store"
import type { DataSource, Library } from "../types"
import {
  downloadContextFile,
  finalizeRecoveredDownload,
  openDownloadContextForLibrary,
} from "./download-service"
import {
  cancelDownloadTask,
  claimDownloadTasks,
  enqueueDownloadTask,
  findActiveDownloadTask,
  completeDownloadTask,
  reportDownloadTaskProgress,
  failDownloadTask,
  listDownloadTasks,
  type CoreDownloadTask,
} from "@/src/services/core/downloads"
import {
  cancelNativeDownload,
  hasPendingNativeDownloadStop,
  retryNativeDownloadStop,
  completeNativeDownload,
  recoverNativeDownloads,
  type RecoveredNativeDownload,
} from "@/src/services/download/native"
import { resolveSyncTarget } from "../sync/resolve"
import type { SyncTargetContext } from "../sync/context"

const library: Library = {
  id: "library",
  path: "file:///cache/library",
  name: "Library",
  bookCount: 1,
  sourceType: "onedrive",
  sourcePath: "/Books",
  dataSourceId: "source",
}
const source: DataSource = {
  id: "source",
  name: "OneDrive",
  type: "onedrive",
  enabled: true,
  clientId: "client",
  hasRefreshToken: true,
  rootPath: "root",
}
let mockLibraries: Library[]
let mockSources: DataSource[]
jest.mock("@/src/store/app-store", () => ({
  useAppStore: {
    getState: () => ({ libraries: mockLibraries, dataSources: mockSources }),
  },
}))
jest.mock("@/src/services/core/downloads", () => ({
  findActiveDownloadTask: jest.fn(),
  enqueueDownloadTask: jest.fn(),
  claimDownloadTasks: jest.fn(() => []),
  listDownloadTasks: jest.fn(() => []),
  cancelDownloadTask: jest.fn(),
  completeDownloadTask: jest.fn(),
  releaseDownloadTask: jest.fn(),
  claimDownloadTask: jest.fn(),
  reportDownloadTaskProgress: jest.fn(),
  markDownloadTaskStarted: jest.fn(),
  failDownloadTask: jest.fn(),
}))
jest.mock("@/src/services/download/native", () => ({
  cancelNativeDownload: jest.fn(),
  hasPendingNativeDownloadStop: jest.fn(),
  retryNativeDownloadStop: jest.fn(),
  completeNativeDownload: jest.fn(),
  recoverNativeDownloads: jest.fn(async () => []),
}))
jest.mock("../notifications/download-notifications", () => ({
  notifyDownloadState: jest.fn(),
}))
jest.mock("../sync/resolve", () => ({
  resolveSyncTarget: jest.fn(),
  isRemoteBackend: () => true,
}))
jest.mock("./download-service", () => ({
  openDownloadContextForLibrary: jest.fn(),
  downloadContextFile: jest.fn(),
  finalizeRecoveredDownload: jest.fn(),
}))

function queue(path: string, start = enqueue) {
  const input = { libraryId: "library", relativePath: path, label: "Book" }
  jest.mocked(enqueueDownloadTask).mockImplementation(({ id }) => {
    const task: CoreDownloadTask = {
      ...input,
      id,
      bookId: null,
      format: null,
      progress: 0,
      error: null,
      status: "queued",
    }
    jest
      .mocked(claimDownloadTasks)
      .mockReturnValueOnce([{ ...task, status: "starting" }])
    jest
      .mocked(listDownloadTasks)
      .mockReturnValue([{ ...task, status: "cancelled" }])
    return { inserted: true, task }
  })
  return start(input)
}

describe("download startup", () => {
  beforeEach(() => {
    jest.clearAllMocks()
    mockLibraries = [library]
    mockSources = [source]
  })

  it.each([
    ["removed library", [], [source]],
    ["removed source", [library], []],
    ["different root", [library], [{ ...source, rootPath: "/elsewhere" }]],
    ["moved cache", [{ ...library, path: "file:///other" }], [source]],
    ["moved source", [{ ...library, sourcePath: "/other" }], [source]],
  ] as const)("drops credentials for a %s before starting I/O", async (name, libraries, sources) => {
    let finish!: (context: SyncTargetContext) => void
    const access = new Promise<SyncTargetContext>((resolve) => {
      finish = resolve
    })
    jest.mocked(openDownloadContextForLibrary).mockReturnValueOnce(access)
    const id = await queue(name + ".epub")
    mockLibraries = [...libraries]
    mockSources = [...sources]
    finish({} as SyncTargetContext)
    await access
    expect(downloadContextFile).not.toHaveBeenCalled()
    expect(cancelDownloadTask).toHaveBeenCalledWith(id)
  })

  it("rejects a removed library before persisting a new task", async () => {
    await expect(
      enqueue({
        libraryId: "removed",
        relativePath: "book.epub",
        label: "Book",
      }),
    ).rejects.toThrow("Library not found: removed")
    expect(enqueueDownloadTask).not.toHaveBeenCalled()
    expect(openDownloadContextForLibrary).not.toHaveBeenCalled()
  })

  it("opens the actual transfer without probing a synthetic root path", async () => {
    const statRemoteFile = jest.fn()
    const context = {
      backend: { kind: "gdrive", statRemoteFile },
    } as unknown as SyncTargetContext
    jest.mocked(resolveSyncTarget).mockResolvedValue(context)
    jest.mocked(openDownloadContextForLibrary).mockResolvedValue(context)
    const id = await queue("book.epub")
    expect(statRemoteFile).not.toHaveBeenCalled()
    expect(downloadContextFile).toHaveBeenCalledWith(
      context,
      "book.epub",
      expect.any(Function),
      expect.objectContaining({ taskId: id }),
      undefined,
    )
  })

  it("does not start the native transfer when cancelled while obtaining access", async () => {
    let finish!: (context: SyncTargetContext) => void
    const access = new Promise<SyncTargetContext>((resolve) => {
      finish = resolve
    })
    jest.mocked(openDownloadContextForLibrary).mockReturnValue(access)
    const id = await queue("pending.epub")
    cancel(id)
    finish({} as SyncTargetContext)
    await access
    expect(cancelDownloadTask).toHaveBeenCalledWith(id)
    expect(cancelNativeDownload).toHaveBeenCalledWith(id)
    expect(downloadContextFile).not.toHaveBeenCalled()
  })
})

function pending<T>() {
  let finish!: (value: T) => void
  const promise = new Promise<T>((resolve) => {
    finish = resolve
  })
  return { promise, finish }
}

describe("download lifecycle during library removal", () => {
  let store: typeof import("./download-store")
  const input = {
    libraryId: library.id,
    relativePath: "book.epub",
    label: "Book",
  }
  const context = {} as SyncTargetContext
  const outcome = { size: 4, mtimeMs: 1, sha256: null }

  beforeEach(() => {
    jest.clearAllMocks()
    mockLibraries = [library]
    mockSources = [source]
    jest.mocked(findActiveDownloadTask).mockReset()
    jest.mocked(enqueueDownloadTask).mockReset()
    jest.mocked(openDownloadContextForLibrary).mockResolvedValue(context)
    jest.mocked(downloadContextFile).mockResolvedValue(outcome)
    jest.mocked(finalizeRecoveredDownload).mockResolvedValue(outcome)
    jest.mocked(listDownloadTasks).mockReturnValue([])
    jest.isolateModules(() => {
      store = jest.requireActual("./download-store")
    })
  })

  it("blocks new work while removing, then ignores stale credentials even on a same-ID retry", async () => {
    const access = pending<SyncTargetContext>()
    jest
      .mocked(openDownloadContextForLibrary)
      .mockReturnValueOnce(access.promise)
    const id = await queue(input.relativePath, store.enqueue)
    const result = pending<void>()
    const removal = store.withLibraryDownloadsStopped(
      library.id,
      () => result.promise,
    )
    await expect(store.enqueue(input)).rejects.toThrow()
    expect(cancelDownloadTask).toHaveBeenCalledWith(id)
    expect(enqueueDownloadTask).toHaveBeenCalledTimes(1)
    result.finish()
    await removal
    expect(await queue(input.relativePath, store.enqueue)).toBe(id)
    access.finish(context)
    await access.promise
    expect(downloadContextFile).toHaveBeenCalledTimes(1)
    expect(completeDownloadTask).toHaveBeenCalledTimes(1)
  })

  it("awaits native cancellation and pending file operations, and unblocks on removal failure", async () => {
    const stopped = pending<void>()
    const file = pending<typeof outcome>()
    jest.mocked(cancelNativeDownload).mockReturnValueOnce(stopped.promise)
    jest.mocked(downloadContextFile).mockReturnValueOnce(file.promise)
    const id = await queue(input.relativePath, store.enqueue)
    const remove = jest.fn().mockRejectedValue(new Error("container busy"))
    const removal = store.withLibraryDownloadsStopped(library.id, remove)
    expect(cancelNativeDownload).toHaveBeenCalledWith(id)
    expect(remove).not.toHaveBeenCalled()
    stopped.finish()
    await stopped.promise
    expect(remove).not.toHaveBeenCalled()
    file.finish(outcome)
    await expect(removal).rejects.toThrow("container busy")
    expect(completeDownloadTask).not.toHaveBeenCalled()
    expect(await queue(input.relativePath, store.enqueue)).toBe(id)
  })

  it("blocks deletion and same-ID retries until a failed native stop succeeds", async () => {
    const remove = jest.fn(async () => {})
    const id = await queue(input.relativePath, store.enqueue)
    jest
      .mocked(cancelNativeDownload)
      .mockRejectedValueOnce(new Error("stop failed"))
    await expect(
      store.withLibraryDownloadsStopped(library.id, remove),
    ).rejects.toThrow("stop failed")
    jest.mocked(hasPendingNativeDownloadStop).mockReturnValueOnce(true)
    store.dismissTasksForPath(library.id, input.relativePath)
    expect(hasPendingNativeDownloadStop).toHaveBeenCalledWith(id)
    jest
      .mocked(retryNativeDownloadStop)
      .mockImplementationOnce(() => Promise.reject(new Error("still writing")))
    await expect(
      store.withLibraryDownloadsStopped(library.id, remove),
    ).rejects.toThrow("still writing")
    expect(remove).not.toHaveBeenCalled()
    const stop = pending<void>()
    jest.mocked(retryNativeDownloadStop).mockReturnValueOnce(stop.promise)
    const retry = queue(input.relativePath, store.enqueue)
    expect(enqueueDownloadTask).toHaveBeenCalledTimes(1)
    stop.finish()
    expect(await retry).toBe(id)
    expect(enqueueDownloadTask).toHaveBeenCalledTimes(2)
  })

  function recover(state: RecoveredNativeDownload["state"]) {
    const task: CoreDownloadTask = {
      ...input,
      id: "existing",
      bookId: null,
      format: null,
      progress: 0.5,
      error: null,
      status: "downloading",
    }
    const bind = jest.fn<void, Parameters<RecoveredNativeDownload["bind"]>>()
    const stop = jest.fn(async () => {})
    jest.mocked(recoverNativeDownloads).mockResolvedValueOnce([
      {
        id: task.id,
        metadata: { source: "myreader", ...input },
        state,
        bytesDownloaded: 2,
        bytesTotal: 4,
        bind,
        stop,
      },
    ])
    jest
      .mocked(enqueueDownloadTask)
      .mockReturnValueOnce({ inserted: true, task })
    jest.mocked(findActiveDownloadTask).mockReturnValueOnce(task)
    jest
      .mocked(listDownloadTasks)
      .mockReturnValue([{ ...task, status: "cancelled" }])
    return { bind, stop }
  }

  it("stops a surviving native task when removing before any download hook mounted", async () => {
    const { bind, stop } = recover("DOWNLOADING")
    const remove = jest.fn(async () => {})
    await store.withLibraryDownloadsStopped(library.id, remove)
    expect(stop).toHaveBeenCalledTimes(1)
    expect(bind).not.toHaveBeenCalled()
    expect(enqueueDownloadTask).not.toHaveBeenCalled()
    expect(remove).toHaveBeenCalledTimes(1)
  })

  it("keeps the container on stop failure and rechecks native writers on retry", async () => {
    const first = recover("DOWNLOADING")
    first.stop.mockRejectedValueOnce(new Error("stop failed"))
    await store.enqueue(input)
    const remove = jest.fn(async () => {})
    await expect(
      store.withLibraryDownloadsStopped(library.id, remove),
    ).rejects.toThrow("stop failed")
    expect(remove).not.toHaveBeenCalled()
    const retry = recover("DOWNLOADING")
    await store.withLibraryDownloadsStopped(library.id, remove)
    expect(retry.stop).toHaveBeenCalledTimes(1)
    expect(remove).toHaveBeenCalledTimes(1)
  })

  it("cancels a pending WebDAV transfer when a replacement keeps the source ID but changes its endpoint", async () => {
    const server: DataSource = {
      id: source.id,
      type: "webdav",
      name: "WebDAV",
      enabled: true,
      endpoint: "https://one.example",
      username: "reader",
      hasPassword: true,
    }
    mockLibraries = [{ ...library, sourceType: "webdav" }]
    mockSources = [server]
    const access = pending<SyncTargetContext>()
    jest
      .mocked(openDownloadContextForLibrary)
      .mockReturnValueOnce(access.promise)
    const id = await queue(input.relativePath, store.enqueue)
    mockSources = [{ ...server, endpoint: "https://two.example" }]
    access.finish(context)
    await access.promise
    expect(cancelDownloadTask).toHaveBeenCalledWith(id)
    expect(downloadContextFile).not.toHaveBeenCalled()
  })

  it("ignores progress, completion and failure from a stopped recovered task", async () => {
    const { bind, stop } = recover("DOWNLOADING")
    await store.enqueue(input)
    const handlers = bind.mock.calls[0]![0]
    await store.withLibraryDownloadsStopped(library.id, async () => {})
    expect(stop).toHaveBeenCalledTimes(1)
    jest.mocked(reportDownloadTaskProgress).mockClear()
    handlers.onProgress?.(3, 4)
    handlers.onDone?.(4, 4)
    handlers.onError?.("late error", 500)
    expect(reportDownloadTaskProgress).not.toHaveBeenCalled()
    expect(openDownloadContextForLibrary).not.toHaveBeenCalled()
    expect(failDownloadTask).not.toHaveBeenCalled()
  })

  it("does not replay a completed background download when removal interrupts its access lookup", async () => {
    const access = pending<SyncTargetContext>()
    jest
      .mocked(openDownloadContextForLibrary)
      .mockReturnValueOnce(access.promise)
    recover("DONE")
    await store.enqueue(input)
    await store.withLibraryDownloadsStopped(library.id, async () => {})
    access.finish(context)
    await access.promise
    expect(finalizeRecoveredDownload).not.toHaveBeenCalled()
    expect(completeDownloadTask).not.toHaveBeenCalled()
  })

  it("commits a recovered DONE task once even when a callback repeats completion", async () => {
    const { bind, stop } = recover("DONE")
    await store.enqueue(input)
    bind.mock.calls[0]![0].onDone?.(4, 4)
    expect(finalizeRecoveredDownload).toHaveBeenCalledTimes(1)
    expect(completeNativeDownload).toHaveBeenCalledWith("existing")
    expect(stop).not.toHaveBeenCalled()
  })
})
