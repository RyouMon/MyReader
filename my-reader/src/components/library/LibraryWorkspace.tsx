import { useCatalogWorkspace } from "@/hooks/useCatalogWorkspace"
import { CatalogDirectory } from "./CatalogDirectory"
import type { DesktopTranslationKey } from "@my-reader/i18n/desktop"
import type { CalibreBook } from "@my-reader/tools/types/book"
import type { Library as LibraryRecord } from "@my-reader/tools/types/library"
import {
  isRemoteLibrarySourceType,
  libraryTypeOf,
} from "@my-reader/tools/types/library"
import { useQueryClient } from "@tanstack/react-query"
import { useNavigate } from "@tanstack/react-router"
import { isTauri } from "@tauri-apps/api/core"
import { getCurrentWindow } from "@tauri-apps/api/window"
import { open } from "@tauri-apps/plugin-dialog"
import {
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"
import AppTitleBar from "@/components/common/AppTitleBar"
import LibrarySyncStatus from "@/components/library/LibrarySyncStatus"
import Toolbar from "@/components/library/Toolbar"
import { Button } from "@/components/ui/button"
import { SidebarInset } from "@/components/ui/sidebar"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  type BookFileStateLookup,
  bookFileStateKeys,
  useBookFileStates,
} from "@/hooks/queries/useBookFileState"
import { useBookReadingFormats } from "@/hooks/queries/useBookReadingFormatsQuery"
import { invalidateFavoriteBookQueries } from "@/hooks/queries/useFavoriteBooksQuery"
import {
  libraryKeys,
  useLibrariesQuery,
} from "@/hooks/queries/useLibrariesQuery"
import { localOnlyBookKeys } from "@/hooks/queries/useLocalOnlyBooksQuery"
import { pendingBookUploadKeys } from "@/hooks/queries/usePendingBookUploadsQuery"
import {
  readingProgressKeys,
  useBookReadingProgress,
} from "@/hooks/queries/useReadingProgressQuery"
import { specialBookCollectionKeys } from "@/hooks/queries/useSpecialBookCollectionQuery"
import { useOpenReader } from "@/hooks/reader/useOpenReader"
import { useLibraryCollectionBooks } from "@/hooks/queries/useLibraryCollectionBooks"
import { useWindowSizeClass } from "@/hooks/use-window-size-class"
import { useDebouncedValue } from "@/hooks/useDebouncedValue"
import { resetBrokenCovers } from "@/lib/coverFailureCache"
import { APP_MENU_ACTION_DOM_EVENT } from "@/lib/settingsWindow"
import { api, formatApiError } from "@/lib/tauri-api"
import { errorMessage } from "@/lib/error-presentation"
import { cn } from "@/lib/utils"
import { useAppUiStore } from "@/stores/appUiStore"
import { useLibraryUiStore } from "@/stores/libraryUiStore"
import BookDetailPane from "./BookDetailPane"
import BookDetailTitleBar from "./BookDetailTitleBar"
import { DesktopHomeView } from "./DesktopHomeView"
import {
  LibraryCollectionContent,
  LibraryCollectionEmpty,
} from "./LibraryCollectionContent"

interface LibraryWorkspaceProps {
  activeBookId: string | null
  onAddLibrary: () => void
  sidebar: ReactNode
  settings: ReactNode
}

const EMPTY_SELECTED_FORMATS: Record<string, string> = {}
type DeletableBook = Pick<CalibreBook, "id" | "title">

const SUPPORTED_BOOK_DROP_RE =
  /\.(epub|pdf|cbz|txt|txtz|md|markdown|mobi|azw|azw3|prc|fb2|fbz|html|htm|htmlz)$/i

