import { cancel, enqueue } from "./download-store"
import {
  downloadContextFile,
  openDownloadContextForLibrary,
} from "./download-service"
import {
  cancelDownloadTask,
  claimDownloadTasks,
  enqueueDownloadTask,
  listDownloadTasks,
  type CoreDownloadTask,
} from "@/src/services/core/downloads"
import { cancelNativeDownload } from "@/src/services/download/native"
import { resolveSyncTarget } from "../sync/resolve"
import type { SyncTargetContext } from "../sync/context"

jest.mock("@/src/store/app-store", () => ({
  useAppStore: {
    getState: () => ({ libraries: [{ id: "library" }], dataSources: [] }),
  },
}))
jest.mock("@/src/services/core/downloads", () => ({
  findActiveDownloadTask: jest.fn(),
  enqueueDownloadTask: jest.fn(),
  claimDownloadTasks: jest.fn(() => []),
  listDownloadTasks: jest.fn(),
  cancelDownloadTask: jest.fn(),
  completeDownloadTask: jest.fn(),
}))
jest.mock("@/src/services/download/native", () => ({
  cancelNativeDownload: jest.fn(),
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
}))

function queue(path: string) {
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
  return enqueue(input)
}

describe("download startup", () => {
  beforeEach(() => jest.clearAllMocks())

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
