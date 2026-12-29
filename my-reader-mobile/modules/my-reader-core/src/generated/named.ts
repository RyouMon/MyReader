// Generated from UniFFI function signatures. Run pnpm core:generate-bindings.
import * as core from "../index";
export function downloadEnqueue(input: {
  id: Parameters<typeof core.downloadEnqueue>[0];
  libraryId: Parameters<typeof core.downloadEnqueue>[1];
  bookId?: Parameters<typeof core.downloadEnqueue>[2];
  format?: Parameters<typeof core.downloadEnqueue>[3];
  relativePath: Parameters<typeof core.downloadEnqueue>[4];
  label: Parameters<typeof core.downloadEnqueue>[5];
}) {
  return core.downloadEnqueue(
    input.id,
    input.libraryId,
    input.bookId,
    input.format,
    input.relativePath,
    input.label,
  );
}
export function readingAddSessionInterval(input: {
  sidecarRootPath: Parameters<typeof core.readingAddSessionInterval>[0];
  libraryRootPath: Parameters<typeof core.readingAddSessionInterval>[1];
  id: Parameters<typeof core.readingAddSessionInterval>[2];
  bookId: Parameters<typeof core.readingAddSessionInterval>[3];
  format: Parameters<typeof core.readingAddSessionInterval>[4];
  localDay: Parameters<typeof core.readingAddSessionInterval>[5];
  startedAtMs: Parameters<typeof core.readingAddSessionInterval>[6];
  durationSeconds: Parameters<typeof core.readingAddSessionInterval>[7];
  recordedAtMs: Parameters<typeof core.readingAddSessionInterval>[8];
}) {
  return core.readingAddSessionInterval(
    input.sidecarRootPath,
    input.libraryRootPath,
    input.id,
    input.bookId,
    input.format,
    input.localDay,
    input.startedAtMs,
    input.durationSeconds,
    input.recordedAtMs,
  );
}
export function syncBegin(input: {
  coordinatorId: Parameters<typeof core.syncBegin>[0];
  libraryId: Parameters<typeof core.syncBegin>[1];
  generation: Parameters<typeof core.syncBegin>[2];
}) {
  return core.syncBegin(input.coordinatorId, input.libraryId, input.generation);
}
export function syncComplete(input: {
  coordinatorId: Parameters<typeof core.syncComplete>[0];
  libraryId: Parameters<typeof core.syncComplete>[1];
  nowMs: Parameters<typeof core.syncComplete>[2];
}) {
  return core.syncComplete(input.coordinatorId, input.libraryId, input.nowMs);
}
export function syncEffectiveExecution(input: {
  coordinatorId: Parameters<typeof core.syncEffectiveExecution>[0];
  sidecarRootPath: Parameters<typeof core.syncEffectiveExecution>[1];
  execution: Parameters<typeof core.syncEffectiveExecution>[2];
  nowMs: Parameters<typeof core.syncEffectiveExecution>[3];
}) {
  return core.syncEffectiveExecution(
    input.coordinatorId,
    input.sidecarRootPath,
    input.execution,
    input.nowMs,
  );
}
export function syncFail(input: {
  coordinatorId: Parameters<typeof core.syncFail>[0];
  sidecarRootPath: Parameters<typeof core.syncFail>[1];
  execution: Parameters<typeof core.syncFail>[2];
  failureKind: Parameters<typeof core.syncFail>[3];
  reason: Parameters<typeof core.syncFail>[4];
  nowMs: Parameters<typeof core.syncFail>[5];
  randomFraction: Parameters<typeof core.syncFail>[6];
}) {
  return core.syncFail(
    input.coordinatorId,
    input.sidecarRootPath,
    input.execution,
    input.failureKind,
    input.reason,
    input.nowMs,
    input.randomFraction,
  );
}
export function syncFlush(input: {
  coordinatorId: Parameters<typeof core.syncFlush>[0];
  libraryId: Parameters<typeof core.syncFlush>[1];
  reason: Parameters<typeof core.syncFlush>[2];
  nowMs: Parameters<typeof core.syncFlush>[3];
}) {
  return core.syncFlush(
    input.coordinatorId,
    input.libraryId,
    input.reason,
    input.nowMs,
  );
}
export function syncRecover(input: {
  coordinatorId: Parameters<typeof core.syncRecover>[0];
  sidecarRootPath: Parameters<typeof core.syncRecover>[1];
  libraryId: Parameters<typeof core.syncRecover>[2];
  nowMs: Parameters<typeof core.syncRecover>[3];
}) {
  return core.syncRecover(
    input.coordinatorId,
    input.sidecarRootPath,
    input.libraryId,
    input.nowMs,
  );
}
export function syncRequest(input: {
  coordinatorId: Parameters<typeof core.syncRequest>[0];
  libraryId: Parameters<typeof core.syncRequest>[1];
  mode: Parameters<typeof core.syncRequest>[2];
  reason: Parameters<typeof core.syncRequest>[3];
  timing: Parameters<typeof core.syncRequest>[4];
  nowMs: Parameters<typeof core.syncRequest>[5];
}) {
  return core.syncRequest(
    input.coordinatorId,
    input.libraryId,
    input.mode,
    input.reason,
    input.timing,
    input.nowMs,
  );
}
export function syncRequestContextualPull(input: {
  coordinatorId: Parameters<typeof core.syncRequestContextualPull>[0];
  sidecarRootPath: Parameters<typeof core.syncRequestContextualPull>[1];
  libraryId: Parameters<typeof core.syncRequestContextualPull>[2];
  reason: Parameters<typeof core.syncRequestContextualPull>[3];
  nowMs: Parameters<typeof core.syncRequestContextualPull>[4];
}) {
  return core.syncRequestContextualPull(
    input.coordinatorId,
    input.sidecarRootPath,
    input.libraryId,
    input.reason,
    input.nowMs,
  );
}
export function syncRunLibrary(input: {
  taskId: Parameters<typeof core.syncRunLibrary>[0];
  access: Parameters<typeof core.syncRunLibrary>[1];
  sidecarRootPath: Parameters<typeof core.syncRunLibrary>[2];
  nowMs: Parameters<typeof core.syncRunLibrary>[3];
  scope: Parameters<typeof core.syncRunLibrary>[4];
  forceCalibre: Parameters<typeof core.syncRunLibrary>[5];
  mode: Parameters<typeof core.syncRunLibrary>[6];
}) {
  return core.syncRunLibrary(
    input.taskId,
    input.access,
    input.sidecarRootPath,
    input.nowMs,
    input.scope,
    input.forceCalibre,
    input.mode,
  );
}
export function syncSetLibraryOnline(input: {
  coordinatorId: Parameters<typeof core.syncSetLibraryOnline>[0];
  libraryId: Parameters<typeof core.syncSetLibraryOnline>[1];
  online: Parameters<typeof core.syncSetLibraryOnline>[2];
  nowMs: Parameters<typeof core.syncSetLibraryOnline>[3];
}) {
  return core.syncSetLibraryOnline(
    input.coordinatorId,
    input.libraryId,
    input.online,
    input.nowMs,
  );
}
