import {
  completeHandler,
  createDownloadTask,
  createUploadTask,
  getExistingDownloadTasks,
  getExistingUploadTasks,
  type DownloadTask as BackgroundDownloadTask,
  type UploadTask as BackgroundUploadTask,
} from "@kesha-antonov/react-native-background-downloader"

import { toNativeFilesystemPath } from "../fs/path"
import { nativeTransferError } from "./transfer-error"

export type NativeDownloadOptions = {
  taskId?: string
  assertActive?: () => void
  metadata?: Record<string, unknown>
  onBegin?: (expectedBytes: number) => void
  onNativeTask?: (task: BackgroundDownloadTask) => void
}

type NativeDownloadRequest = {
  relativePath: string
  url: string
  destinationUri: string
  headers?: Record<string, string>
  onProgress?: (received: number, total: number) => void
  options?: NativeDownloadOptions
}

export type RecoveredNativeDownload = {
  id: string
  metadata: BackgroundDownloadTask["metadata"]
  state: BackgroundDownloadTask["state"]
  bytesDownloaded: number
  bytesTotal: number
  bind: (handlers: NativeDownloadRecoveredHandlers) => void
  stop: () => Promise<void>
}

type NativeDownloadRecoveredHandlers = {
  onProgress?: (received: number, total: number) => void
  onDone?: (received: number, total: number) => void
  onError?: (error: string, errorCode: number) => void
}

type NativeDownloadResult = {
  bytesDownloaded: number
  bytesTotal: number
}

type NativeUploadOptions = {
  taskId?: string
  metadata?: Record<string, unknown>
  onBegin?: (expectedBytes: number) => void
  onNativeTask?: (task: BackgroundUploadTask) => void
}

type NativeUploadRequest = {
  relativePath: string
  url: string
  sourceUri: string
  method?: "POST" | "PUT" | "PATCH"
  headers?: Record<string, string>
  onProgress?: (sent: number, total: number) => void
  options?: NativeUploadOptions
}

type RecoveredNativeUpload = {
  id: string
  metadata: BackgroundUploadTask["metadata"]
  state: BackgroundUploadTask["state"]
  bytesUploaded: number
  bytesTotal: number
  bind: (handlers: NativeUploadRecoveredHandlers) => void
  stop: () => void
}

type NativeUploadRecoveredHandlers = {
  onProgress?: (sent: number, total: number) => void
  onDone?: (sent: number, total: number) => void
  onError?: (error: string, errorCode: number) => void
}

type NativeUploadResult = {
  responseCode: number
  responseBody: string
  bytesUploaded: number
  bytesTotal: number
}

const NATIVE_DOWNLOAD_START_TIMEOUT_MS = 15000
const CANCELLED_BEFORE_START_TTL_MS = 30000

const activeTasks = new Map<string, BackgroundDownloadTask>()
const activeUploadTasks = new Map<string, BackgroundUploadTask>()
const stoppingDownloads = new Map<
  string,
  { task: BackgroundDownloadTask; pending?: Promise<void> }
>()

/** Abort handlers registered by in-flight startNativeDownload / startNativeUpload promises. */
const nativeAbortHandlers = new Map<string, () => void | Promise<void>>()

/**
 * Task IDs that were cancelled before the native task was created. Checked when
 * startNativeDownload/startNativeUpload eventually runs so a cancelled task is
 * not started in the native layer.
 */
const cancelledBeforeStart = new Set<string>()

/**
 * Converts Expo file URIs into the filesystem paths expected by the native downloader.
 */
export function toNativeDestinationPath(fileUri: string): string {
  return toNativeFilesystemPath(fileUri)
}

export const toNativeSourcePath = toNativeDestinationPath

// A failed stop can leave a writer alive. Keep its handle until native confirms
// it has stopped, and share one stop request across timeout and cancellation.
function stopDownload(task: BackgroundDownloadTask): Promise<void> {
  const entry = stoppingDownloads.get(task.id) ?? { task, pending: undefined }
  if (entry.pending) return entry.pending
  entry.pending = task.stop().then(
    () => {
      stoppingDownloads.delete(task.id)
    },
    (error) => {
      entry.pending = undefined
      throw error
    },
  )
  stoppingDownloads.set(task.id, entry)
  return entry.pending
}

