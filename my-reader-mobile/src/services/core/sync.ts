import {
  type SchedulerTransition as CoreSchedulerTransition,
  type LibrarySyncReport as CoreLibrarySyncReport,
  type LibrarySyncScope,
  type RetrySchedule,
  type ScheduledSync,
  type SidecarSyncMode,
  type SidecarSyncReport,
  type SyncExecution,
  type SyncFailureKind,
  type SyncTaskProgress,
  syncCancelTask,
  syncCreateCoordinator,
  syncDisposeCoordinator,
  syncReadTaskProgress,
  syncReadTaskSidecarReport,
  syncReleaseTask,
  syncSafetySweepDelayMs,
} from "my-reader-core"
import {
  syncRequest,
  syncFlush,
  syncRecover,
  syncRequestContextualPull,
  syncBegin,
  syncEffectiveExecution,
  syncComplete,
  syncFail,
  syncSetLibraryOnline,
  syncRunLibrary,
} from "my-reader-core/src/generated/named"
import type { Library } from "@my-reader/tools/types/library"
import { coreSyncError } from "./sync-error"

export type {
  RetrySchedule,
  ScheduledSync,
  LibrarySyncScope,
  SidecarSyncMode,
  SidecarSyncReport,
  SyncExecution,
  SyncFailureKind,
  SyncTaskProgress,
}

export type LibrarySyncReport = Omit<CoreLibrarySyncReport, "calibre"> & {
  calibre: Omit<CoreLibrarySyncReport["calibre"], "library"> & {
    library: Library
  }
}

export type SchedulerTransition = Omit<
  CoreSchedulerTransition,
  "execution" | "retry"
> & {
  execution: SyncExecution | null
  retry: RetrySchedule | null
}

function transitionFromCore(
  transition: CoreSchedulerTransition,
): SchedulerTransition {
  return {
    ...transition,
    execution: transition.execution ?? null,
    retry: transition.retry ?? null,
  }
}

function syncReportFromCore(report: CoreLibrarySyncReport): LibrarySyncReport {
  return {
    ...report,
    calibre: {
      ...report.calibre,
      library: {
        ...report.calibre.library,
        libraryType:
          report.calibre.library.libraryType === "myreader"
            ? "myreader"
            : "calibre",
      },
    },
  }
}

export {
  syncCreateCoordinator as createSyncCoordinator,
  syncSafetySweepDelayMs as safetySweepDelayMs,
  syncCancelTask as cancelSyncTask,
  syncReleaseTask as releaseSyncTask,
}

function project<Input, Raw, Output>(
  call: (input: Input) => Raw,
  convert: (value: Raw) => Output,
) {
  return (input: Input) => convert(call(input))
}

async function pendingTransition(value: Promise<CoreSchedulerTransition>) {
  return transitionFromCore(await value)
}

export const requestCoordinatedSync = project(syncRequest, transitionFromCore)
export const flushCoordinatedSync = project(syncFlush, transitionFromCore)
export const recoverCoordinatedSync = project(syncRecover, pendingTransition)
export const requestCoordinatedPull = project(
  syncRequestContextualPull,
  pendingTransition,
)
export const beginCoordinatedSync = project(syncBegin, transitionFromCore)
export const effectiveCoordinatedSyncExecution = project(
  syncEffectiveExecution,
  async (value) => (await value) ?? null,
)
export const completeCoordinatedSync = project(syncComplete, transitionFromCore)
export const failCoordinatedSync = project(syncFail, pendingTransition)
export const setCoordinatedSyncLibraryOnline = project(
  syncSetLibraryOnline,
  transitionFromCore,
)

export function disposeSyncCoordinator(
  coordinatorId: string,
): SchedulerTransition {
  return transitionFromCore(syncDisposeCoordinator(coordinatorId))
}

export function readSyncTaskProgress(taskId: string): SyncTaskProgress | null {
  return syncReadTaskProgress(taskId) ?? null
}

export function readSyncTaskSidecarReport(
  taskId: string,
): SidecarSyncReport | null {
  return syncReadTaskSidecarReport(taskId) ?? null
}

const runLibrary = project(syncRunLibrary, async (value) =>
  syncReportFromCore(await value),
)

export async function syncLibraryData(input: Parameters<typeof runLibrary>[0]) {
  try {
    return await runLibrary(input)
  } catch (error) {
    throw coreSyncError(error)
  }
}
