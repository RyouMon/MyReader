export type * from "./tauri-specta"
// These public types describe native responses. Input fields can be omitted.
export type {
  AppUpdateSnapshot_Serialize as AppUpdateSnapshot,
  BookDetail_Serialize as BookDetail,
  BookNarrationSettingsDto_Serialize as BookNarrationSettingsDto,
  ReaderAnnotationDto_Serialize as ReaderAnnotationDto,
} from "./tauri-specta"

import { runTtsRequest } from "@my-reader/tools/tts-request"
import { Channel, invoke } from "@tauri-apps/api/core"
import { createDemoCommands, isDemoApiEnabled } from "./demo-api"
import { checkIpcNumbers } from "./tauri-numbers"
import type {
  BookCharacterDto_Deserialize,
  BookCharacterDto_Serialize,
  LlmStreamEventDto,
  NarrationRequestDto,
  TtsVoiceRefDto,
} from "./tauri-specta"
import { type ErrorKind, commands as raw } from "./tauri-specta"

// Character edits can explicitly clear an archetype that is absent on read.
export type BookCharacterDto = Omit<BookCharacterDto_Serialize, "archetype"> &
  Pick<BookCharacterDto_Deserialize, "archetype">

type Result<T> =
  | { status: "ok"; data: T }
  | { status: "error"; error: ErrorKind }

function unwrap<T>(promise: Promise<Result<T>>): Promise<T> {
  return promise.then((r) => {
    if (r.status === "error") {
      // Tauri can reject a request before the command returns its typed error.
      if (typeof r.error !== "object" || r.error === null) {
        throw new Error(String(r.error))
      }
      const err = new Error(r.error.message)
      Object.defineProperty(err, "cause", {
        value: r.error,
        configurable: true,
      })
      ;(err as Error & { kind: string }).kind = r.error.kind
      throw err
    }
    checkIpcNumbers(r.data)
    return r.data
  })
}

function wrapCommands<
  T extends Record<string, (...args: never[]) => Promise<Result<unknown>>>,
>(commands: T) {
  return Object.fromEntries<unknown>(
    Object.entries(commands).map(([name, command]) => [
      name,
      async (...args: never[]) => {
        checkIpcNumbers(args, name)
        return unwrap(command(...args))
      },
    ]),
  ) as {
    [K in keyof T]: (
      ...args: Parameters<T[K]>
    ) => Promise<Extract<Awaited<ReturnType<T[K]>>, { status: "ok" }>["data"]>
  }
}

export function formatApiError(error: unknown): string {
  if (!(error instanceof Error)) return String(error)

  const kind = (error as Error & { kind?: unknown }).kind
  return typeof kind === "string" ? `${kind}: ${error.message}` : error.message
}

const commands = isDemoApiEnabled() ? createDemoCommands(raw) : raw
const { cancelTtsSynthesis, ...resultCommands } = commands

type NarrationProgress = (event: LlmStreamEventDto) => void

function withNarrationProgress<Request, Reply>(
  command: (
    libraryId: string,
    requestId: string,
    request: Request,
    channel: Channel<LlmStreamEventDto>,
  ) => Promise<Result<Reply>>,
  preserveNativeError = false,
) {
  return async (
    libraryId: string,
    request: Request,
    onProgress?: NarrationProgress,
    signal?: AbortSignal,
  ) => {
    if (signal?.aborted) throw new DOMException("Aborted", "AbortError")
    checkIpcNumbers(request)
    const requestId = crypto.randomUUID()
    const channel = new Channel<LlmStreamEventDto>(onProgress)
    const cancel = () => {
      channel.onmessage = () => undefined
      void commands.cancelTtsSynthesis(requestId).catch(() => undefined)
    }
    signal?.addEventListener("abort", cancel, { once: true })
    try {
      const result = await unwrap(
        command(libraryId, requestId, request, channel),
      )
      if (signal?.aborted) throw new DOMException("Aborted", "AbortError")
      return result
    } catch (error) {
      if (!preserveNativeError && signal?.aborted)
        throw new DOMException("Aborted", "AbortError")
      throw error
    } finally {
      signal?.removeEventListener("abort", cancel)
      channel.onmessage = () => undefined
    }
  }
}

const analyze = withNarrationProgress(commands.analyzeBookNarration, true)

export const api = {
  ...wrapCommands(resultCommands),
  cancelTtsSynthesis,
  analyzeBookNarration: async (
    libraryId: string,
    requests: Parameters<typeof analyze>[1],
    signal?: AbortSignal,
    onProgress?: NarrationProgress,
  ) => {
    await analyze(libraryId, requests, onProgress, signal)
  },
  draftBookCharacters: withNarrationProgress(commands.draftBookCharacters),
  autoCastBookCharacters: withNarrationProgress(
    commands.autoCastBookCharacters,
  ),
  prepareBookNarration: async (
    libraryId: string,
    request: NarrationRequestDto,
    defaultVoice: TtsVoiceRefDto,
    signal?: AbortSignal,
  ) => {
    if (signal?.aborted) throw new DOMException("Aborted", "AbortError")
    checkIpcNumbers(request)
    const requestId = crypto.randomUUID()
    const cancel = () => {
      void commands.cancelTtsSynthesis(requestId).catch(() => undefined)
    }
    signal?.addEventListener("abort", cancel, { once: true })
    try {
      return await unwrap(
        commands.prepareBookNarration(
          libraryId,
          requestId,
          request,
          defaultVoice,
        ),
      )
    } finally {
      signal?.removeEventListener("abort", cancel)
    }
  },
  shareReaderImages: async (paths: string[]): Promise<void> => {
    try {
      await invoke("plugin:vnidrop-share|share", {
        options: { filePaths: paths },
      })
    } catch (error) {
      // Windows does not send DataRequested when the picker is dismissed.
      if (
        !String(error).includes(
          "Share timed out waiting for DataRequested event",
        )
      )
        throw error
    }
  },
  synthesizeTtsRequest: (
    ...args: Parameters<typeof commands.synthesizeTtsRequest>
  ) =>
    runTtsRequest(async (signal) => {
      checkIpcNumbers(args)
      const cancel = () => {
        void commands.cancelTtsSynthesis(args[0]).catch(() => undefined)
      }
      signal.addEventListener("abort", cancel, { once: true })
      try {
        return await unwrap(commands.synthesizeTtsRequest(...args))
      } finally {
        signal.removeEventListener("abort", cancel)
      }
    }),
}
