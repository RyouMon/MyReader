import {
  createFileRoute,
  useLocation,
  useNavigate,
} from "@tanstack/react-router"
import { useCallback, useEffect, useRef, useState } from "react"

import { AddLibraryDialog } from "@/components/library/AddLibraryDialog"
import AppSidebar from "@/components/library/AppSidebar"
import LibraryWorkspace from "@/components/library/LibraryWorkspace"
import SettingsActivity from "@/components/settings/SettingsActivity"
import { AppUpdateRuntime } from "@/components/settings/AppUpdateRuntime"
import { SidebarProvider } from "@/components/ui/sidebar"
import { useWindowSizeClass } from "@/hooks/use-window-size-class"
import {
  useAppMenuActionNavigation,
  useSettingsWindowNavigation,
} from "@/hooks/useSettingsWindowNavigation"
import type { SettingsSection } from "@/types/settings"
import {
  parseCatalogLocation,
  type CatalogLocation,
} from "@/lib/catalogLocation"

export const Route = createFileRoute("/_layout")({
  validateSearch: (search): { catalog?: CatalogLocation } => ({
    catalog: parseCatalogLocation(search.catalog),
  }),
  component: Layout,
})

const BOOK_DETAIL_PATH_RE = /^\/book\/([^/]+)$/

function Layout() {
  useSettingsWindowNavigation()
  useAppMenuActionNavigation()
  const location = useLocation()
  const navigate = useNavigate()
  const windowSizeClass = useWindowSizeClass()
  const isLargeWindow = windowSizeClass === "large"
  const [sidebarOpen, setSidebarOpen] = useState(isLargeWindow)
  const [addLibraryOpen, setAddLibraryOpen] = useState(false)
  const settingsOpen = location.pathname === "/settings"
  const settingsSearch = new URLSearchParams(window.location.search)
  const requestedSection = settingsSearch.get("section")
  const settingsSection: SettingsSection =
    requestedSection === "dataSources" ||
    requestedSection === "speech" ||
    requestedSection === "llm" ||
    requestedSection === "aiProviders" ||
    requestedSection === "ttsProviders" ||
    requestedSection === "appearance" ||
    requestedSection === "about"
      ? requestedSection
      : "libraries"
  const returnBookId = settingsSearch.get("returnBookId")?.trim() || null
  const returnFormat = settingsSearch.get("returnFormat")?.trim() || undefined
  const lastWorkspacePathRef = useRef("/")
  const wasLargeWindowRef = useRef<boolean | null>(null)

  useEffect(() => {
    if (wasLargeWindowRef.current === isLargeWindow) return
    wasLargeWindowRef.current = isLargeWindow
    setSidebarOpen(isLargeWindow)
  }, [isLargeWindow])

  useEffect(() => {
    if (settingsOpen) return
    if (
      location.pathname === "/" ||
      BOOK_DETAIL_PATH_RE.test(location.pathname)
    ) {
      lastWorkspacePathRef.current = location.pathname
    }
  }, [location.pathname, settingsOpen])

  const workspacePath = settingsOpen
    ? lastWorkspacePathRef.current
    : location.pathname
  const activeBookId = getBookIdFromPath(workspacePath)

  const closeSettings = useCallback(() => {
    if (returnBookId) {
      navigate({
        to: "/read/$bookId",
        params: { bookId: returnBookId },
        search: returnFormat ? { format: returnFormat } : {},
      })
      return
    }
    const bookId = getBookIdFromPath(lastWorkspacePathRef.current)
    if (bookId) {
      navigate({
        to: "/book/$bookId",
        params: { bookId },
        search: { catalog: location.search.catalog },
      })
      return
    }
    navigate({ to: "/", search: { catalog: location.search.catalog } })
  }, [navigate, returnBookId, returnFormat, location.search.catalog])

  return (
    <SidebarProvider
      open={isLargeWindow && sidebarOpen}
      onOpenChange={(open) => {
        if (isLargeWindow) setSidebarOpen(open)
      }}
      forceCollapsed={!isLargeWindow}
      className="relative h-svh min-h-0 flex-col overflow-hidden"
    >
      <AppUpdateRuntime />
      <LibraryWorkspace
        activeBookId={activeBookId}
        onAddLibrary={() => setAddLibraryOpen(true)}
        sidebar={<AppSidebar onAddLibrary={() => setAddLibraryOpen(true)} />}
        settings={
          settingsOpen ? (
            <SettingsActivity
              onClose={closeSettings}
              onAddLibrary={() => setAddLibraryOpen(true)}
              initialSection={settingsSection}
              onSectionChange={(section) =>
                void navigate({
                  to: "/settings",
                  search: (prev) => ({
                    ...prev,
                    section,
                    ...(returnBookId ? { returnBookId } : {}),
                    ...(returnFormat ? { returnFormat } : {}),
                  }),
                })
              }
            />
          ) : null
        }
      />

      <AddLibraryDialog
        open={addLibraryOpen}
        onOpenChange={setAddLibraryOpen}
      />
    </SidebarProvider>
  )
}

function getBookIdFromPath(pathname: string) {
  return BOOK_DETAIL_PATH_RE.exec(pathname)?.[1] ?? null
}
