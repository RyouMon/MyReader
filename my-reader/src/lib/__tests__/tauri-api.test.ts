import { type Channel, invoke } from "@tauri-apps/api/core"
import { mockIPC } from "@tauri-apps/api/mocks"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { api, formatApiError } from "../tauri-api"
import { subscribe } from "../tauri-events"
import type { LlmStreamEventDto } from "../tauri-specta"

vi.mock("@tauri-apps/api/core", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tauri-apps/api/core")>()),
  invoke: vi.fn(),
}))

describe("generated command facade", () => {
  beforeEach(() => vi.mocked(invoke).mockReset())

  it("rejects unsafe numbers before invoking Rust and before exposing nested results", async () => {
    await expect(
      api.getBookDetail("library", Number.MIN_SAFE_INTEGER - 1),
    ).rejects.toThrow(RangeError)
    expect(invoke).not.toHaveBeenCalled()
    vi.mocked(invoke).mockResolvedValueOnce({
      formats: [{ sizeBytes: Number.MAX_SAFE_INTEGER + 1 }],
    })
    await expect(api.getBookDetail("library", 1)).rejects.toThrow(
      /sizeBytes.*safe integer/,
    )
  })

  it("preserves safe boundary IDs, fractions and opaque native objects", async () => {
    const signal = Object.assign(new AbortController().signal, {
      nativeId: Number.MAX_SAFE_INTEGER + 1,
    })
    const value = { id: Number.MAX_SAFE_INTEGER, seriesIndex: 1.25, signal }
    vi.mocked(invoke).mockResolvedValueOnce(value)
    await expect(api.getBookDetail("library", value.id)).resolves.toBe(value)
  })

  it("drops unsafe event payloads without interrupting later notifications", () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {})
    const onPayload = vi.fn()
    try {
      const stop = subscribe<{ bookId: number }>(
        {
          listen: async (callback) => {
            for (const bookId of [Number.MAX_SAFE_INTEGER + 1, 42]) {
              callback({ id: 1, event: "progress", payload: { bookId } })
            }
            return () => undefined
          },
        },
        onPayload,
      )
      stop()
      expect(onPayload).toHaveBeenCalledExactlyOnceWith({ bookId: 42 })
      expect(log).toHaveBeenCalledWith(
        expect.any(String),
        expect.any(RangeError),
      )
    } finally {
      log.mockRestore()
    }
  })

  it("unwraps ordinary results and keeps raw cancellation booleans", async () => {
    vi.mocked(invoke)
      .mockResolvedValueOnce("library")
      .mockResolvedValueOnce(false)
    await expect(api.getActiveLibraryId()).resolves.toBe("library")
    await expect(api.cancelTtsSynthesis("request")).resolves.toBe(false)
  })

  it("preserves the structured failure and forwards command arguments", async () => {
    const cause = { kind: "Database", message: "disk I/O error" }
    vi.mocked(invoke).mockRejectedValueOnce(cause)
    await expect(api.getBookDetail("library", 17)).rejects.toMatchObject({
      ...cause,
      cause,
    })
    expect(vi.mocked(invoke).mock.calls[0]?.slice(0, 2)).toEqual([
      "get_book_detail",
      { libraryId: "library", bookId: 17 },
    ])
  })

  it("keeps diagnostics when IPC rejects before entering a command", async () => {
    vi.mocked(invoke).mockRejectedValueOnce("invalid command arguments")
    await expect(api.getActiveLibraryId()).rejects.toThrow(
      "invalid command arguments",
    )
  })
})

describe("formatApiError", () => {
  it("should preserve the error kind and message when a Tauri command fails", () => {
    const error = new Error("DATABASE_ERROR: disk I/O error")
    ;(error as Error & { kind: string }).kind = "Database"

    expect(formatApiError(error)).toBe(
      "Database: DATABASE_ERROR: disk I/O error",
    )
  })
})

it("preserves native analysis errors while suppressing progress after cancellation", async () => {
  mockIPC(() => undefined)
  const cause = { kind: "Config", message: "NARRATION_CANCELLED" }
  vi.mocked(invoke)
    .mockReset()
    .mockRejectedValueOnce(cause)
    .mockResolvedValueOnce(true)
  const controller = new AbortController()
  const onProgress = vi.fn()
  const result = api.analyzeBookNarration(
    "library",
    [],
    controller.signal,
    onProgress,
  )
  const channel = (
    vi.mocked(invoke).mock.calls[0]![1] as {
      onProgress: Channel<LlmStreamEventDto>
    }
  ).onProgress
  channel.onmessage({ kind: "started" })
  controller.abort()
  channel.onmessage({ kind: "text", delta: "late" })
  await expect(result).rejects.toMatchObject({ ...cause, cause })
  expect(onProgress).toHaveBeenCalledExactlyOnceWith({ kind: "started" })
})

