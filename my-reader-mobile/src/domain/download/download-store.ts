import { nativeTransferError } from "@/src/services/download/transfer-error"
import { appErrorKind } from "@/src/errors/kind"
import { describeError } from "@/src/utils/common"
import { useEffect, useSyncExternalStore } from "react"

import { NetworkError, SyncConfigError } from "../../errors"
import {
  cancelNativeDownload,
  hasPendingNativeDownloadStop,
  retryNativeDownloadStop,
  completeNativeDownload,
  isNativeCancel,
  recoverNativeDownloads,
  type RecoveredNativeDownload,
} from "../../services/download/native"
import {
  cancelDownloadTask,
  claimDownloadTask,
  claimDownloadTasks,
  completeDownloadTask,
  enqueueDownloadTask,
  failDownloadTask,
  findActiveDownloadTask,
  listDownloadTasks,
  markDownloadTaskStarted,
  releaseDownloadTask,
  reportDownloadTaskProgress,
  type CoreDownloadTask,
} from "../../services/core/downloads"
import { useAppStore, useAppStoreReady } from "../../store/app-store"
import { notifyDownloadState } from "../notifications/download-notifications"
import { isRemoteSourceType, type DataSource } from "../types"
import {
  downloadContextFile,
  finalizeRecoveredDownload,
  openDownloadContextForLibrary,
} from "./download-service"

function sourceRoute(source: DataSource) {
  switch (source.type) {
    case "webdav":
      return [source.endpoint, source.username]
    case "onedrive":
      return [source.clientId, source.tenantId, source.email]
    case "gdrive":
      return [source.clientId, source.accountId, source.rootFolderId]
    case "dropbox":
      return [source.clientId, source.accountId]
    case "s3":
      return [
        source.endpoint,
        source.bucket,
        source.region,
        source.virtualHostStyle,
      ]
  }
}

// Only routing fields matter. Hydration and book count updates can replace
// the store objects while an OAuth refresh is pending.
function currentDownloadTarget(libraryId: string): string | undefined {
  if (removingLibraries.has(libraryId)) return
  const { libraries, dataSources } = useAppStore.getState()
  const library = libraries.find((item) => item.id === libraryId)
  if (!library) return
  const source = dataSources.find((item) => item.id === library.dataSourceId)
  if (
    isRemoteSourceType(library.sourceType) &&
    source?.type !== library.sourceType
  )
    return
  return JSON.stringify([
    library.path,
    library.libraryType ?? "calibre",
    library.addedAt,
    library.dataSourceId,
    library.sourceType,
    library.sourcePath,
    source?.type,
    source?.createdAt,
    source?.rootPath,
    source && sourceRoute(source),
  ])
}

export type DownloadTaskStatus = CoreDownloadTask["status"]

export type DownloadTask = {
  readonly id: string
  readonly libraryId: string
  readonly bookId?: string
  readonly format?: string
  readonly relativePath: string
  readonly label: string
  status: DownloadTaskStatus
  progress: number
  error: string | null
  failure?: unknown
}

export type EnqueueOptions = {
  libraryId: string
  bookId?: string
  format?: string
  relativePath: string
  label: string
}

type StoreState = { tasks: DownloadTask[] }
type Listener = () => void
export type DownloadStatusTask = Pick<
  DownloadTask,
  | "id"
  | "libraryId"
  | "bookId"
  | "format"
  | "relativePath"
  | "status"
  | "error"
  | "failure"
>
type DownloadTaskMetadata = {
  source: "myreader"
  libraryId: string
  bookId?: string
  format?: string
  relativePath: string
  label: string
}

const DOWNLOAD_PROGRESS_MIN_INTERVAL_MS = 500
const DOWNLOAD_PROGRESS_MIN_DELTA = 0.01