export function retryNativeDownloadStop(
  taskId: string,
): Promise<void> | undefined {
  const entry = stoppingDownloads.get(taskId)
  if (entry) return stopDownload(entry.task)
}

export function hasPendingNativeDownloadStop(taskId: string): boolean {
  return stoppingDownloads.has(taskId)
}

/**
 * Starts one native background download and settles from callbacks.
 */
export function startNativeDownload({
  relativePath,
  url,
  destinationUri,
  headers,
  onProgress,
  options = {},
}: NativeDownloadRequest): Promise<NativeDownloadResult> {
  options.assertActive?.()
  const taskId =
    options.taskId ??
    `download:${Date.now()}:${Math.random().toString(36).slice(2, 8)}`
  if (stoppingDownloads.has(taskId)) {
    return Promise.reject(new Error("Previous download has not stopped"))
  }
  cancelledBeforeStart.delete(taskId)

  const task = createDownloadTask({
    id: taskId,
    url,
    destination: toNativeDestinationPath(destinationUri),
    headers,
    metadata: options.metadata,
  })

  activeTasks.set(taskId, task)
  options.onNativeTask?.(task)

  // If cancel was requested after task creation but before the promise executor
  // registered the abort handler, stop immediately.
  if (cancelledBeforeStart.has(taskId)) {
    cancelledBeforeStart.delete(taskId)
    activeTasks.delete(taskId)
    const err = new Error("download cancelled")
    err.name = "AbortError"
    return Promise.reject(err)
  }

  return new Promise((resolve, reject) => {
    let settled = false
    let startTimer: ReturnType<typeof setTimeout> | null = null
    let stalledTimer: ReturnType<typeof setTimeout> | null = null
    let hasNativeBegin = false
    let lastDownloaded = 0

    function stopAndReject(error: Error): Promise<void> {
      settled = true
      finishCleanup()
      const stopped = stopDownload(task)
      void stopped.then(() => reject(error), reject)
      return stopped
    }

    function abort(): Promise<void> {
      const err = new Error("download cancelled")
      err.name = "AbortError"
      return stopAndReject(err)
    }
    nativeAbortHandlers.set(taskId, abort)

    function clearTimers(): void {
      if (startTimer) {
        clearTimeout(startTimer)
        startTimer = null
      }
      if (stalledTimer) {
        clearTimeout(stalledTimer)
        stalledTimer = null
      }
    }

    function finishCleanup(): void {
      clearTimers()
      activeTasks.delete(taskId)
      nativeAbortHandlers.delete(taskId)
    }

    function settleDone(bytesDownloaded: number, bytesTotal: number): void {
      if (settled) return
      settled = true
      finishCleanup()
      onProgress?.(bytesDownloaded, bytesTotal)
      completeNativeTask(taskId)
      resolve({ bytesDownloaded, bytesTotal })
    }

    function settleError(
      error: string,
      errorCode: number,
      timedOut = false,
    ): void {
      if (settled) return
      const err = nativeTransferError(error, errorCode)
      console.error("Failed to run native download task:", {
        taskId,
        relativePath,
        errorCode,
        error,
      })
      if (timedOut) {
        void stopAndReject(err)
      } else {
        settled = true
        finishCleanup()
        reject(err)
      }
    }

    function resetStalledTimer(): void {
      if (stalledTimer) clearTimeout(stalledTimer)
      stalledTimer = setTimeout(() => {
        settleError("download Stalled", -1001, true)
      }, NATIVE_DOWNLOAD_START_TIMEOUT_MS * 4)
    }

    function markNativeBegin(expectedBytes: number): void {
      if (hasNativeBegin) return
      hasNativeBegin = true
      options.onBegin?.(expectedBytes)
      resetStalledTimer()
    }

    function updateNativeProgress(
      bytesDownloaded: number,
      bytesTotal: number,
    ): void {
      if (bytesDownloaded > 0 || bytesTotal > 0) {
        markNativeBegin(bytesTotal)
      }
      if (bytesDownloaded > lastDownloaded) {
        lastDownloaded = bytesDownloaded
        resetStalledTimer()
      }
      onProgress?.(bytesDownloaded, bytesTotal)
    }

    task
      .begin(({ expectedBytes }) => {
        if (settled) return
        markNativeBegin(expectedBytes)
        onProgress?.(0, expectedBytes)
      })
      .progress(({ bytesDownloaded, bytesTotal }) => {
        if (settled) return
        updateNativeProgress(bytesDownloaded, bytesTotal)
      })
      .done(({ bytesDownloaded, bytesTotal }) => {
        settleDone(bytesDownloaded, bytesTotal)
      })
      .error(({ error, errorCode }) => {
        settleError(error, errorCode)
      })

    try {
      task.start()
      startTimer = setTimeout(() => {
        if (settled || hasNativeBegin) return
        settleError("download NotStarted", -1001, true)
      }, NATIVE_DOWNLOAD_START_TIMEOUT_MS)
    } catch (err) {
      settled = true
      finishCleanup()
      reject(err)
    }
  })
}

