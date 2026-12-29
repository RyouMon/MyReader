import {
  downloadCancel,
  downloadClaim,
  downloadClaimReady,
  downloadComplete,
  downloadFail,
  downloadFindActive,
  downloadList,
  downloadMarkStarted,
  downloadRelease,
  downloadReportProgress,
  type DownloadTask as NativeDownloadTask,
  type EnqueuedDownloadTask as NativeEnqueuedDownloadTask,
} from "my-reader-core"
import { downloadEnqueue } from "my-reader-core/src/generated/named"

export type CoreDownloadTask = Omit<
  NativeDownloadTask,
  "bookId" | "format" | "error"
> & {
  bookId: string | null
  format: string | null
  error: string | null
}

export type EnqueuedDownloadTask = Omit<NativeEnqueuedDownloadTask, "task"> & {
  task: CoreDownloadTask
}

function taskFromCore(task: NativeDownloadTask): CoreDownloadTask {
  return {
    ...task,
    bookId: task.bookId ?? null,
    format: task.format ?? null,
    error: task.error ?? null,
  }
}

function taskLookup<Args extends unknown[]>(
  read: (...args: Args) => NativeDownloadTask | undefined,
) {
  return (...args: Args): CoreDownloadTask | null => {
    const task = read(...args)
    return task ? taskFromCore(task) : null
  }
}

export const findActiveDownloadTask = taskLookup(downloadFindActive)
export const claimDownloadTask = taskLookup(downloadClaim)
export const markDownloadTaskStarted = taskLookup(downloadMarkStarted)
export const completeDownloadTask = taskLookup(downloadComplete)
export const failDownloadTask = taskLookup(downloadFail)
export {
  downloadCancel as cancelDownloadTask,
  downloadRelease as releaseDownloadTask,
}

export function enqueueDownloadTask(
  input: Parameters<typeof downloadEnqueue>[0],
): EnqueuedDownloadTask {
  const result = downloadEnqueue(input)
  return { ...result, task: taskFromCore(result.task) }
}

export function claimDownloadTasks(): CoreDownloadTask[] {
  return downloadClaimReady().map(taskFromCore)
}

export function reportDownloadTaskProgress(
  taskId: string,
  received: number,
  total: number,
): CoreDownloadTask | null {
  // NSURLSession reports -1 when the response has no Content-Length.
  const task = downloadReportProgress(taskId, received, Math.max(0, total))
  return task ? taskFromCore(task) : null
}

export function listDownloadTasks(): CoreDownloadTask[] {
  return downloadList().map(taskFromCore)
}