let state: StoreState = { tasks: [] }
let statusSnapshotKey = ""
let statusSnapshot: DownloadStatusTask[] = []
let initializedExistingTasks = false
let initializingExistingTasks: Promise<void> | null = null
// Stable native IDs are reused for retries. A callback belongs to one attempt.
type DownloadAttempt = {
  target: string
  recovered?: RecoveredNativeDownload
  transfer?: Promise<unknown>
}
const attempts = new Map<string, DownloadAttempt>()
const stopping = new Map<string, Promise<void>>()
const removingLibraries = new Set<string>()
const alertedErrorTaskIds = new Set<string>()
const notifiedDoneTaskIds = new Set<string>()
const notifiedErrorTaskIds = new Set<string>()
const lastProgressNotifications = new Map<
  string,
  { progress: number; received: number; timestamp: number; total: number }
>()
const listeners = new Set<Listener>()

type DownloadTaskEvent =
  | { type: "begin" }
  | { type: "progress"; received: number; total: number; force?: boolean }
  | { type: "done" }
  | { type: "error"; error: unknown }
  | { type: "cancel" }

function setState(next: StoreState): void {
  state = next
  for (const fn of listeners) fn()
}

function applyCoreTask(
  task: CoreDownloadTask,
  failure?: unknown,
): DownloadTask {
  const projected: DownloadTask = {
    id: task.id,
    libraryId: task.libraryId,
    bookId: task.bookId ?? undefined,
    format: task.format ?? undefined,
    relativePath: task.relativePath,
    label: task.label,
    status: task.status,
    progress: task.progress,
    error: task.error,
    failure,
  }
  const index = state.tasks.findIndex((item) => item.id === task.id)
  setState(
    index < 0
      ? { tasks: [...state.tasks, projected] }
      : {
          tasks: state.tasks.map((item, itemIndex) =>
            itemIndex === index ? projected : item,
          ),
        },
  )
  return projected
}

/**
 * Forwards native task events to the Core state machine and projects its result.
 */
function transitionTask(taskId: string, event: DownloadTaskEvent): void {
  const task = state.tasks.find((item) => item.id === taskId)
  if (!task) return

  switch (event.type) {
    case "begin": {
      const updated = markDownloadTaskStarted(taskId)
      if (updated) applyCoreTask(updated)
      return
    }
    case "progress":
      patchTaskProgress(taskId, event.received, event.total, event.force)
      return
    case "done": {
      const updated = completeDownloadTask(taskId)
      if (updated) {
        const projected = applyCoreTask(updated)
        if (projected.status === "done") notifyTaskDoneOnce(projected)
      }
      return
    }
    case "error": {
      const updated = failDownloadTask(taskId, describeError(event.error))
      if (updated) {
        const projected = applyCoreTask(updated, event.error)
        if (projected.status === "error") {
          notifyTaskErrorOnce(projected, event.error)
        }
      }
      return
    }
    case "cancel": {
      cancelDownloadTask(taskId)
      const updated = listDownloadTasks().find((item) => item.id === taskId)
      if (updated) applyCoreTask(updated)
      return
    }
  }
}

/**
 * Emits one local notification when a task reaches completed state.
 */
function notifyTaskDoneOnce(task: DownloadTask): void {
  if (notifiedDoneTaskIds.has(task.id)) return
  notifiedDoneTaskIds.add(task.id)
  void notifyDownloadState("done", task.label)
}

/**
 * Emits one local notification when a task reaches failed state.
 */
function notifyTaskErrorOnce(task: DownloadTask, error: unknown): void {
  if (notifiedErrorTaskIds.has(task.id)) return
  notifiedErrorTaskIds.add(task.id)
  void notifyDownloadState("error", task.label, error)
}

function subscribe(listener: Listener): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/**
 * Returns a cached task summary that ignores progress-only changes.
 */
