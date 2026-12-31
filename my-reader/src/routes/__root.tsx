import {
  createRootRoute,
  type ErrorComponentProps,
  Outlet,
} from "@tanstack/react-router"
import { useTranslation } from "react-i18next"

import { AppUiPreferencesSync } from "@/components/AppUiPreferencesSync"
import { Button } from "@/components/ui/button"
import { Toaster } from "@/components/ui/sonner"
import { useReadingProgressEvents } from "@/hooks/queries/useReadingProgressQuery"
import { useBookUploadProgressEvents } from "@/hooks/useBookUploadProgress"
import { useDownloadProgressEvents } from "@/hooks/useDownloadProgress"
import { useSidecarSync } from "@/hooks/useSidecarSync"
import { errorMessage } from "@/lib/error-presentation"

function RootShell() {
  useDownloadProgressEvents()
  useBookUploadProgressEvents()
  useReadingProgressEvents()
  useSidecarSync()
  return (
    <>
      <AppUiPreferencesSync />
      <Outlet />
      <Toaster position="bottom-right" />
    </>
  )
}

function RootErrorShell({ error, reset }: ErrorComponentProps) {
  const { t } = useTranslation()
  return (
    <div className="flex h-svh w-full flex-col bg-background text-foreground">
      <header
        data-tauri-drag-region
        className="flex h-11 shrink-0 select-none items-center border-b border-border bg-background px-4"
      />
      <main className="flex flex-1 flex-col items-center justify-center gap-4 p-8 text-center">
        <h1 className="text-base font-semibold text-foreground">
          {t("reader.loadFailed")}
        </h1>
        <p className="max-w-md select-text break-words text-sm text-muted-foreground">
          {errorMessage(error)}
        </p>
        <Button size="sm" onClick={() => reset()}>
          {t("common.retry")}
        </Button>
      </main>
    </div>
  )
}

export const Route = createRootRoute({
  component: RootShell,
  errorComponent: RootErrorShell,
})
