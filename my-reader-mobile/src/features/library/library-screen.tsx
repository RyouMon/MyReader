import { useCatalogSearch } from "./hooks/use-catalog-search"
import { useCatalogSearchPresentation } from "./hooks/use-catalog-search-presentation"
import { type CatalogToken } from "@my-reader/tools/catalog-navigation"
import { CatalogTokenField } from "./components/catalog-token-field"
import { CatalogSuggestionsHost } from "./components/catalog-suggestions-overlay"
import { errorMessage } from "@/src/i18n/error-message"
import {
  Profiler,
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
} from "react"

import {
  FlashList,
  type FlashListRef,
  type ListRenderItemInfo,
  type ViewToken,
} from "@shopify/flash-list"
import { router, Stack, useIsFocused } from "expo-router"
import { useTranslation } from "react-i18next"
import {
  Dimensions,
  PixelRatio,
  Platform,
  View,
  useWindowDimensions,
} from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import type { BuiltInBookCollectionId } from "@my-reader/tools/types/book-collection"
import { libraryTypeOf } from "@my-reader/tools/types/library"

import Book2Icon from "@/assets/icons/book_2.xml"
import { showErrorAlert } from "@/src/constants/alert-with-status-bar"
import {
  COVER_THUMBNAIL_DISPLAY_LOOKAROUND_GRID_ROWS,
  COVER_THUMBNAIL_DISPLAY_LOOKAROUND_LIST_ITEMS,
  COVER_THUMBNAIL_INITIAL_GRID_ROWS,
  COVER_THUMBNAIL_INITIAL_IDLE_DELAY_MS,
  COVER_THUMBNAIL_INITIAL_LIST_ITEMS,
  COVER_THUMBNAIL_SCROLL_QUIET_DELAY_MS,
  COVER_THUMBNAIL_VIEWABILITY_CONFIG,
  LIBRARY_GRID_CARD_GAP,
  LIBRARY_GRID_CARD_META_HEIGHT,
  LIBRARY_GRID_CELL_CONTAINER_STYLE,
  LIBRARY_GRID_DRAW_DISTANCE_ROWS,
  LIBRARY_GRID_PADDING_X,
  LIBRARY_LIST_DRAW_DISTANCE_ROWS,
  LIBRARY_LIST_MAINTAIN_VISIBLE_CONTENT_POSITION,
  LIBRARY_LIST_PADDING_X,
  LIBRARY_LIST_ROW_ESTIMATED_HEIGHT,
  LIBRARY_LIST_SCROLL_EVENT_THROTTLE_MS,
} from "@/src/config/library-list-performance"
import {
  DEVELOPER_TOOLS_ENABLED,
  LIBRARY_CARD_SEGMENT_PROFILER_ENABLED,
} from "@/src/constants/developer-tools"
import { coverLoadingSkeletonColor } from "@/src/design/cover-skeleton"
import { useThemePalette } from "@/src/design/tokens"

import { EmptyState, PrimaryButton, Screen } from "@/src/components"
import { importBookFromPicker } from "@/src/domain/library/hooks/library-actions"
import { useSyncLibrary } from "@/src/domain/sync/hooks/use-sync-library"
import { useBookReadingFormat } from "@/src/domain/library/hooks/use-book-reading-format"
import { useFavoriteBooks } from "@/src/domain/library/hooks/use-favorite-books"
import { useRecentlyReadBooks } from "@/src/domain/library/hooks/use-recently-read-books"
import type { BookItem } from "@/src/domain/types"
import { isRemoteSourceType } from "@/src/domain/types"
import {
  BookCard,
  BookRow,
  LibrarySkeletonContent,
  type BookCardChrome,
} from "@/src/features/library/components/books"
import { NoLibraryEmptyState } from "@/src/features/library/components/no-library-empty-state"
import { getBookCardCoverHeight } from "@/src/features/library/components/books/book-card"
import {
  BOOK_ROW_COVER_HEIGHT,
  BOOK_ROW_COVER_WIDTH,
} from "@/src/features/library/components/books/book-row"
import {
  defaultSortOptionForCollection,
  useBooksForCollection,
  type SortOption,
} from "@/src/features/library/hooks/use-books-for-collection"
import { useBookReadingProgress } from "@/src/domain/library/hooks/use-book-reading-progress"
import { useLibraryHeaderChrome } from "@/src/features/library/hooks/use-library-header-chrome"
import { useLibraryListPerformanceProfiler } from "@/src/features/library/hooks/use-library-list-performance-profiler"
import { useSearchQuery } from "@/src/features/library/hooks/use-search-query"
import { useCoverThumbnails } from "@/src/features/library/hooks/use-cover-thumbnails"
import {
  useBooks,
  usePendingBookImports,
} from "@/src/features/library/hooks/useLibraryQuery"
import {
  resolveCoverThumbnailBookIds,
  resolveInitialCoverThumbnailBookIds,
} from "@/src/features/library/utils/cover-thumbnail-window"
import {
  resolveFullscreenGridCoverThumbnailSizes,
  resolveLibraryGridCardWidth,
  resolveLibraryGridColumns,
  useMeasuredGridWidth,
} from "@/src/features/library/utils/cover-thumbnail-profiles"
import { buildLibraryBookCellMetaById } from "@/src/features/library/utils/library-book-cell-meta"
import { resolveLibraryScreenVariant } from "@/src/features/library/utils/resolve-library-screen-variant"
import { useLibraryBookMeta } from "@/src/hooks/use-library-book-meta"
import { useAppStore } from "@/src/store/app-store"
import { useBookActions } from "./hooks/use-book-actions"