function getStatusSnapshot(): DownloadStatusTask[] {
  const nextKey = state.tasks
    .map((task) =>
      [
        task.id,
        task.libraryId,
        task.bookId ?? "",
        task.format ?? "",
        task.relativePath,
        task.status,
        task.error ?? "",
        appErrorKind(task.failure) ?? "",
      ].join("\u0000"),
    )
    .join("\u0001")

  if (nextKey !== statusSnapshotKey) {
    statusSnapshotKey = nextKey
    statusSnapshot = state.tasks.map((task) => ({
      id: task.id,
      libraryId: task.libraryId,
      bookId: task.bookId,
      format: task.format,
      relativePath: task.relativePath,
      status: task.status,
      error: task.error,
      failure: task.failure,
    }))
  }

  return statusSnapshot
}

/**
 * Returns whether a task still occupies a downloader slot.
 */
function isActiveStatus(status: DownloadTaskStatus): boolean {
  return (
    status === "queued" || status === "starting" || status === "downloading"
  )
}

/**
 * Builds a deterministic native task id so restarts can reattach by metadata.
 */
function stableTaskId(libraryId: string, relativePath: string): string {
  const input = `${libraryId}:${relativePath}`
  let hash = 0
  for (let index = 0; index < input.length; index += 1) {
    hash = (hash * 31 + input.charCodeAt(index)) | 0
  }
  return `myreader-download-${libraryId.replace(/[^a-zA-Z0-9_-]/g, "_")}-${Math.abs(hash).toString(36)}`
}

/**
 * Parses downloader metadata written by this app and ignores foreign tasks.
 */
function readTaskMetadata(
  task: RecoveredNativeDownload,
): DownloadTaskMetadata | null {
  const metadata = task.metadata
  if (
    metadata?.source !== "myreader" ||
    typeof metadata.libraryId !== "string" ||
    typeof metadata.relativePath !== "string" ||
    typeof metadata.label !== "string"
  ) {
    return null
  }
  return {
    source: "myreader",
    libraryId: metadata.libraryId,
    bookId: typeof metadata.bookId === "string" ? metadata.bookId : undefined,
    format: typeof metadata.format === "string" ? metadata.format : undefined,
    relativePath: metadata.relativePath,
    label: metadata.label,
  }
}

/**
 * Coalesces native progress callbacks before notifying React subscribers.
 */
function patchTaskProgress(
  taskId: string,
  received: number,
  total: number,
  force = false,
): void {
  const coreTask = reportDownloadTaskProgress(taskId, received, total)
  if (!coreTask) return
  const previous = lastProgressNotifications.get(taskId)
  const effectiveTotal = total > 0 ? total : (previous?.total ?? 0)
  const nextProgress = coreTask.progress
  const progress =
    previous &&
    received >= previous.received &&
    nextProgress < previous.progress
      ? previous.progress
      : nextProgress
  const now = Date.now()
  if (
    !force &&
    previous &&
    progress < 1 &&
    progress - previous.progress < DOWNLOAD_PROGRESS_MIN_DELTA &&
    now - previous.timestamp < DOWNLOAD_PROGRESS_MIN_INTERVAL_MS
  ) {
    return
  }
  lastProgressNotifications.set(taskId, {
    progress,
    received: Math.max(received, previous?.received ?? 0),
    timestamp: now,
    total: effectiveTotal,
  })
  applyCoreTask({ ...coreTask, progress })
}