export function startNativeUpload({
  relativePath,
  url,
  sourceUri,
  method = "PUT",
  headers,
  onProgress,
  options = {},
}: NativeUploadRequest): Promise<NativeUploadResult> {
  const taskId =
    options.taskId ??
    `upload:${Date.now()}:${Math.random().toString(36).slice(2, 8)}`
  cancelledBeforeStart.delete(taskId)

  const task = createUploadTask({
    id: taskId,
    url,
    source: toNativeSourcePath(sourceUri),
    method,
    headers,
    metadata: options.metadata,
  })

  activeUploadTasks.set(taskId, task)
  options.onNativeTask?.(task)

  // If cancel was requested after task creation but before the promise executor
  // registered the abort handler, stop immediately.
  if (cancelledBeforeStart.has(taskId)) {
    cancelledBeforeStart.delete(taskId)
    void task.stop()
    activeUploadTasks.delete(taskId)
    const err = new Error("upload cancelled")
    err.name = "AbortError"
    return Promise.reject(err)
  }

  return new Promise((resolve, reject) => {
    let settled = false
    let startTimer: ReturnType<typeof setTimeout> | null = null
    let stalledTimer: ReturnType<typeof setTimeout> | null = null
    let hasNativeBegin = false
    let lastUploaded = 0

    function abort(): void {
      if (settled) return
      settled = true
      finishCleanup()
      const err = new Error("upload cancelled")
      err.name = "AbortError"
      reject(err)
    }
    nativeAbortHandlers.set(taskId, abort)

    function clearTimers(): void {
      if (startTimer) {
        clearTimeout(startTimer)
        startTimer = null
      }
      if (stalledTimer) {
        clearTimeout(stalledTimer)
        stalledTimer = null
      }
    }

    function finishCleanup(): void {
      clearTimers()
      activeUploadTasks.delete(taskId)
      nativeAbortHandlers.delete(taskId)
    }

    function settleDone(
      responseCode: number,
      responseBody: string,
      bytesUploaded: number,
      bytesTotal: number,
    ): void {
      if (settled) return
      if (responseCode < 200 || responseCode >= 300) {
        settleError(`Upload HTTP ${responseCode}`, responseCode)
        return
      }
      settled = true
      finishCleanup()
      onProgress?.(bytesUploaded, bytesTotal)
      completeNativeTask(taskId)
      resolve({ responseCode, responseBody, bytesUploaded, bytesTotal })
    }

    function settleError(error: string, errorCode: number): void {
      if (settled) return
      settled = true
      finishCleanup()
      const err = nativeTransferError(error, errorCode)
      console.error("Failed to run native upload task:", {
        taskId,
        relativePath,
        errorCode,
        error,
      })
      reject(err)
    }

    function resetStalledTimer(): void {
      if (stalledTimer) clearTimeout(stalledTimer)
      stalledTimer = setTimeout(() => {
        settleError("upload Stalled", -1001)
      }, NATIVE_DOWNLOAD_START_TIMEOUT_MS * 4)
    }

    function markNativeBegin(expectedBytes: number): void {
      if (hasNativeBegin) return
      hasNativeBegin = true
      options.onBegin?.(expectedBytes)
      resetStalledTimer()
    }

    function updateNativeProgress(
      bytesUploaded: number,
      bytesTotal: number,
    ): void {
      if (bytesUploaded > 0 || bytesTotal > 0) {
        markNativeBegin(bytesTotal)
      }
      if (bytesUploaded > lastUploaded) {
        lastUploaded = bytesUploaded
        resetStalledTimer()
      }
      onProgress?.(bytesUploaded, bytesTotal)
    }

    task
      .begin(({ expectedBytes }) => {
        markNativeBegin(expectedBytes)
        onProgress?.(0, expectedBytes)
      })
      .progress(({ bytesUploaded, bytesTotal }) => {
        updateNativeProgress(bytesUploaded, bytesTotal)
      })
      .done(({ responseCode, responseBody, bytesUploaded, bytesTotal }) => {
        settleDone(responseCode, responseBody, bytesUploaded, bytesTotal)
      })
      .error(({ error, errorCode }) => {
        settleError(error, errorCode)
      })

    try {
      task.start()
      startTimer = setTimeout(() => {
        if (settled || hasNativeBegin) return
        settleError("upload NotStarted", -1001)
      }, NATIVE_DOWNLOAD_START_TIMEOUT_MS)
    } catch (err) {
      settled = true
      finishCleanup()
      reject(err)
    }
  })
}