const EMPTY_TOKENS: CatalogToken[] = []

type LibraryScreenProps = {
  initialSearchOpen?: boolean
  onSearchClose?: () => void
  initialTokens?: CatalogToken[]
  libraryId?: string
  collectionId: BuiltInBookCollectionId
}

function getInitialCoverThumbnailItemCount(
  isGridView: boolean,
  gridColumns: number,
): number {
  return isGridView
    ? gridColumns * COVER_THUMBNAIL_INITIAL_GRID_ROWS
    : COVER_THUMBNAIL_INITIAL_LIST_ITEMS
}

function getCoverThumbnailDisplayLookaroundItemCount(
  isGridView: boolean,
  gridColumns: number,
): number {
  return isGridView
    ? gridColumns * COVER_THUMBNAIL_DISPLAY_LOOKAROUND_GRID_ROWS
    : COVER_THUMBNAIL_DISPLAY_LOOKAROUND_LIST_ITEMS
}

function getInitialCoverThumbnailDisplayItemCount(
  isGridView: boolean,
  gridColumns: number,
): number {
  return (
    getInitialCoverThumbnailItemCount(isGridView, gridColumns) +
    getCoverThumbnailDisplayLookaroundItemCount(isGridView, gridColumns)
  )
}

function getLibraryListDrawDistance(isGridView: boolean, cardWidth: number) {
  if (!isGridView) {
    return LIBRARY_LIST_ROW_ESTIMATED_HEIGHT * LIBRARY_LIST_DRAW_DISTANCE_ROWS
  }

  // `drawDistance` is only the FlashList render buffer. Thumbnail work has its
  // own visible-priority/background queues so a larger render buffer does not
  // directly start more decode/resize work during scroll.
  const gridRowHeight =
    getBookCardCoverHeight(cardWidth) +
    LIBRARY_GRID_CARD_META_HEIGHT +
    LIBRARY_GRID_CARD_GAP
  return Math.round(gridRowHeight * LIBRARY_GRID_DRAW_DISTANCE_ROWS)
}

function sameStringSet(left: Set<string>, right: Set<string>): boolean {
  if (left.size !== right.size) return false
  for (const value of left) {
    if (!right.has(value)) return false
  }
  return true
}

type LibraryItemSeparator = NonNullable<
  ComponentProps<typeof FlashList<BookItem>>["ItemSeparatorComponent"]
>

const SeparatorGrid = memo(function SeparatorGrid() {
  return <View style={{ height: LIBRARY_GRID_CARD_GAP }} />
}) as LibraryItemSeparator
const SeparatorList = memo(function SeparatorList() {
  return null
}) as LibraryItemSeparator

function LibraryEmptyContent({
  isLoadingNewContent,
  viewMode,
  cardWidth,
  gridColumns,
  booksError,
  refetchBooks,
  emptyState,
  isManagedLibrary,
  showsEmptyLibraryState,
  showsBrowseAllBooksAction,
  handleImportBook,
  handleBrowseAllBooks,
}: {
  isLoadingNewContent: boolean
  viewMode: ComponentProps<typeof LibrarySkeletonContent>["viewMode"]
  cardWidth: number
  gridColumns: number
  booksError: Error | null
  refetchBooks: () => unknown
  emptyState: ComponentProps<typeof EmptyState>
  isManagedLibrary: boolean
  showsEmptyLibraryState: boolean
  showsBrowseAllBooksAction: boolean
  handleImportBook: () => void
  handleBrowseAllBooks: () => void
}) {
  const { t } = useTranslation()
  if (isLoadingNewContent)
    return (
      <LibrarySkeletonContent
        viewMode={viewMode}
        cardWidth={cardWidth}
        gridColumns={gridColumns}
        gridGap={LIBRARY_GRID_CARD_GAP}
        listPaddingX={LIBRARY_LIST_PADDING_X}
      />
    )
  if (booksError)
    return (
      <EmptyState
        title={t("library.loadError.title")}
        detail={errorMessage(booksError)}
        action={
          <PrimaryButton
            title={t("errorBoundary.retry")}
            onPress={() => void refetchBooks()}
          />
        }
        icon={{
          ios: "exclamationmark.triangle.fill",
          android: "warning",
        }}
      />
    )
  return (
    <EmptyState
      title={emptyState.title}
      detail={emptyState.detail}
      icon={emptyState.icon}
      action={
        isManagedLibrary && showsEmptyLibraryState ? (
          <PrimaryButton
            title={t("library.importBook")}
            onPress={handleImportBook}
          />
        ) : showsBrowseAllBooksAction ? (
          <PrimaryButton
            title={t("library.browseAllBooks")}
            onPress={handleBrowseAllBooks}
          />
        ) : undefined
      }
    />
  )
}

