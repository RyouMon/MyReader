import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { emit } from "@tauri-apps/api/event"
import { mockIPC } from "@tauri-apps/api/mocks"
import { renderHook } from "@testing-library/react"
import { createElement } from "react"
import { describe, expect, it, vi } from "vitest"
import { bookFileStateKeys } from "@/hooks/queries/useBookFileState"
import { favoriteBookKeys } from "@/hooks/queries/useFavoriteBooksQuery"
import { libraryKeys } from "@/hooks/queries/useLibrariesQuery"
import { readingProgressKeys } from "@/hooks/queries/useReadingProgressQuery"
import {
  SIDECAR_SYNC_COMPLETED_EVENT,
  type SidecarSyncCompletedEvent,
  useSidecarSync,
} from "@/hooks/useSidecarSync"
import {
  type SyncStatusObservation,
  useSyncStatusStore,
} from "@/stores/syncStatusStore"

function mountSyncEvents(client = new QueryClient()) {
  mockIPC(() => undefined, { shouldMockEvents: true })
  return renderHook(useSidecarSync, {
    wrapper: ({ children }) =>
      createElement(QueryClientProvider, { client }, children),
  })
}

describe("sidecar sync events", () => {
  it("should invalidate synced library data when a full pull completes", async () => {
    const queryClient = new QueryClient()
    queryClient.setQueryData(libraryKeys.all, [
      { id: "library-1", bookCount: 1 },
    ])
    const progressKey = readingProgressKeys.list("library-1")
    const favoriteKey = favoriteBookKeys.list("library-1")
    const fileStateKey = bookFileStateKeys.detail("library-1", 42, "EPUB")
    const otherFileStateKey = bookFileStateKeys.detail("library-2", 42, "EPUB")
    queryClient.setQueryData(progressKey, {})
    queryClient.setQueryData(favoriteKey, [])
    queryClient.setQueryData(fileStateKey, {
      path: "Books/book-42/book.epub",
      localState: "present",
      localSize: 1024,
    })
    queryClient.setQueryData(otherFileStateKey, {
      path: "Books/book-42/book.epub",
      localState: "present",
      localSize: 1024,
    })
    const onCompleted = vi.fn()
    window.addEventListener(SIDECAR_SYNC_COMPLETED_EVENT, onCompleted)

    const { unmount } = mountSyncEvents(queryClient)
    const completion: SidecarSyncCompletedEvent = {
      libraryId: "library-1",
      mode: "full",
      readingPositions: [],
      pushed: 0,
      pulled: 1,
    }
    await emit("sidecar_sync_completed", completion)

    expect(queryClient.getQueryState(progressKey)?.isInvalidated).toBe(true)
    expect(queryClient.getQueryState(libraryKeys.all)?.isInvalidated).toBe(true)
    expect(queryClient.getQueryState(favoriteKey)?.isInvalidated).toBe(true)
    expect(queryClient.getQueryState(fileStateKey)?.isInvalidated).toBe(true)
    expect(queryClient.getQueryState(otherFileStateKey)?.isInvalidated).toBe(
      false,
    )
    expect(onCompleted).toHaveBeenCalledTimes(1)
    unmount()
    await emit("sidecar_sync_completed", completion)
    expect(onCompleted).toHaveBeenCalledTimes(1)
    window.removeEventListener(SIDECAR_SYNC_COMPLETED_EVENT, onCompleted)
  })

  it("should write backend sync observations to the matching library status", async () => {
    useSyncStatusStore.setState({
      librarySyncActivityById: {},
      librarySyncHistoryById: {},
      librarySyncTransientResultById: {},
    })

    const { unmount } = mountSyncEvents()
    await emit<SyncStatusObservation>("sync_status_observation", {
      type: "started",
      libraryId: "library-1",
      taskId: "task-1",
      startedAt: 100,
      reason: "local_change",
    })
    await emit<SyncStatusObservation>("sync_status_observation", {
      type: "progress",
      libraryId: "library-1",
      taskId: "task-1",
      stage: "pushing",
      completed: 1,
      total: 3,
    })

    expect(
      useSyncStatusStore.getState().librarySyncActivityById["library-1"],
    ).toMatchObject({
      taskId: "task-1",
      stage: "pushing",
      completed: 1,
      total: 3,
      reason: "local_change",
    })
    unmount()
  })
})