it("keeps draft progress request-scoped and detaches it after the command settles", async () => {
  mockIPC(() => undefined)
  vi.mocked(invoke).mockReset()
  let finish!: (value: unknown[]) => void
  vi.mocked(invoke).mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve
      }),
  )
  const onProgress = vi.fn()
  const request = {
    book: { bookId: 1, title: "Book", authors: [], language: "zh" },
    input: { kind: "prompt" as const, prompt: "Cast" },
  }
  const result = api.draftBookCharacters("library", request, onProgress)
  const channel = (
    vi.mocked(invoke).mock.calls[0]![1] as {
      onProgress: Channel<LlmStreamEventDto>
    }
  ).onProgress
  expect(vi.mocked(invoke).mock.calls[0]![0]).toBe("draft_book_characters")
  channel.onmessage({ kind: "text", delta: "林岚" })
  expect(onProgress).toHaveBeenCalledExactlyOnceWith({
    kind: "text",
    delta: "林岚",
  })
  finish([])
  await expect(result).resolves.toEqual([])
  channel.onmessage({ kind: "text", delta: "late" })
  expect(onProgress).toHaveBeenCalledOnce()
})

it("cancels the matching native draft and ignores progress after cancellation", async () => {
  mockIPC(() => undefined)
  vi.mocked(invoke).mockReset()
  let reject!: (error: unknown) => void
  vi.mocked(invoke).mockImplementationOnce(
    () =>
      new Promise((_resolve, fail) => {
        reject = fail
      }),
  )
  vi.mocked(invoke).mockResolvedValueOnce(true)
  const controller = new AbortController()
  const onProgress = vi.fn()
  const request = {
    book: { bookId: 1, title: "Book", authors: [], language: "zh" },
    input: { kind: "prompt" as const, prompt: "Cast" },
  }
  const result = api.draftBookCharacters(
    "library",
    request,
    onProgress,
    controller.signal,
  )
  const { requestId, onProgress: channel } = vi.mocked(invoke).mock
    .calls[0]![1] as {
    requestId: string
    onProgress: Channel<LlmStreamEventDto>
  }
  controller.abort()
  expect(vi.mocked(invoke).mock.calls.slice(-1)[0]?.slice(0, 2)).toEqual([
    "cancel_tts_synthesis",
    { requestId },
  ])
  channel.onmessage({ kind: "text", delta: "late" })
  expect(onProgress).not.toHaveBeenCalled()
  reject({ kind: "Config", message: "NARRATION_CANCELLED" })
  await expect(result).rejects.toMatchObject({ name: "AbortError" })
  vi.mocked(invoke).mockClear()
  await expect(
    api.draftBookCharacters("library", request, onProgress, controller.signal),
  ).rejects.toMatchObject({ name: "AbortError" })
  expect(invoke).not.toHaveBeenCalled()
})

describe("native reader sharing", () => {
  beforeEach(() => vi.mocked(invoke).mockReset())

  it("passes all visible images to one native share request", async () => {
    vi.mocked(invoke).mockResolvedValue(undefined)
    await api.shareReaderImages(["/cache/Book-2.jpg", "/cache/Book-3.jpg"])
    expect(invoke).toHaveBeenCalledExactlyOnceWith(
      "plugin:vnidrop-share|share",
      { options: { filePaths: ["/cache/Book-2.jpg", "/cache/Book-3.jpg"] } },
    )
  })

  it("accepts Windows picker dismissal but propagates real sharing failures", async () => {
    vi.mocked(invoke).mockRejectedValueOnce(
      "Share timed out waiting for DataRequested event",
    )
    await expect(
      api.shareReaderImages(["/cache/Book-2.jpg"]),
    ).resolves.toBeUndefined()
    const error = new Error("File is no longer accessible")
    vi.mocked(invoke).mockRejectedValueOnce(error)
    await expect(api.shareReaderImages(["/cache/Book-2.jpg"])).rejects.toBe(
      error,
    )
  })
})