export async function enqueue(opts: EnqueueOptions): Promise<string> {
  const id = stableTaskId(opts.libraryId, opts.relativePath)
  const target = currentDownloadTarget(opts.libraryId)
  if (!target) throw new SyncConfigError(`Library not found: ${opts.libraryId}`)
  if (!initializedExistingTasks) await initializeExistingDownloadTasks()
  const pendingStop = stopping.get(id) ?? retryNativeDownloadStop(id)
  if (pendingStop) await pendingStop
  if (currentDownloadTarget(opts.libraryId) !== target) {
    throw new SyncConfigError(`Library changed: ${opts.libraryId}`)
  }
  const existing = findActiveDownloadTask(opts.libraryId, opts.relativePath)
  if (existing) {
    applyCoreTask(existing)
    return existing.id
  }

  const enqueued = enqueueDownloadTask({
    id,
    libraryId: opts.libraryId,
    bookId: opts.bookId,
    format: opts.format,
    relativePath: opts.relativePath,
    label: opts.label,
  })
  if (enqueued.inserted) attempts.set(id, { target })
  const task = applyCoreTask(enqueued.task)
  if (!enqueued.inserted) return task.id
  alertedErrorTaskIds.delete(id)
  notifiedDoneTaskIds.delete(id)
  notifiedErrorTaskIds.delete(id)
  _runNext()
  return id
}

function stopTask(task: DownloadTask): Promise<void> {
  const { id } = task
  const pending = stopping.get(id)
  if (pending) return pending
  if (!isActiveStatus(task.status)) {
    return retryNativeDownloadStop(id) ?? Promise.resolve()
  }
  const attempt = attempts.get(id)
  attempts.delete(id)
  lastProgressNotifications.delete(id)
  transitionTask(id, { type: "cancel" })
  const nativeStop = attempt?.recovered
    ? attempt.recovered.stop()
    : cancelNativeDownload(id)
  // Credential lookup has no file effects. Once I/O has begun, wait for all
  // cleanup and any in-flight Core installation before detaching the directory.
  const stopped = Promise.allSettled([nativeStop, attempt?.transfer])
    .then(([stop]) => {
      if (stop.status === "rejected") {
        // A failed stop may leave a background writer. Rediscover it on retry.
        initializedExistingTasks = false
        throw stop.reason
      }
    })
    .finally(() => {
      stopping.delete(id)
      _runNext()
    })
  stopping.set(id, stopped)
  return stopped
}

export function cancel(taskId: string): void {
  const task = state.tasks.find((t) => t.id === taskId)
  if (task)
    void stopTask(task).catch((error) => {
      console.error("[DownloadStore] Failed to stop download:", error)
    })
}

/** Keep enqueue and process-restart recovery fenced until the store is updated. */
export async function withLibraryDownloadsStopped(
  libraryId: string,
  remove: () => Promise<void>,
): Promise<void> {
  if (removingLibraries.has(libraryId)) {
    throw new SyncConfigError(`Library removal in progress: ${libraryId}`)
  }
  removingLibraries.add(libraryId)
  try {
    const tasks = state.tasks.filter((task) => task.libraryId === libraryId)
    const stops = tasks.map(stopTask)
    const library = useAppStore
      .getState()
      .libraries.find((item) => item.id === libraryId)
    if (isRemoteSourceType(library?.sourceType))
      stops.push(initializeExistingDownloadTasks())
    await Promise.all(stops)
    await remove()
    for (const task of tasks) dismissTask(task.id)
  } finally {
    removingLibraries.delete(libraryId)
  }
}

export function isTaskErrorAlerted(taskId: string): boolean {
  return alertedErrorTaskIds.has(taskId)
}

export function markTaskErrorAlerted(taskId: string): void {
  alertedErrorTaskIds.add(taskId)
}

/**
 * Removes finished tasks for a specific library path so that stale completions
 * do not override fresh evictions in UI derivation.
 */
export function dismissTasksForPath(
  libraryId: string,
  relativePath: string,
): void {
  dismissTask(stableTaskId(libraryId, relativePath))
}

function dismissTask(id: string): void {
  const task = state.tasks.find((t) => t.id === id)
  if (
    task &&
    !isActiveStatus(task.status) &&
    !stopping.has(id) &&
    !hasPendingNativeDownloadStop(id)
  ) {
    releaseDownloadTask(id)
    setState({ tasks: state.tasks.filter((t) => t.id !== id) })
    alertedErrorTaskIds.delete(id)
    notifiedDoneTaskIds.delete(id)
    notifiedErrorTaskIds.delete(id)
  }
}