function useManagedBookDropAndMenuShortcuts(opts: {
  activeLibraryId: string | null
  isManagedLibrary: boolean
  settingsOpen: boolean
  onImportPaths: (paths: string[]) => Promise<void>
  onOpenImportDialog: () => Promise<void>
  onSync: () => Promise<void>
}) {
  const {
    activeLibraryId,
    isManagedLibrary,
    settingsOpen,
    onImportPaths,
    onOpenImportDialog,
    onSync,
  } = opts
  const [dragDroppingBook, setDragDroppingBook] = useState(false)

  useEffect(() => {
    if (!isTauri() || !isManagedLibrary || !activeLibraryId || settingsOpen) {
      setDragDroppingBook(false)
      return
    }
    let canceled = false
    let unlisten: (() => void) | undefined
    void getCurrentWindow()
      .onDragDropEvent(({ payload }) => {
        if (canceled) return
        if (payload.type === "enter" || payload.type === "over") {
          setDragDroppingBook(true)
        } else if (payload.type === "leave") {
          setDragDroppingBook(false)
        } else if (payload.type === "drop") {
          setDragDroppingBook(false)
          const supported = (payload.paths ?? []).filter((p) =>
            SUPPORTED_BOOK_DROP_RE.test(p),
          )
          if (supported.length > 0) void onImportPaths(supported)
        }
      })
      .then((fn) => {
        if (canceled) fn()
        else unlisten = fn
      })
      .catch(() => {})
    return () => {
      canceled = true
      unlisten?.()
    }
  }, [activeLibraryId, isManagedLibrary, onImportPaths, settingsOpen])

  useEffect(() => {
    const onMenuAction = (event: Event) => {
      if (settingsOpen) return
      const action = (event as CustomEvent<string>).detail
      if (action === "import" && isManagedLibrary) {
        void onOpenImportDialog()
      } else if (action === "sync") {
        void onSync()
      } else if (action === "search") {
        document
          .querySelector<HTMLInputElement>(
            '[data-testid="library-titlebar"] input',
          )
          ?.focus()
      }
    }
    window.addEventListener(APP_MENU_ACTION_DOM_EVENT, onMenuAction)
    return () =>
      window.removeEventListener(APP_MENU_ACTION_DOM_EVENT, onMenuAction)
  }, [isManagedLibrary, onOpenImportDialog, onSync, settingsOpen])

  return dragDroppingBook
}

function useManagedBookImporter(opts: {
  activeLibraryId: string | null
  queryClient: ReturnType<typeof useQueryClient>
  refresh: () => void
  t: (key: DesktopTranslationKey) => string
}) {
  const { activeLibraryId, queryClient, refresh, t } = opts
  const [importingBook, setImportingBook] = useState(false)

  const importBookPaths = useCallback(
    async (paths: string[]) => {
      if (importingBook || !activeLibraryId || paths.length === 0) return
      setImportingBook(true)
      const libraryId = activeLibraryId
      let immediateCount = 0
      let queuedCount = 0
      try {
        for (const sourcePath of paths) {
          const outcome = await api.importBook(libraryId, sourcePath, null, [
            t("bookDetail.unknownAuthor"),
          ])
          if (outcome.queued) queuedCount += 1
          else immediateCount += 1
        }
        void queryClient.invalidateQueries({
          queryKey: pendingBookUploadKeys.list(libraryId),
        })
        void queryClient.invalidateQueries({
          queryKey: specialBookCollectionKeys.catalog(libraryId),
        })
        void queryClient.invalidateQueries({
          queryKey: localOnlyBookKeys.status(libraryId),
        })
        if (queuedCount > 0) toast.info(t("library.importQueued"))
        if (immediateCount > 0) {
          void queryClient.invalidateQueries({
            queryKey: ["catalogNavigation", libraryId],
          })
          resetBrokenCovers()
          queryClient.setQueryData<LibraryRecord[]>(
            libraryKeys.all,
            (current) =>
              current?.map((library) =>
                library.id === libraryId
                  ? {
                      ...library,
                      bookCount: library.bookCount + immediateCount,
                    }
                  : library,
              ),
          )
          refresh()
        }
      } catch (error) {
        toast.error(t("library.importFailed"), {
          description: errorMessage(error),
        })
      } finally {
        setImportingBook(false)
      }
    },
    [activeLibraryId, importingBook, queryClient, refresh, t],
  )

  const handleImportBook = useCallback(async () => {
    if (importingBook || !activeLibraryId) return
    try {
      const selected = await open({
        directory: false,
        multiple: true,
        title: t("library.importBook"),
      })
      if (!selected) return
      const paths = (Array.isArray(selected) ? selected : [selected]).filter(
        (p): p is string => typeof p === "string" && p.trim().length > 0,
      )
      await importBookPaths(paths)
    } catch (error) {
      toast.error(t("library.importFailed"), {
        description: errorMessage(error),
      })
    }
  }, [activeLibraryId, importBookPaths, importingBook, t])

  return { importingBook, importBookPaths, handleImportBook }
}