function LibraryUnavailableContent({
  variant,
}: {
  variant: Exclude<ReturnType<typeof resolveLibraryScreenVariant>, "loaded">
}) {
  const { t } = useTranslation()
  if (variant === "loading") {
    return (
      <>
        <Screen>
          <EmptyState
            title={t("library.loading.title")}
            detail={t("library.loading.detail")}
            icon={{ ios: "hourglass", android: "hourglass-empty" }}
          />
        </Screen>
      </>
    )
  }

  if (variant === "invalid") {
    return (
      <>
        <Screen>
          <EmptyState
            title={t("library.notFound.title")}
            detail={t("library.notFound.detail")}
            icon={{ ios: "exclamationmark.triangle.fill", android: "warning" }}
          />
        </Screen>
      </>
    )
  }

  if (variant === "empty") {
    return (
      <>
        <Screen>
          <NoLibraryEmptyState />
        </Screen>
      </>
    )
  }

  if (variant === "unselected") {
    return (
      <>
        <Screen>
          <EmptyState
            title={t("library.unselected.title")}
            detail={t("library.unselected.detail")}
            icon={{ ios: "list.bullet.rectangle", android: "list" }}
          />
        </Screen>
      </>
    )
  }

  return null
}

export default function LibraryScreen({
  initialSearchOpen = false,
  onSearchClose,
  collectionId,
  initialTokens = EMPTY_TOKENS,
  libraryId,
}: LibraryScreenProps) {
  const { t } = useTranslation()
  const palette = useThemePalette()
  const insets = useSafeAreaInsets()
  const isLibraryFocused = useIsFocused()
  const { height, width } = useWindowDimensions()
  const screenBounds = Dimensions.get("screen")
  const pixelRatio = PixelRatio.get()
  const viewMode = useAppStore((s) => s.libraryViewMode)
  const setViewMode = useAppStore((s) => s.setLibraryViewMode)
  const isGridView = viewMode === "grid"
  const { availableWidth: availableGridWidth, onInnerRowLayout } =
    useMeasuredGridWidth(width, insets.left, insets.right, isGridView)
  const gridColumns = resolveLibraryGridColumns(availableGridWidth)
  const cardWidth = resolveLibraryGridCardWidth(availableGridWidth, gridColumns)
  const coverThumbnailGridSizes = useMemo(
    () =>
      resolveFullscreenGridCoverThumbnailSizes({
        pixelRatio,
        screenHeight: Math.max(screenBounds.height, height),
        screenWidth: Math.max(screenBounds.width, width),
      }),
    [height, pixelRatio, screenBounds.height, screenBounds.width, width],
  )
  const libraries = useAppStore((s) => s.libraries)
  const storedLibraryId = useAppStore((s) => s.activeLibraryId)
  const activeLibraryId = libraryId ?? storedLibraryId
  const storeReady = useAppStore((s) => s.storeReady)
  const effectiveLibraryId = activeLibraryId ?? undefined
  const {
    data: books = [],
    isLoading: loadingBooks,
    error: catalogBooksError,
    refetch: refetchAllBooks,
  } = useBooks(activeLibraryId)
  const { data: pendingBookImports = [] } =
    usePendingBookImports(activeLibraryId)
  const libraryPerformanceProfilerEnabled = useAppStore(
    (s) => s.settings.libraryPerformanceProfilerEnabled,
  )
  const coverLoadingSkeletonPulseEnabled = useAppStore(
    (s) => s.settings.coverLoadingSkeletonPulseEnabled,
  )
  const coverThumbnailGenerationConcurrency = useAppStore(
    (s) => s.settings.coverThumbnailGenerationConcurrency,
  )
  const { query, setQuery, debouncedQuery } = useSearchQuery(effectiveLibraryId)
  const listRef = useRef<FlashListRef<BookItem>>(null)
  const setTokensRef = useRef<(next: CatalogToken[]) => void>(() => {})
  const handleSearchClose = useCallback(() => {
    setQuery("")
    setTokensRef.current(initialTokens)
    onSearchClose?.()
  }, [initialTokens, onSearchClose, setQuery])
  const searchPresentation = useCatalogSearchPresentation(
    effectiveLibraryId,
    initialSearchOpen,
    () => listRef.current?.scrollToOffset({ offset: 0, animated: false }),
    handleSearchClose,
  )
  const [sortBy, setSortBy] = useState<SortOption>(() =>
    defaultSortOptionForCollection(collectionId),
  )
  const {
    tokens,
    setTokens,
    isFiltered,
    title: catalogTitle,
    navigation: catalogNavigation,
    resultBooks,
    booksError,
    isLoadingNewContent,
    refetchBooks,
  } = useCatalogSearch({
    libraryId: activeLibraryId,
    initialTokens,
    search: debouncedQuery,
    recentlyRead: collectionId === "recentlyRead",
    books,
    loadingBooks,
    error: catalogBooksError,
    refetch: refetchAllBooks,
  })
  setTokensRef.current = setTokens
  const listDrawDistance = getLibraryListDrawDistance(isGridView, cardWidth)

  const [openMenuBookId, setOpenMenuBookId] = useState<string | null>(null)
  const menuCloseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const scrollIdleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const thumbnailWorkPausedRef = useRef(true)
  const [thumbnailWorkPaused, setThumbnailWorkPaused] = useState(true)

  const handleMenuOpen = useCallback((bookId: string) => {
    if (menuCloseTimerRef.current) {
      clearTimeout(menuCloseTimerRef.current)
      menuCloseTimerRef.current = null
    }
    setOpenMenuBookId(bookId)
  }, [])

  const handleMenuClose = useCallback(() => {
    menuCloseTimerRef.current = setTimeout(() => {
      setOpenMenuBookId(null)
      menuCloseTimerRef.current = null
    }, 120)
  }, [])

  useEffect(
    () => () => {
      if (scrollIdleTimerRef.current) {
        clearTimeout(scrollIdleTimerRef.current)
      }
    },
    [],
  )

  const setThumbnailWorkPausedState = useCallback((paused: boolean) => {
    thumbnailWorkPausedRef.current = paused
    setThumbnailWorkPaused(paused)
  }, [])

  const selectedLibrary = useMemo(
    () =>
      effectiveLibraryId
        ? (libraries.find((library) => library.id === effectiveLibraryId) ??
          null)
        : null,
    [libraries, effectiveLibraryId],
  )

  const { selectedFormatById, setBookReadingFormat } =
    useBookReadingFormat(selectedLibrary)
  const { favoriteSet, toggleFavorite } = useFavoriteBooks(
    selectedLibrary,
    books,
  )
  const recentlyReadBooks = useRecentlyReadBooks(selectedLibrary, books)

  const variant = resolveLibraryScreenVariant({
    storeReady,
    effectiveLibraryId,
    hasSelectedLibrary: selectedLibrary !== null,
    librariesCount: libraries.length,
  })

  const {
    bookFormatsById,
    bookFormatMetaById,
    fileStateBundle,
    bookCanUploadById,
    bookCanDeleteDownloadById,
    bookDownloadStatusById,
    bookTransferStatusById,
    bookUploadStatusById,
    bookLocalOnlyById,
    bookActiveFormatsById,
  } = useLibraryBookMeta(selectedLibrary, books, selectedFormatById)
  const { data: progressByBookId } = useBookReadingProgress(selectedLibrary)
  const visibleBooks = useBooksForCollection({
    books: resultBooks,
    recentlyReadBooks:
      collectionId === "recentlyRead" ? resultBooks : recentlyReadBooks,
    collectionId,
    query: "",
    sortBy,
    bookActiveFormatsById,
    bookDownloadStatusById,
    bookUploadStatusById,
    bookLocalOnlyById,
    favoriteBookIds: favoriteSet,
  })
  const displayedBooks = useMemo(
    () =>
      collectionId === "all" && !isFiltered
        ? [...pendingBookImports, ...visibleBooks]
        : visibleBooks,
    [collectionId, isFiltered, pendingBookImports, visibleBooks],
  )
  const isRemote = isRemoteSourceType(selectedLibrary?.sourceType)
  const isManagedLibrary =
    selectedLibrary !== null && libraryTypeOf(selectedLibrary) === "myreader"
  const selectedLibraryId = selectedLibrary?.id
  const { syncNow } = useSyncLibrary()
  const [isRefreshing, setIsRefreshing] = useState(false)
  const handleRefresh = useCallback(() => {
    setIsRefreshing(true)
    const task =
      isRemote && selectedLibraryId
        ? syncNow(selectedLibraryId, { showFailureAlert: false })
            .catch(() => undefined)
            .then(() => refetchBooks())
        : Promise.resolve(refetchBooks())
    void task.finally(() => setIsRefreshing(false))
  }, [isRemote, refetchBooks, selectedLibraryId, syncNow])
  const [coverThumbnailDisplayBookIds, setCoverThumbnailDisplayBookIds] =
    useState<Set<string>>(() => new Set())
  const [coverThumbnailGenerationBookIds, setCoverThumbnailGenerationBookIds] =
    useState<Set<string>>(() => new Set())
  const coverThumbnailLayout = useMemo(
    () =>
      isGridView
        ? { width: cardWidth, height: getBookCardCoverHeight(cardWidth) }
        : { width: BOOK_ROW_COVER_WIDTH, height: BOOK_ROW_COVER_HEIGHT },
    [cardWidth, isGridView],
  )
  const visibleBookById = useMemo(() => {
    const next = new Map<string, BookItem>()
    for (const book of visibleBooks) {
      next.set(book.id, book)
    }
    return next
  }, [visibleBooks])
  const coverThumbnailDisplayBooks = useMemo(() => {
    const next: BookItem[] = []
    for (const bookId of coverThumbnailDisplayBookIds) {
      const book = visibleBookById.get(bookId)
      if (book) {
        next.push(book)
      }
    }
    return next
  }, [coverThumbnailDisplayBookIds, visibleBookById])
  const coverThumbnailScopeKey = useCoverThumbnails({
    enabled: isLibraryFocused,
    backgroundGenerationBookIds: coverThumbnailDisplayBookIds,
    generationConcurrency: coverThumbnailGenerationConcurrency,
    generationBookIds: coverThumbnailGenerationBookIds,
    paused: thumbnailWorkPaused,
    library: selectedLibrary,
    books: coverThumbnailDisplayBooks,
    thumbnailSizes: coverThumbnailGridSizes,
    width: coverThumbnailLayout.width,
    height: coverThumbnailLayout.height,
  })
  // FlashList may render dozens of cells in one commit on iPad. Build the
  // expensive per-book labels/actions/progress once per data change, not inside
  // `renderItem`, so the scroll commit mostly passes stable references through.
  const bookCellMetaById = useMemo(
    () =>
      buildLibraryBookCellMetaById({
        bookActiveFormatsById,
        bookCanUploadById,
        bookCanDeleteDownloadById,
        bookDownloadStatusById,
        bookTransferStatusById,
        bookFormatMetaById,
        bookFormatsById,
        favoriteSet,
        isManaged: isManagedLibrary,
        isRemote,
        progressByBookId,
        selectedFormatById,
        selectedLibraryId,
        translate: t,
        visibleBooks,
      }),
    [
      bookActiveFormatsById,
      bookCanUploadById,
      bookCanDeleteDownloadById,
      bookDownloadStatusById,
      bookTransferStatusById,
      bookFormatMetaById,
      bookFormatsById,
      favoriteSet,
      isManagedLibrary,
      isRemote,
      progressByBookId,
      selectedFormatById,
      selectedLibraryId,
      t,
      visibleBooks,
    ],
  )
  const bookCardChrome = useMemo<BookCardChrome>(
    () => ({
      coverBackgroundColor: palette.backgroundSecondary,
      coverShadowColor: palette.text,
      coverSkeletonColor: coverLoadingSkeletonColor(palette),
      coverLoadingSkeletonPulseEnabled,
      progressColors: {
        primary: palette.primary,
        success: palette.success,
        successSoft: palette.successSoft,
        surface: palette.surface,
        textMuted: palette.textMuted,
      },
      progressLabels: {
        finished: t("bookRow.finished"),
        unread: t("bookRow.unread"),
      },
      textColor: palette.text,
      textMutedColor: palette.textMuted,
    }),
    [coverLoadingSkeletonPulseEnabled, palette, t],
  )
  const isLibraryProfilerEnabled =
    DEVELOPER_TOOLS_ENABLED && libraryPerformanceProfilerEnabled
  const {
    onCommitLayoutEffect,
    onLoad,
    onRender,
    onRenderSegment,
    recordRenderTarget,
  } = useLibraryListPerformanceProfiler({
    enabled: isLibraryProfilerEnabled,
    libraryId: selectedLibraryId,
    viewMode,
    totalBooks: books.length,
    visibleBooks: visibleBooks.length,
  })
  const cardSegmentProfilerOnRender = LIBRARY_CARD_SEGMENT_PROFILER_ENABLED
    ? onRenderSegment
    : undefined

  const handleImportBook = useCallback(() => {
    void importBookFromPicker(isManagedLibrary ? selectedLibrary : null).catch(
      (error) => {
        showErrorAlert(t("library.importFailed.title"), errorMessage(error))
      },
    )
  }, [isManagedLibrary, selectedLibrary, t])

  const handleBrowseAllBooks = useCallback(() => {
    router.replace("/library/collection/all")
  }, [])

  const { options, toolbar } = useLibraryHeaderChrome({
    variant,
    collectionId,
    sortBy,
    viewMode,
    onSetSortBy: setSortBy,
    onSetViewMode: setViewMode,
    searchAction: searchPresentation.action,
    title: catalogTitle,
  })

  const { handleBookPress, handleBookMenuAction } = useBookActions(
    books,
    bookDownloadStatusById,
    bookFormatMetaById,
    fileStateBundle,
    openMenuBookId,
    selectedFormatById,
    selectedLibrary,
    setBookReadingFormat,
    toggleFavorite,
  )

  const isMenuOpen = openMenuBookId !== null

  const scheduleThumbnailWorkResume = useCallback(
    (delayMs: number) => {
      if (scrollIdleTimerRef.current) {
        clearTimeout(scrollIdleTimerRef.current)
      }
      scrollIdleTimerRef.current = setTimeout(() => {
        setThumbnailWorkPausedState(false)
        scrollIdleTimerRef.current = null
      }, delayMs)
    },
    [setThumbnailWorkPausedState],
  )
  const scheduleInitialThumbnailWorkResume = useCallback(() => {
    scheduleThumbnailWorkResume(COVER_THUMBNAIL_INITIAL_IDLE_DELAY_MS)
  }, [scheduleThumbnailWorkResume])
  const scheduleScrollQuietThumbnailWorkResume = useCallback(() => {
    scheduleThumbnailWorkResume(COVER_THUMBNAIL_SCROLL_QUIET_DELAY_MS)
  }, [scheduleThumbnailWorkResume])

  const handleScrollActive = useCallback(() => {
    if (scrollIdleTimerRef.current) {
      clearTimeout(scrollIdleTimerRef.current)
      scrollIdleTimerRef.current = null
    }
    setThumbnailWorkPausedState(true)
  }, [setThumbnailWorkPausedState])

  const handleScrollMoving = useCallback(() => {
    // Some simulator and momentum paths can miss an end callback. A throttled
    // scroll timer makes thumbnail work resume after the list is genuinely
    // quiet, while repeated scroll events keep pushing that resume out.
    if (!thumbnailWorkPausedRef.current) {
      setThumbnailWorkPausedState(true)
    }
    // Keep the quiet delay longer than the configured scrollEventThrottle so
    // thumbnail resizing cannot resume between two active scroll events.
    scheduleScrollQuietThumbnailWorkResume()
  }, [scheduleScrollQuietThumbnailWorkResume, setThumbnailWorkPausedState])

  useEffect(() => {
    setCoverThumbnailDisplayBookIds(new Set())
    setCoverThumbnailGenerationBookIds(new Set())
    setThumbnailWorkPausedState(true)
    scheduleInitialThumbnailWorkResume()
  }, [
    coverThumbnailLayout.height,
    coverThumbnailLayout.width,
    debouncedQuery,
    scheduleInitialThumbnailWorkResume,
    selectedLibraryId,
    setThumbnailWorkPausedState,
    sortBy,
    viewMode,
  ])

  const handleViewableItemsChanged = useCallback(
    ({ viewableItems }: { viewableItems: ViewToken<BookItem>[] }) => {
      // Keep display lookahead larger than the visible-priority generation
      // window. The thumbnail hook still receives display ids as a background
      // warmup lane, but it only runs that lane while scroll work is paused.
      const nextDisplayIds = resolveCoverThumbnailBookIds({
        visibleBooks,
        viewableItems,
        lookaroundItemCount: getCoverThumbnailDisplayLookaroundItemCount(
          isGridView,
          gridColumns,
        ),
      })
      const nextGenerationIds = resolveCoverThumbnailBookIds({
        visibleBooks,
        viewableItems,
        lookaroundItemCount: 0,
      })
      setCoverThumbnailDisplayBookIds((current) =>
        sameStringSet(current, nextDisplayIds) ? current : nextDisplayIds,
      )
      setCoverThumbnailGenerationBookIds((current) =>
        sameStringSet(current, nextGenerationIds) ? current : nextGenerationIds,
      )
    },
    [gridColumns, isGridView, visibleBooks],
  )

  const seedInitialCoverThumbnails = useCallback(() => {
    // FlashList can delay the first viewability callback. Seed a wider display
    // window so existing thumbnails appear immediately; the hook uses that same
    // window as low-priority idle warmup after first-screen covers are queued.
    const nextDisplayIds = resolveInitialCoverThumbnailBookIds({
      visibleBooks,
      itemCount: getInitialCoverThumbnailDisplayItemCount(
        isGridView,
        gridColumns,
      ),
    })
    const nextGenerationIds = resolveInitialCoverThumbnailBookIds({
      visibleBooks,
      itemCount: getInitialCoverThumbnailItemCount(isGridView, gridColumns),
    })
    setCoverThumbnailDisplayBookIds((current) =>
      sameStringSet(current, nextDisplayIds) ? current : nextDisplayIds,
    )
    setCoverThumbnailGenerationBookIds((current) =>
      sameStringSet(current, nextGenerationIds) ? current : nextGenerationIds,
    )
  }, [gridColumns, isGridView, visibleBooks])

  useEffect(() => {
    seedInitialCoverThumbnails()
  }, [seedInitialCoverThumbnails])

  const handleFlashListLoad = useCallback<
    NonNullable<ComponentProps<typeof FlashList<BookItem>>["onLoad"]>
  >(
    (info) => {
      onLoad?.(info)
      setThumbnailWorkPausedState(true)
      seedInitialCoverThumbnails()
      scheduleInitialThumbnailWorkResume()
    },
    [
      onLoad,
      scheduleInitialThumbnailWorkResume,
      seedInitialCoverThumbnails,
      setThumbnailWorkPausedState,
    ],
  )

  const renderItem = useCallback(
    ({ item, target }: ListRenderItemInfo<BookItem>) => {
      recordRenderTarget?.(target)

      const cellMeta = bookCellMetaById.get(item.id)
      const isImporting = item.importStatus === "importing"
      const downloadStatus = isImporting
        ? "downloading"
        : (cellMeta?.downloadStatus ?? "notDownloaded")
      const transferStatus = isImporting
        ? "downloading"
        : (cellMeta?.transferStatus ?? downloadStatus)
      const readerFormat = cellMeta?.readerFormat
      const progress = isImporting
        ? { statusLabel: t("library.importingBook") }
        : cellMeta?.progress
      const deferCoverUntilDisplayUri = !!item.coverUri

      const interactionProps = isImporting
        ? {}
        : {
            onPress: handleBookPress,
            menuIsRemote: isRemote,
            onMenuAction: handleBookMenuAction,
            onMenuOpen: handleMenuOpen,
            onMenuClose: handleMenuClose,
            menuActions: cellMeta?.menuActions,
            subscriptionLibraryId: cellMeta?.subscriptionLibraryId,
            subscriptionFormat: cellMeta?.subscriptionFormat,
          }

      if (isGridView) {
        const bookCard = (
          <BookCard
            book={item}
            deferCoverUntilDisplayUri={deferCoverUntilDisplayUri}
            thumbnailScopeKey={coverThumbnailScopeKey}
            downloadStatus={downloadStatus}
            transferStatus={transferStatus}
            width={cardWidth}
            readerFormat={readerFormat}
            isAnyMenuOpen={isMenuOpen}
            {...interactionProps}
            progress={progress}
            profilerOnRender={cardSegmentProfilerOnRender}
            chrome={bookCardChrome}
            moreActionsLabel={
              cellMeta?.moreActionsLabel ?? t("library.importingBook")
            }
            openBookLabel={isImporting ? undefined : cellMeta?.openBookLabel}
          />
        )

        return (
          <View style={LIBRARY_GRID_CELL_CONTAINER_STYLE}>
            {cardSegmentProfilerOnRender ? (
              <Profiler
                id="BookCard.total"
                onRender={cardSegmentProfilerOnRender}
              >
                {bookCard}
              </Profiler>
            ) : (
              bookCard
            )}
          </View>
        )
      }

      return (
        <BookRow
          book={item}
          deferCoverUntilDisplayUri={deferCoverUntilDisplayUri}
          thumbnailScopeKey={coverThumbnailScopeKey}
          downloadStatus={downloadStatus}
          transferStatus={transferStatus}
          readerFormat={readerFormat}
          isAnyMenuOpen={isMenuOpen}
          {...interactionProps}
          horizontalPadding={LIBRARY_LIST_PADDING_X}
          progress={progress}
          loadingSkeletonPulseEnabled={coverLoadingSkeletonPulseEnabled}
        />
      )
    },
    [
      bookCellMetaById,
      bookCardChrome,
      cardSegmentProfilerOnRender,
      cardWidth,
      coverLoadingSkeletonPulseEnabled,
      coverThumbnailScopeKey,
      handleBookMenuAction,
      handleBookPress,
      handleMenuClose,
      handleMenuOpen,
      isGridView,
      isMenuOpen,
      isRemote,
      recordRenderTarget,
      t,
    ],
  )

  const getItemType = useCallback(
    () => (isGridView ? "grid" : "list"),
    [isGridView],
  )

  const flashListExtraData = useMemo(
    () => ({
      bookCardChrome,
      bookCellMetaById,
      cardWidth,
      coverThumbnailScopeKey,
      isMenuOpen,
    }),
    [
      bookCardChrome,
      bookCellMetaById,
      cardWidth,
      coverThumbnailScopeKey,
      isMenuOpen,
    ],
  )

  const header = (
    <>
      <Stack.Screen options={options} />
      {toolbar}
    </>
  )

  const emptyState = useMemo(() => {
    const emptyLibraryState = {
      title: t("library.noMatch.empty.title"),
      detail: t(
        isManagedLibrary
          ? "library.noMatch.empty.myreaderDetail"
          : "library.noMatch.empty.calibreDetail",
      ),
      icon: { ios: "book.closed", android: Book2Icon } as const,
    }

    if (tokens.length > 0)
      return {
        title: t("catalog.noResults"),
        detail: t("library.noMatch.search.detail"),
        icon: { ios: "magnifyingglass", android: "search" } as const,
      }
    if (query.length > 0) {
      return {
        title: t("library.noMatch.search.title"),
        detail: t("library.noMatch.search.detail"),
        icon: { ios: "magnifyingglass", android: "search" } as const,
      }
    }
    if (collectionId === "all") {
      return emptyLibraryState
    }
    switch (collectionId) {
      case "recentlyRead":
        return {
          title: t("library.noMatch.recentlyRead.title"),
          detail: t("library.noMatch.recentlyRead.detail"),
          icon: { ios: "clock.arrow.circlepath", android: "history" } as const,
        }
      case "favorites":
        return {
          title: t("library.noMatch.favorites.title"),
          detail: t("library.noMatch.favorites.detail"),
          icon: { ios: "star.fill", android: "star" } as const,
        }
      case "downloaded":
        return {
          title: t("library.noMatch.downloaded.title"),
          detail: t("library.noMatch.downloaded.detail"),
          icon: {
            ios: "arrow.down.circle.fill",
            android: "download",
          } as const,
        }
      case "downloading":
        return {
          title: t("library.noMatch.downloading.title"),
          detail: t("library.noMatch.downloading.detail"),
          icon: { ios: "arrow.down.to.line", android: "downloading" } as const,
        }
      case "uploading":
        return {
          title: t("library.noMatch.uploading.title"),
          detail: t("library.noMatch.uploading.detail"),
          icon: { ios: "arrow.up.to.line", android: "upload" } as const,
        }
      case "localOnly":
        return {
          title: t("library.noMatch.localOnly.title"),
          detail: t("library.noMatch.localOnly.detail"),
          icon: { ios: "icloud.slash", android: "cloud-off" } as const,
        }
      default:
        return emptyLibraryState
    }
  }, [collectionId, isManagedLibrary, query.length, t, tokens.length])

  const { showsEmptyLibraryState, showsBrowseAllBooksAction } =
    emptyCollectionActions(collectionId, query, tokens)

  if (variant !== "loaded") {
    return (
      <>
        {header}
        <LibraryUnavailableContent variant={variant} />
      </>
    )
  }

  const flashList = (
    <FlashList
      ref={listRef}
      key={`${collectionId}-${viewMode}-${gridColumns}-${activeLibraryId ?? "none"}`}
      data={isLoadingNewContent ? [] : displayedBooks}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      ListHeaderComponent={
        <View
          onLayout={onInnerRowLayout}
          style={
            searchPresentation.isOpen
              ? isGridView
                ? LIBRARY_GRID_CELL_CONTAINER_STYLE
                : { paddingHorizontal: LIBRARY_LIST_PADDING_X }
              : undefined
          }
        >
          {searchPresentation.isOpen ? (
            <CatalogTokenField
              tokens={tokens}
              onTokensChange={setTokens}
              navigation={catalogNavigation}
              query={query}
              onQueryChange={setQuery}
            />
          ) : null}
        </View>
      }
      extraData={flashListExtraData}
      numColumns={isGridView ? gridColumns : 1}
      keyExtractor={(item) => item.id}
      getItemType={getItemType}
      contentInsetAdjustmentBehavior="automatic"
      className="flex-1"
      style={{ backgroundColor: palette.background }}
      contentContainerStyle={libraryContentContainerStyle(
        isGridView,
        searchPresentation.isOpen,
        insets.bottom,
      )}
      ItemSeparatorComponent={isGridView ? SeparatorGrid : SeparatorList}
      drawDistance={listDrawDistance}
      maintainVisibleContentPosition={
        LIBRARY_LIST_MAINTAIN_VISIBLE_CONTENT_POSITION
      }
      ListEmptyComponent={
        <View>
          <LibraryEmptyContent
            isLoadingNewContent={isLoadingNewContent}
            viewMode={viewMode}
            cardWidth={cardWidth}
            gridColumns={gridColumns}
            booksError={booksError}
            refetchBooks={refetchBooks}
            emptyState={emptyState}
            isManagedLibrary={isManagedLibrary}
            showsEmptyLibraryState={showsEmptyLibraryState}
            showsBrowseAllBooksAction={showsBrowseAllBooksAction}
            handleImportBook={handleImportBook}
            handleBrowseAllBooks={handleBrowseAllBooks}
          />
        </View>
      }
      onCommitLayoutEffect={onCommitLayoutEffect}
      onMomentumScrollBegin={handleScrollActive}
      onMomentumScrollEnd={scheduleScrollQuietThumbnailWorkResume}
      onScroll={handleScrollMoving}
      onScrollBeginDrag={handleScrollActive}
      onScrollEndDrag={scheduleScrollQuietThumbnailWorkResume}
      onTouchCancel={scheduleScrollQuietThumbnailWorkResume}
      onTouchEnd={scheduleScrollQuietThumbnailWorkResume}
      onTouchStart={handleScrollActive}
      scrollEventThrottle={LIBRARY_LIST_SCROLL_EVENT_THROTTLE_MS}
      refreshing={isRefreshing}
      onRefresh={handleRefresh}
      onViewableItemsChanged={handleViewableItemsChanged}
      onLoad={handleFlashListLoad}
      renderItem={renderItem}
      viewabilityConfig={COVER_THUMBNAIL_VIEWABILITY_CONFIG}
    />
  )

  return (
    <CatalogSuggestionsHost>
      {onRender ? (
        <Profiler id="LibraryScreen.FlashList" onRender={onRender}>
          {flashList}
        </Profiler>
      ) : (
        flashList
      )}
      {header}
    </CatalogSuggestionsHost>
  )
}

function libraryContentContainerStyle(
  isGridView: boolean,
  searchOpen: boolean,
  bottomInset: number,
) {
  return {
    flexGrow: 1,
    paddingHorizontal: isGridView
      ? LIBRARY_GRID_PADDING_X - LIBRARY_GRID_CARD_GAP / 2
      : 0,
    paddingTop: searchOpen ? 0 : 16,
    paddingBottom: Math.max(
      40,
      bottomInset + (Platform.OS === "ios" ? 88 : 48),
    ),
  }
}

function emptyCollectionActions(
  collectionId: BuiltInBookCollectionId,
  query: string,
  tokens: CatalogToken[],
) {
  const showsEmptyLibraryState =
    tokens.length === 0 && query.length === 0 && collectionId === "all"
  const showsBrowseAllBooksAction =
    tokens.length === 0 &&
    query.length === 0 &&
    !showsEmptyLibraryState &&
    collectionId !== "localOnly"

  return { showsEmptyLibraryState, showsBrowseAllBooksAction }
}