function _runNext(): void {
  const claimed = claimDownloadTasks()
  for (const task of claimed) {
    const projected = applyCoreTask(task)
    const attempt = attempts.get(task.id)
    if (!attempt || removingLibraries.has(task.libraryId)) {
      cancel(task.id)
      continue
    }
    _startTask(projected, attempt).catch((err) => {
      console.error(
        "[DownloadStore] _startTask unexpected throw (outside try-catch):",
        err,
      )
    })
  }
}

function handleDownloadFailure(task: DownloadTask, err: unknown): void {
  const taskId = task.id
  if (state.tasks.find((t) => t.id === taskId)?.status === "cancelled") {
    return
  }
  const isAbort = err instanceof Error && err.name === "AbortError"
  if (isAbort) {
    transitionTask(taskId, { type: "cancel" })
    return
  }
  console.error("Failed to finish download task:", {
    taskId,
    relativePath: task.relativePath,
    isAbort,
    isConfigError: err instanceof SyncConfigError,
    error:
      err instanceof NetworkError
        ? {
            message: err.message,
            statusCode: (err as NetworkError).statusCode,
          }
        : err,
  })
  transitionTask(taskId, { type: "error", error: err })
}

async function _startTask(
  task: DownloadTask,
  attempt: DownloadAttempt,
): Promise<void> {
  const { id, libraryId, relativePath } = task
  const isCurrent = () => attempts.get(id) === attempt
  const assertActive = () => {
    if (!isCurrent() || currentDownloadTarget(libraryId) !== attempt.target) {
      throw Object.assign(new Error("Download cancelled"), {
        name: "AbortError",
      })
    }
  }

  try {
    assertActive()
    const { libraries, dataSources } = useAppStore.getState()
    const ctx = await openDownloadContextForLibrary(
      libraryId,
      libraries,
      dataSources,
    )
    assertActive()
    const identity =
      task.bookId && task.format
        ? { bookId: task.bookId, format: task.format }
        : undefined
    const onProgress = (received: number, total: number) => {
      if (isCurrent()) transitionTask(id, { type: "progress", received, total })
    }
    attempt.transfer = attempt.recovered
      ? finalizeRecoveredDownload(
          ctx,
          relativePath,
          onProgress,
          identity,
          assertActive,
        )
      : downloadContextFile(
          ctx,
          relativePath,
          onProgress,
          {
            taskId: id,
            assertActive,
            metadata: {
              source: "myreader",
              libraryId,
              bookId: task.bookId,
              format: task.format,
              relativePath,
              label: task.label,
            },
          },
          identity,
        )
    await attempt.transfer
    assertActive()
    if (attempt.recovered) completeNativeDownload(id)
    transitionTask(id, { type: "done" })
  } catch (err) {
    if (isCurrent()) handleDownloadFailure(task, err)
  } finally {
    if (isCurrent()) {
      attempts.delete(id)
      lastProgressNotifications.delete(id)
      _runNext()
    }
  }
}

/**
 * Binds callbacks to an existing native task after app restart.
 */