function LibraryPrimaryPaneContent({
  directory,
  showDesktopHome,
  navigation,
  activeLibraryId,
  activeLibrary,
  searchQuery,
  viewMode,
  browseFacet,
  progressByBookId,
  selectedFormatById,
  onOpenReader,
  onOpenDetail,
  onBrowseAllBooks,
  onAddLibrary,
  scrollKey,
  loading,
  displayedError,
  hasNoLibrary,
  onRetryCollection,
  activeCollectionId,
  emptySearch,
  isManagedLibrary,
  importingBook,
  onImportBook,
  displayedBooks,
  displayedTotal,
  onDeleteBook,
  ensureRange,
  fileActionsEnabled,
  activeBookId,
}: {
  directory: ReturnType<typeof useCatalogWorkspace>["directory"]
  showDesktopHome: boolean
  navigation: ReturnType<typeof useCatalogWorkspace>["navigation"]
  activeLibraryId: string | null
  activeLibrary: LibraryRecord | null
  searchQuery: string
  viewMode: ReturnType<typeof useAppUiStore.getState>["libraryViewMode"]
  browseFacet: ReturnType<typeof useCatalogWorkspace>["browseFacet"]
  progressByBookId: ReturnType<typeof useBookReadingProgress>["data"]
  selectedFormatById: Record<string, string>
  onOpenReader: (book: CalibreBook) => void
  onOpenDetail: (book: CalibreBook) => void
  onBrowseAllBooks: () => void
  onAddLibrary: () => void
  scrollKey: string
  loading: boolean
  displayedError: string | null
  hasNoLibrary: boolean
  onRetryCollection: () => void
  activeCollectionId: ReturnType<typeof useCatalogWorkspace>["collectionId"]
  emptySearch: string
  isManagedLibrary: boolean
  importingBook: boolean
  onImportBook: () => Promise<void>
  displayedBooks: Map<number, CalibreBook>
  displayedTotal: number
  onDeleteBook: ((book: DeletableBook) => void) | undefined
  ensureRange: (start: number, end: number) => void
  fileActionsEnabled: boolean
  activeBookId: string | null
}) {
  if (directory) {
    return (
      <CatalogDirectory
        kind={directory}
        navigation={navigation.data}
        libraryId={activeLibraryId}
        search={searchQuery}
        viewMode={viewMode}
        loading={navigation.isLoading}
        error={navigation.error}
        onRetry={() => void navigation.refetch()}
        onSelect={browseFacet}
      />
    )
  }
  if (showDesktopHome) {
    return (
      <DesktopHomeView
        activeLibrary={activeLibrary}
        progressByBookId={progressByBookId ?? {}}
        selectedFormatById={selectedFormatById}
        onOpenReader={onOpenReader}
        onOpenDetail={onOpenDetail}
        onBrowseLibrary={onBrowseAllBooks}
        onAddLibrary={onAddLibrary}
      />
    )
  }
  return (
    <LibraryCollectionContent
      key={scrollKey}
      loading={loading}
      error={displayedError}
      hasNoLibrary={hasNoLibrary}
      onAddLibrary={onAddLibrary}
      onRetry={onRetryCollection}
      emptyState={
        <LibraryCollectionEmpty
          activeCollectionId={activeCollectionId}
          searchQuery={emptySearch}
          isManagedLibrary={isManagedLibrary}
          importingBook={importingBook}
          onImportBook={onImportBook}
          onBrowseAllBooks={onBrowseAllBooks}
        />
      }
      gridProps={{
        scrollKey,
        books: displayedBooks,
        total: displayedTotal,
        libraryId: activeLibraryId,
        onRead: onOpenDetail,
        onOpenReader,
        onDeleteBook,
        ensureRange,
        viewMode,
        fileActionsEnabled,
        selectedFormatById,
        progressByBookId: progressByBookId ?? {},
        activeBookId,
      }}
    />
  )
}

