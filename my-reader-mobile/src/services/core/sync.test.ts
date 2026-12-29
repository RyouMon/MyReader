jest.mock("my-reader-core", () => ({
  CoreFfiError: jest.requireActual(
    "../../../modules/my-reader-core/src/generated/my_reader_core_ffi",
  ).CoreFfiError,
  syncRunLibrary: jest.fn(),
  syncRequest: jest.fn(),
  syncFail: jest.fn(),
}))

import {
  CoreFfiError,
  syncRunLibrary,
  syncRequest,
  syncFail,
} from "my-reader-core"
import { DataIntegrityError } from "@/src/errors"
import { classifySyncFailure } from "@/src/domain/sync/failure"

import {
  syncLibraryData,
  requestCoordinatedSync,
  failCoordinatedSync,
} from "./sync"

const localAccess = {
  configPath: "/app/config.json",
  libraryRootPath: "/library",
  libraryId: "library-1",
}
describe("core sync adapter", () => {
  it("keeps named scheduler inputs in native order and normalizes absent decisions", async () => {
    const transition = { schedules: [], cancelTimersFor: [] }
    jest.mocked(syncRequest).mockReturnValue(transition)
    const result = requestCoordinatedSync({
      coordinatorId: "owner",
      libraryId: "library",
      mode: "push_only",
      reason: "changed",
      timing: "immediate",
      nowMs: 123,
    })
    expect(syncRequest).toHaveBeenCalledWith(
      "owner",
      "library",
      "push_only",
      "changed",
      "immediate",
      123,
    )
    expect(result).toEqual({ ...transition, execution: null, retry: null })

    const execution = {
      libraryId: "library",
      mode: "full" as const,
      reasons: ["changed"],
    }
    const retry = { retryCount: 2, nextRetryAt: 999 }
    jest.mocked(syncFail).mockResolvedValue({ ...transition, retry })
    await expect(
      failCoordinatedSync({
        coordinatorId: "owner",
        sidecarRootPath: "/sidecar",
        execution,
        failureKind: "connectivity",
        reason: "offline",
        nowMs: 321,
        randomFraction: 0.4,
      }),
    ).resolves.toEqual({ ...transition, retry, execution: null })
    expect(syncFail).toHaveBeenCalledWith(
      "owner",
      "/sidecar",
      execution,
      "connectivity",
      "offline",
      321,
      0.4,
    )
  })

  it("should preserve data integrity error when native library sync rejects", async () => {
    const error = new CoreFfiError.DataIntegrity(
      "Remote object change.am is corrupt",
    )
    jest.mocked(syncRunLibrary).mockRejectedValue(error)

    await expect(
      syncLibraryData({
        taskId: "task-1",
        access: localAccess,
        sidecarRootPath: "/sidecar",
        nowMs: 100,
        scope: "all",
        forceCalibre: false,
        mode: "full",
      }),
    ).rejects.toEqual(new DataIntegrityError(error.message, { cause: error }))
  })

  it("should pass an explicit full sync contract when library data is synced", async () => {
    jest.mocked(syncRunLibrary).mockResolvedValue({
      libraryId: "library-1",
      libraryName: "Library",
      durationMs: 20,
      error: undefined,
      failureKind: undefined,
      calibre: {
        skipped: false,
        skipReason: undefined,
        changed: true,
        library: {
          id: "library-1",
          name: "Library",
          path: "file:///library",
          libraryType: "calibre",
          bookCount: 2,
          metadataUri: "file:///library/metadata.db",
        },
        error: undefined,
      },
      myreader: {
        skipped: false,
        skipReason: undefined,
        mode: "full",
        pushed: 1,
        pulled: 2,
        error: undefined,
        failureKind: undefined,
      },
    })

    await syncLibraryData({
      taskId: "task-1",
      access: localAccess,
      sidecarRootPath: "/sidecar",
      nowMs: 100,
      scope: "all",
      forceCalibre: false,
      mode: "full",
    })

    expect(syncRunLibrary).toHaveBeenCalledWith(
      "task-1",
      localAccess,
      "/sidecar",
      100,
      "all",
      false,
      "full",
    )
  })

  it("should retain credential failures raised before a sync report exists", async () => {
    const nativeError = new CoreFfiError.Credential("network unavailable")
    jest.mocked(syncRunLibrary).mockRejectedValue(nativeError)

    const error: unknown = await syncLibraryData({
      taskId: "task-credential",
      access: localAccess,
      sidecarRootPath: "/sidecar",
      nowMs: 100,
      scope: "all",
      forceCalibre: false,
      mode: "full",
    }).catch((error: unknown) => error)

    expect(classifySyncFailure(error)).toBe("credential")
    expect((error as Error).cause).toBe(nativeError)
  })
})
