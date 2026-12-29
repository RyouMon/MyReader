import { type QueryClient, useQueryClient } from "@tanstack/react-query"
import { useEffect } from "react"
import { bookFileStateKeys } from "@/hooks/queries/useBookFileState"
import { invalidateFavoriteBookQueries } from "@/hooks/queries/useFavoriteBooksQuery"
import { libraryKeys } from "@/hooks/queries/useLibrariesQuery"
import { readingProgressKeys } from "@/hooks/queries/useReadingProgressQuery"
import { api } from "@/lib/tauri-api"
import { events, subscribe } from "@/lib/tauri-events"
import type { SidecarSyncCompletedEvent } from "@/lib/tauri-specta"
import {
  type SyncStatusObservation,
  useSyncStatusStore,
} from "@/stores/syncStatusStore"

export const SIDECAR_SYNC_COMPLETED_EVENT =
  "myreader:sidecar-sync-completed" as const
export type { SidecarSyncCompletedEvent }

export async function applySidecarSyncCompleted(
  event: SidecarSyncCompletedEvent,
  queryClient: QueryClient,
) {
  window.dispatchEvent(
    new CustomEvent(SIDECAR_SYNC_COMPLETED_EVENT, { detail: event }),
  )
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: libraryKeys.all }),
    queryClient.invalidateQueries({
      queryKey: readingProgressKeys.list(event.libraryId),
    }),
    invalidateFavoriteBookQueries(queryClient, event.libraryId),
    queryClient.invalidateQueries({
      queryKey: bookFileStateKeys.library(event.libraryId),
    }),
  ])
}

export function applySyncStatusObservation(observation: SyncStatusObservation) {
  useSyncStatusStore.getState().observeLibrarySync(observation)
}

export function useSidecarSync() {
  const queryClient = useQueryClient()

  useEffect(() => {
    const handleOnline = () => {
      useSyncStatusStore.getState().setNetworkOnline(true)
      void api.notifySidecarNetworkReconnected()
    }
    const handleOffline = () => {
      useSyncStatusStore.getState().setNetworkOnline(false)
    }
    useSyncStatusStore.getState().setNetworkOnline(navigator.onLine)
    window.addEventListener("online", handleOnline)
    window.addEventListener("offline", handleOffline)
    const stopCompletion = subscribe(events.sidecarSyncCompleted, (payload) => {
      void applySidecarSyncCompleted(payload, queryClient)
    })
    const stopStatus = subscribe(
      events.syncStatusObservation,
      applySyncStatusObservation,
    )

    return () => {
      window.removeEventListener("online", handleOnline)
      window.removeEventListener("offline", handleOffline)
      stopCompletion()
      stopStatus()
    }
  }, [queryClient])
}