function useLibraryBookDeletion({
  activeBookId,
  activeLibraryId,
  handleBackToList,
  handleCatalogChanged,
  setClosedDetail,
  t,
}: {
  activeBookId: string | null
  activeLibraryId: string | null
  handleBackToList: () => void
  handleCatalogChanged: () => void
  setClosedDetail: React.Dispatch<
    React.SetStateAction<{ bookId: string; libraryId: string | null } | null>
  >
  t: (key: DesktopTranslationKey) => string
}) {
  const [bookPendingDeletion, setBookPendingDeletion] =
    useState<DeletableBook | null>(null)
  const [deletingBook, setDeletingBook] = useState(false)

  const handleDeleteBook = useCallback(async () => {
    if (!bookPendingDeletion || deletingBook) return

    setDeletingBook(true)
    try {
      await api.deleteBook(activeLibraryId, bookPendingDeletion.id)
      setClosedDetail((detail) =>
        detail?.libraryId === activeLibraryId &&
        detail.bookId === String(bookPendingDeletion.id)
          ? null
          : detail,
      )
      setBookPendingDeletion(null)
      if (String(bookPendingDeletion.id) === activeBookId) {
        handleBackToList()
      }
      handleCatalogChanged()
    } catch (error) {
      toast.error(t("bookDetail.deleteBookFailed"), {
        description: errorMessage(error),
      })
    } finally {
      setDeletingBook(false)
    }
  }, [
    activeBookId,
    activeLibraryId,
    bookPendingDeletion,
    deletingBook,
    handleBackToList,
    handleCatalogChanged,
    setClosedDetail,
    t,
  ])

  return {
    bookPendingDeletion,
    setBookPendingDeletion,
    deletingBook,
    handleDeleteBook,
  }
}

function deriveWorkspaceFlags({
  activeLibrary,
  activeLibraryId,
  closedDetail,
  directory,
  displayedError,
  displayedLoading,
  displayedTotal,
  homeActive,
  libLoading,
  settings,
  showDetailPane,
  showListPane,
  tokensLength,
}: {
  activeLibrary: LibraryRecord | null
  activeLibraryId: string | null
  closedDetail: { bookId: string; libraryId: string | null } | null
  directory: string | undefined
  displayedError: unknown
  displayedLoading: boolean
  displayedTotal: number
  homeActive: boolean
  libLoading: boolean
  settings: React.ReactNode
  showDetailPane: boolean
  showListPane: boolean
  tokensLength: number
}) {
  const isManagedLibrary = Boolean(
    activeLibrary && libraryTypeOf(activeLibrary) === "myreader",
  )
  const isRemoteLibrary = isRemoteLibrarySourceType(activeLibrary?.sourceType)
  const loading = libLoading || displayedLoading
  const shouldFetchFileStates =
    isRemoteLibrary && !loading && !displayedError && displayedTotal > 0
  const showDesktopHome = homeActive && !directory && tokensLength === 0
  const showToolbar = showListPane && !showDesktopHome
  const hasClosedDetail = Boolean(
    closedDetail && closedDetail.libraryId === activeLibraryId,
  )
  return {
    isManagedLibrary,
    isRemoteLibrary,
    fileActionsEnabled: isRemoteLibrary,
    loading,
    shouldFetchFileStates,
    showDesktopHome,
    showToolbar,
    showDetailTitleBar: showDetailPane || hasClosedDetail,
    settingsInert: settings ? ("" as const) : undefined,
    settingsAriaHidden: Boolean(settings) || undefined,
  }
}