/**
 * Reattaches all native tasks that survived process death.
 */
export async function recoverNativeDownloads(): Promise<
  RecoveredNativeDownload[]
> {
  const stopping = new Set(stoppingDownloads.keys())
  // An orphan may have failed to stop before ever appearing in the JS queue.
  await Promise.all([...stopping].map(retryNativeDownloadStop))
  const tasks = await getExistingDownloadTasks()
  const active = tasks.filter(
    (task) => !stopping.has(task.id) && !stoppingDownloads.has(task.id),
  )
  return active.map((task) => ({
    id: task.id,
    metadata: task.metadata,
    state: task.state,
    bytesDownloaded: task.bytesDownloaded,
    bytesTotal: task.bytesTotal,
    bind: (handlers) => {
      task
        .progress(({ bytesDownloaded, bytesTotal }) => {
          handlers.onProgress?.(bytesDownloaded, bytesTotal)
        })
        .done(({ bytesDownloaded, bytesTotal }) => {
          handlers.onDone?.(bytesDownloaded, bytesTotal)
        })
        .error(({ error, errorCode }) => {
          handlers.onError?.(error, errorCode)
        })
    },
    stop: () => stopDownload(task),
  }))
}

export async function recoverNativeUploads(): Promise<RecoveredNativeUpload[]> {
  const tasks = await getExistingUploadTasks()
  return tasks.map((task) => ({
    id: task.id,
    metadata: task.metadata,
    state: task.state,
    bytesUploaded: task.bytesUploaded,
    bytesTotal: task.bytesTotal,
    bind: (handlers) => {
      task
        .progress(({ bytesUploaded, bytesTotal }) => {
          handlers.onProgress?.(bytesUploaded, bytesTotal)
        })
        .done(({ bytesUploaded, bytesTotal }) => {
          handlers.onDone?.(bytesUploaded, bytesTotal)
        })
        .error(({ error, errorCode }) => {
          handlers.onError?.(error, errorCode)
        })
    },
    stop: () => {
      void task.stop()
    },
  }))
}

/**
 * Stops a known native task without touching the JS queue state.
 */
export async function cancelNativeDownload(taskId: string): Promise<void> {
  const task = activeTasks.get(taskId)
  if (!task) return retryNativeDownloadStop(taskId)
  const abort = nativeAbortHandlers.get(taskId)
  if (abort) return abort()
  cancelledBeforeStart.add(taskId)
  return stopDownload(task)
}

export function cancelNativeUpload(taskId: string): void {
  void activeUploadTasks.get(taskId)?.stop()
  nativeAbortHandlers.get(taskId)?.()
  if (!activeUploadTasks.has(taskId)) {
    cancelledBeforeStart.add(taskId)
    setTimeout(
      () => cancelledBeforeStart.delete(taskId),
      CANCELLED_BEFORE_START_TTL_MS,
    )
  }
}

/**
 * Signals iOS/Android that background work for this native task is complete.
 */
export function completeNativeTask(taskId: string): void {
  completeHandler(taskId)
}

export const completeNativeDownload = completeNativeTask

export function isNativeCancel(_error: string, errorCode: number): boolean {
  return errorCode === -999
}