function attachRecoveredTask(
  nativeTask: RecoveredNativeDownload,
  metadata: DownloadTaskMetadata,
): void | Promise<void> {
  const id = nativeTask.id
  const target = currentDownloadTarget(metadata.libraryId)
  if (!target) return nativeTask.stop()
  if (attempts.has(id)) return
  const attempt = { target, recovered: nativeTask }
  attempts.set(id, attempt)
  const enqueued = enqueueDownloadTask({
    id,
    libraryId: metadata.libraryId,
    bookId: metadata.bookId,
    format: metadata.format,
    relativePath: metadata.relativePath,
    label: metadata.label,
  })
  let task = applyCoreTask(enqueued.task)
  const started = claimDownloadTask(id)
  if (started) task = applyCoreTask(started)
  const progress = reportDownloadTaskProgress(
    id,
    nativeTask.bytesDownloaded,
    nativeTask.bytesTotal,
  )
  if (progress) task = applyCoreTask(progress)

  let finalizing = false
  const isListening = () => attempts.get(id) === attempt && !finalizing
  const finish = () => {
    if (!isListening()) return
    finalizing = true
    transitionTask(id, { type: "begin" })
    void _startTask(task, attempt)
  }

  nativeTask.bind({
    onProgress: (bytesDownloaded, bytesTotal) => {
      if (!isListening()) return
      transitionTask(id, {
        type: "progress",
        received: bytesDownloaded,
        total: bytesTotal,
      })
    },
    onDone: (bytesDownloaded, bytesTotal) => {
      if (!isListening()) return
      transitionTask(id, {
        type: "progress",
        received: bytesDownloaded,
        total: bytesTotal,
        force: true,
      })
      finish()
    },
    onError: (error, errorCode) => {
      if (!isListening()) return
      attempts.delete(id)
      lastProgressNotifications.delete(id)
      if (isNativeCancel(error, errorCode)) {
        transitionTask(id, { type: "cancel" })
      } else {
        transitionTask(id, {
          type: "error",
          error: nativeTransferError(error, errorCode),
        })
      }
      _runNext()
    },
  })

  if (nativeTask.state === "DONE") finish()
}

/**
 * Reattaches any native downloads that survived process death.
 */
async function initializeExistingDownloadTasks(): Promise<void> {
  if (initializedExistingTasks) return
  if (initializingExistingTasks) return initializingExistingTasks

  initializingExistingTasks = recoverNativeDownloads()
    .then(async (tasks) => {
      for (const task of listDownloadTasks()) {
        applyCoreTask(task)
      }
      await Promise.all(
        tasks.map((nativeTask) => {
          const metadata = readTaskMetadata(nativeTask)
          if (metadata) return attachRecoveredTask(nativeTask, metadata)
        }),
      )
      initializedExistingTasks = true
    })
    .finally(() => {
      initializingExistingTasks = null
    })
  return initializingExistingTasks
}

/**
 * Lazily initializes native task recovery from every hook entry point.
 */
function useEnsureDownloadStoreInitialized(): void {
  const ready = useAppStoreReady()
  useEffect(() => {
    if (!ready) return
    void initializeExistingDownloadTasks().catch((error) => {
      console.error("[DownloadStore] Failed to recover download tasks:", error)
    })
  }, [ready])
}

export function useDownloadStatusTasks(): DownloadStatusTask[] {
  useEnsureDownloadStoreInitialized()
  return useSyncExternalStore(subscribe, getStatusSnapshot, () => [])
}

/**
 * Looks up a task by its stable cache path within one library.
 */
export function useDownloadTaskForPath(
  libraryId: string,
  relativePath: string,
): DownloadTask | undefined {
  useEnsureDownloadStoreInitialized()
  return useSyncExternalStore(
    subscribe,
    () =>
      state.tasks.find(
        (t) =>
          t.libraryId === libraryId &&
          t.relativePath === relativePath &&
          (t.status === "queued" ||
            t.status === "starting" ||
            t.status === "downloading" ||
            t.status === "done"),
      ),
    () => undefined,
  )
}

/**
 * Looks up an active detail-card task before the format path finishes loading.
 */
export function useDownloadTaskForBookFormat(
  libraryId: string,
  bookId: string,
  format: string,
): DownloadTask | undefined {
  useEnsureDownloadStoreInitialized()
  return useSyncExternalStore(
    subscribe,
    () =>
      state.tasks.find(
        (t) =>
          t.libraryId === libraryId &&
          t.bookId === bookId &&
          t.format === format.toUpperCase() &&
          (t.status === "queued" ||
            t.status === "starting" ||
            t.status === "downloading" ||
            t.status === "done"),
      ),
    () => undefined,
  )
}