export default function LibraryWorkspace({
  activeBookId,
  onAddLibrary,
  sidebar,
  settings,
}: LibraryWorkspaceProps) {
  const { t } = useTranslation()
  const { data: libraries = [], isLoading: libLoading } = useLibrariesQuery()
  const activeLibraryId = useLibraryUiStore((s) => s.activeLibraryId)
  const homeActive = useLibraryUiStore((s) => s.homeActive)
  const setActiveCollectionId = useLibraryUiStore(
    (s) => s.setActiveCollectionId,
  )
  const {
    catalog,
    tokens,
    directory,
    collectionId: activeCollectionId,
    searchQuery,
    sortBy,
    setSearchQuery,
    setSortBy,
    browseFacet,
    onBack,
    setTokens,
    emptySearch,
    scrollKey,
    navigation,
  } = useCatalogWorkspace(activeLibraryId)
  const activeLibrary = libraries.find((l) => l.id === activeLibraryId) ?? null
  const isManagedLibrary = Boolean(
    activeLibrary && libraryTypeOf(activeLibrary) === "myreader",
  )
  const isRemoteLibrary = isRemoteLibrarySourceType(activeLibrary?.sourceType)
  const { data: selectedFormatById = EMPTY_SELECTED_FORMATS } =
    useBookReadingFormats(activeLibraryId)
  const { data: progressByBookId = {} } =
    useBookReadingProgress(activeLibraryId)
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const openReader = useOpenReader()
  const windowSizeClass = useWindowSizeClass()
  const [detailBackdropHost, setDetailBackdropHost] =
    useState<HTMLDivElement | null>(null)
  const [closedDetail, setClosedDetail] = useState<{
    bookId: string
    libraryId: string | null
  } | null>(null)

  const viewMode = useAppUiStore((s) => s.libraryViewMode)
  const setViewMode = useAppUiStore((s) => s.setLibraryViewMode)
  const detailFullScreen = useAppUiStore((s) => s.detailFullScreen)
  const setDetailFullScreen = useAppUiStore((s) => s.setDetailFullScreen)
  const {
    isSplitMode,
    showListPane,
    listPaneClassName,
    isDetailOverlay,
    showDetailPane,
    forceNarrowDetailHero,
    canToggleDetailFullScreen,
  } = getWorkspaceLayout(activeBookId, windowSizeClass, detailFullScreen)

  const debouncedSearch = useDebouncedValue(searchQuery, 300)
  const {
    collection,
    isPaginatedCollection,
    refreshCatalog: refresh,
  } = useLibraryCollectionBooks({
    libraryId: activeLibraryId,
    collectionId: activeCollectionId,
    sortBy,
    search: debouncedSearch,
    tokens,
    selectedFormatById,
    isManagedLibrary,
    isRemoteLibrary,
  })
  const {
    books: displayedBooks,
    total: displayedTotal,
    initialLoading: displayedLoading,
    error: displayedError,
  } = collection
  const {
    fileActionsEnabled,
    loading,
    shouldFetchFileStates,
    showDesktopHome,
    showToolbar,
    showDetailTitleBar,
    settingsInert,
    settingsAriaHidden,
  } = deriveWorkspaceFlags({
    activeLibrary,
    activeLibraryId,
    closedDetail,
    directory,
    displayedError,
    displayedLoading,
    displayedTotal,
    homeActive,
    libLoading,
    settings,
    showDetailPane,
    showListPane,
    tokensLength: tokens.length,
  })
  const fileStateLookups = useMemo<BookFileStateLookup[]>(() => {
    if (!activeLibraryId || !fileActionsEnabled) return []

    return Array.from(displayedBooks.values(), (book) => ({
      bookId: book.id,
      format: selectedFormatById[String(book.id)] ?? book.preferredFormat,
    }))
  }, [activeLibraryId, displayedBooks, fileActionsEnabled, selectedFormatById])
  useBookFileStates(activeLibraryId, fileStateLookups, shouldFetchFileStates)

  const handleCatalogChanged = useCallback(() => {
    resetBrokenCovers()
    void queryClient.invalidateQueries({
      queryKey: ["catalogNavigation", activeLibraryId],
    })
    void queryClient.invalidateQueries({ queryKey: libraryKeys.all })
    if (activeLibraryId) {
      void invalidateFavoriteBookQueries(queryClient, activeLibraryId)
      void queryClient.invalidateQueries({
        queryKey: specialBookCollectionKeys.catalog(activeLibraryId),
      })
      void queryClient.invalidateQueries({
        queryKey: localOnlyBookKeys.status(activeLibraryId),
      })
    }
    if (isPaginatedCollection) refresh()
  }, [activeLibraryId, isPaginatedCollection, queryClient, refresh])

  const handleRefresh = async () => {
    if (!activeLibraryId) return
    try {
      await api.syncDbForLibrary(activeLibraryId)
      resetBrokenCovers()
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: ["catalogNavigation", activeLibraryId],
        }),
        queryClient.invalidateQueries({
          queryKey: libraryKeys.all,
        }),
        queryClient.invalidateQueries({
          queryKey: readingProgressKeys.list(activeLibraryId),
        }),
        invalidateFavoriteBookQueries(queryClient, activeLibraryId),
        queryClient.invalidateQueries({
          queryKey: specialBookCollectionKeys.catalog(activeLibraryId),
        }),
        queryClient.invalidateQueries({
          queryKey: bookFileStateKeys.library(activeLibraryId),
        }),
        queryClient.invalidateQueries({
          queryKey: pendingBookUploadKeys.list(activeLibraryId),
        }),
        queryClient.invalidateQueries({
          queryKey: localOnlyBookKeys.status(activeLibraryId),
        }),
      ])
      if (activeLibrary && libraryTypeOf(activeLibrary) !== "myreader") {
        refresh()
      }
    } catch (e) {
      console.error(
        `Failed to sync db. library id: "${activeLibraryId}", error: ${formatApiError(e)}`,
      )
    }
  }

  const { importingBook, importBookPaths, handleImportBook } =
    useManagedBookImporter({
      activeLibraryId,
      queryClient,
      refresh,
      t,
    })

  const dragDroppingBook = useManagedBookDropAndMenuShortcuts({
    activeLibraryId,
    isManagedLibrary,
    settingsOpen: Boolean(settings),
    onImportPaths: importBookPaths,
    onOpenImportDialog: handleImportBook,
    onSync: handleRefresh,
  })

  const handleBackToList = useCallback(() => {
    void navigate({
      to: "/",
      replace: true,
      search: { catalog },
    })
  }, [catalog, navigate])

  function handleOpenReader(book: CalibreBook) {
    void openReader({
      bookId: book.id,
      format: selectedFormatById[String(book.id)] ?? undefined,
      title: book.title,
    })
  }

  function handleOpenDetail(book: CalibreBook) {
    void navigate({
      to: "/book/$bookId",
      params: { bookId: String(book.id) },
      replace: true,
      search: { catalog },
    })
  }

  function handleToggleDetail() {
    if (activeBookId) {
      setClosedDetail({ bookId: activeBookId, libraryId: activeLibraryId })
      handleBackToList()
    } else if (closedDetail?.libraryId === activeLibraryId) {
      void navigate({
        to: "/book/$bookId",
        params: { bookId: closedDetail.bookId },
        replace: true,
        search: { catalog },
      })
    }
  }

  const handleBrowseAllBooks = useCallback(() => {
    setActiveCollectionId("all")
    navigate({ to: "/" })
  }, [navigate, setActiveCollectionId])

  const {
    bookPendingDeletion,
    setBookPendingDeletion,
    deletingBook,
    handleDeleteBook,
  } = useLibraryBookDeletion({
    activeBookId,
    activeLibraryId,
    handleBackToList,
    handleCatalogChanged,
    setClosedDetail,
    t,
  })

  return (
    <section
      className={cn(
        "flex min-h-0 flex-1 flex-col overflow-hidden bg-background",
        isSplitMode && "[&_[data-testid=library-scroll]]:px-5",
      )}
    >
      <AppTitleBar
        showSidebarToggle={!settings}
        detailVisible={showDetailPane}
        libraryControls={
          showToolbar ? (
            <Toolbar
              directory={directory}
              onBack={onBack}
              tokens={tokens}
              navigation={navigation.data}
              onTokensChange={setTokens}
              searchQuery={searchQuery}
              onSearchChange={setSearchQuery}
              viewMode={viewMode}
              onViewModeChange={setViewMode}
              sortBy={sortBy}
              onSortChange={setSortBy}
              canImportBook={isManagedLibrary}
              importingBook={importingBook}
              onImportBook={() => void handleImportBook()}
            />
          ) : null
        }
        detailControls={
          showDetailTitleBar ? (
            <BookDetailTitleBar
              onBackToList={handleBackToList}
              fullScreenAvailable={canToggleDetailFullScreen}
              detailFullScreen={detailFullScreen}
              onToggleDetailFullScreen={() =>
                setDetailFullScreen(!detailFullScreen)
              }
              detailVisible={showDetailPane}
              onToggleDetail={handleToggleDetail}
            />
          ) : null
        }
      />
      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        <div
          className="flex min-h-0 min-w-0 flex-1 overflow-hidden"
          aria-hidden={settingsAriaHidden}
          {...(settingsInert !== undefined
            ? ({ inert: settingsInert } as Record<string, unknown>)
            : {})}
        >
          {sidebar}
          <SidebarInset className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
            <div
              ref={setDetailBackdropHost}
              className="relative isolate flex min-h-0 flex-1 overflow-hidden"
              data-testid="library-content"
            >
              <div
                data-testid="library-pane"
                aria-hidden={!showListPane}
                className={listPaneClassName}
              >
                <LibraryPrimaryPaneContent
                  directory={directory}
                  showDesktopHome={showDesktopHome}
                  navigation={navigation}
                  activeLibraryId={activeLibraryId}
                  activeLibrary={activeLibrary}
                  searchQuery={searchQuery}
                  viewMode={viewMode}
                  browseFacet={browseFacet}
                  progressByBookId={progressByBookId}
                  selectedFormatById={selectedFormatById}
                  onOpenReader={handleOpenReader}
                  onOpenDetail={handleOpenDetail}
                  onBrowseAllBooks={handleBrowseAllBooks}
                  onAddLibrary={onAddLibrary}
                  scrollKey={scrollKey}
                  loading={loading}
                  displayedError={displayedError}
                  hasNoLibrary={libraries.length === 0}
                  onRetryCollection={collection.refresh}
                  activeCollectionId={activeCollectionId}
                  emptySearch={emptySearch}
                  isManagedLibrary={isManagedLibrary}
                  importingBook={importingBook}
                  onImportBook={handleImportBook}
                  displayedBooks={displayedBooks}
                  displayedTotal={displayedTotal}
                  onDeleteBook={
                    isManagedLibrary ? setBookPendingDeletion : undefined
                  }
                  ensureRange={collection.ensureRange}
                  fileActionsEnabled={fileActionsEnabled}
                  activeBookId={activeBookId}
                />
              </div>

              {showDetailPane ? (
                <aside
                  className={cn(
                    "flex min-w-0 flex-1 flex-col p-0",
                    isSplitMode && "w-1/2 flex-none",
                    isDetailOverlay
                      ? "absolute inset-0 z-20"
                      : "relative z-10 animate-in fade-in-0 duration-150",
                  )}
                  data-testid="book-detail-shell"
                >
                  <BookDetailPane
                    bookId={activeBookId!}
                    onBrowse={browseFacet}
                    onBackToList={handleBackToList}
                    forceNarrowHero={forceNarrowDetailHero}
                    wideBackdropHost={detailBackdropHost}
                    onLibraryChanged={handleCatalogChanged}
                    onDeleteBook={setBookPendingDeletion}
                  />
                </aside>
              ) : null}
              {dragDroppingBook ? (
                <div className="pointer-events-none absolute inset-3 z-40 flex items-center justify-center rounded-xl border-2 border-dashed border-primary bg-primary-soft/80 backdrop-blur-xs">
                  <span className="rounded-md bg-card px-4 py-2 text-sm font-medium text-primary shadow-sm">
                    {t("library.importBook")}
                  </span>
                </div>
              ) : null}
            </div>

            <LibraryStatusBar
              activeLibrary={activeLibrary}
              onSync={handleRefresh}
            />
          </SidebarInset>
        </div>
        {settings ? (
          <div className="absolute inset-0 z-50 bg-background animate-in fade-in-0 duration-150">
            {settings}
          </div>
        ) : null}
      </div>

      <DeleteBookDialog
        book={bookPendingDeletion}
        deleting={deletingBook}
        onDismiss={() => setBookPendingDeletion(null)}
        onConfirm={handleDeleteBook}
      />
    </section>
  )
}

function LibraryStatusBar({
  activeLibrary,
  onSync,
}: {
  activeLibrary: LibraryRecord | null
  onSync: () => Promise<void>
}) {
  const { t } = useTranslation()

  return (
    <footer className="flex h-8 shrink-0 items-center justify-between border-t border-border bg-background px-2 pb-px text-xs text-muted-foreground">
      <span>
        {activeLibrary?.name ?? t("sidebar.noLibrary")} /{" "}
        {t("library.collections.bookCount", {
          count: activeLibrary?.bookCount ?? 0,
        })}
      </span>
      <LibrarySyncStatus library={activeLibrary} onSync={onSync} />
    </footer>
  )
}

function getWorkspaceLayout(
  activeBookId: string | null,
  windowSizeClass: ReturnType<typeof useWindowSizeClass>,
  detailFullScreen: boolean,
) {
  const isSmallWindow = windowSizeClass === "small"
  const isMediumWindow = windowSizeClass === "medium"
  const isSplitMode = Boolean(
    activeBookId && !isSmallWindow && !detailFullScreen,
  )
  const showListPane = !activeBookId || isSplitMode
  const keepsListSplitGeometry = Boolean(activeBookId && !isSmallWindow)
  const isDetailOverlay = Boolean(activeBookId && !showListPane)
  const showDetailPane = Boolean(activeBookId)
  const forceNarrowDetailHero = isSmallWindow || (isSplitMode && isMediumWindow)
  const canToggleDetailFullScreen = Boolean(activeBookId && !isSmallWindow)

  const listPaneClassName = cn(
    "flex min-w-0 flex-1 flex-col",
    showListPane
      ? "relative z-10"
      : "pointer-events-none invisible absolute top-0 bottom-0 start-0 z-0 h-full",
    keepsListSplitGeometry
      ? "w-1/2 max-w-none flex-none shrink-0"
      : showListPane
        ? "flex-1"
        : "end-0",
  )

  return {
    isSplitMode,
    showListPane,
    listPaneClassName,
    isDetailOverlay,
    showDetailPane,
    forceNarrowDetailHero,
    canToggleDetailFullScreen,
  }
}

function DeleteBookDialog({
  book,
  deleting,
  onDismiss,
  onConfirm,
}: {
  book: DeletableBook | null
  deleting: boolean
  onDismiss: () => void
  onConfirm: () => Promise<void>
}) {
  const { t } = useTranslation()
  return (
    <Dialog
      open={book != null}
      onOpenChange={(open) => {
        if (!open && !deleting) onDismiss()
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {t("bookDetail.deleteBookTitle", {
              title: book?.title ?? "",
            })}
          </DialogTitle>
          <DialogDescription>
            {t("bookDetail.deleteBookDescription")}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            disabled={deleting}
            onClick={() => onDismiss()}
          >
            {t("common.cancel")}
          </Button>
          <Button
            type="button"
            variant="destructive"
            disabled={deleting}
            onClick={() => void onConfirm()}
          >
            {deleting
              ? t("bookDetail.deletingBook")
              : t("bookDetail.confirmDeleteBook")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
