import type { CatalogToken } from "@my-reader/tools/catalog-navigation"
import { libraryTypeOf } from "@my-reader/tools/types/library"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"

import Feather from "@expo/vector-icons/Feather"
import MaterialIcons from "@expo/vector-icons/MaterialIcons"
import {
  router,
  Stack,
  useFocusEffect,
  useLocalSearchParams,
  useSegments,
} from "expo-router"
import { useHeaderHeight } from "expo-router/react-navigation"
import { useTranslation } from "react-i18next"
import {
  Dimensions,
  findNodeHandle,
  type LayoutChangeEvent,
  Platform,
  useWindowDimensions,
  View as RNView,
} from "react-native"

import { getThemePalette, useTheme } from "@/src/design/tokens"
import { View } from "@/tw"

import { EmptyState, PrimaryButton } from "@/src/components"
import { ErrorBoundary } from "@/src/components/error-boundary"
import { readBookDetailFromMetadata } from "@/src/domain/library/catalog"
import { useBookReadingFormat } from "@/src/domain/library/hooks/use-book-reading-format"
import { useFavoriteBooks } from "@/src/domain/library/hooks/use-favorite-books"
import type { BookItem } from "@/src/domain/types"
import {
  getReaderTransitionPresentedViewFrame,
  measureReaderTransitionFrame,
  startReaderOpenTransition,
} from "@/src/features/reader/reader-open-transition"
import {
  BookDetailContent,
  getDetailColors,
} from "@/src/features/library/components/books/book-detail"
import {
  resolveBookDetailContentTopInset,
  resolveBookDetailHeroMode,
} from "@/src/features/library/components/books/book-detail/hero-layout"
import { useBooks } from "@/src/features/library/hooks/useLibraryQuery"
import {
  useScreenHeader,
  type ScreenHeaderAction,
} from "@/src/navigation/hooks/use-screen-header"
import { useAppStore } from "@/src/store/app-store"
import { buildBookDetailScreenOptions } from "./book-detail-screen-options"

const DETAIL_COVER_BORDER_RADIUS = 8
const COVER_HEADER_PALETTE = getThemePalette("dark")

type DetailCacheEntry = {
  detail: import("@my-reader/tools/types/book").BookDetail | null
  failure: "loadFailed" | "notFound" | null
  loading: boolean
}

function detailScreenLayout(
  detailAvailableWidth: number,
  headerHeight: number,
  palette: ReturnType<typeof useTheme>["palette"],
) {
  const detailHeroMode = resolveBookDetailHeroMode(detailAvailableWidth)
  const detailCoverBorderRadius =
    detailHeroMode === "wide" ? DETAIL_COVER_BORDER_RADIUS : 0
  const headerForeground =
    detailHeroMode === "narrow" ? COVER_HEADER_PALETTE.text : palette.text
  const showAndroidHeaderButtonBackground =
    Platform.OS === "android" && detailHeroMode === "narrow"
  const headerButtonBackground = showAndroidHeaderButtonBackground
    ? COVER_HEADER_PALETTE.overlay
    : undefined
  const headerButtonRipple = showAndroidHeaderButtonBackground
    ? COVER_HEADER_PALETTE.borderStrong
    : undefined
  const contentTopInset = resolveBookDetailContentTopInset(
    Platform.OS,
    detailHeroMode,
    headerHeight,
  )
  return {
    detailHeroMode,
    detailCoverBorderRadius,
    headerForeground,
    headerButtonBackground,
    headerButtonRipple,
    contentTopInset,
  }
}

function buildDetailRightActions(opts: {
  hasDetail: boolean
  canEditMetadata: boolean
  isFavorite: boolean
  editLabel: string
  favoriteLabel: string
  headerForeground: string
  primaryColor: string
  headerButtonBackground: string | undefined
  headerButtonRipple: string | undefined
  onEdit: () => void
  onToggleFavorite: () => void
}): ScreenHeaderAction[] | undefined {
  if (!opts.hasDetail) return undefined
  const actions: ScreenHeaderAction[] = []
  if (opts.canEditMetadata) {
    actions.push({
      label: opts.editLabel,
      onPress: opts.onEdit,
      icon: <Feather name="edit-2" size={19} color={opts.headerForeground} />,
      iosSfSymbol: "pencil",
      iconOnly: true,
      color: opts.headerForeground,
      backgroundColor: opts.headerButtonBackground,
      rippleColor: opts.headerButtonRipple,
    })
  }
  const starColor = opts.isFavorite ? opts.primaryColor : opts.headerForeground
  actions.push({
    label: opts.favoriteLabel,
    onPress: opts.onToggleFavorite,
    icon: (
      <MaterialIcons
        name={opts.isFavorite ? "star" : "star-border"}
        size={22}
        color={starColor}
      />
    ),
    iosSfSymbol: opts.isFavorite ? "star.fill" : "star",
    iconOnly: true,
    color: starColor,
    backgroundColor: opts.headerButtonBackground,
    rippleColor: opts.headerButtonRipple,
  })
  return actions
}

function resolveSelectedBookFormat(
  currentId: string | null,
  selectedFormatById: Record<string, string | null | undefined>,
  preferredFormat: string | null | undefined,
): string | null {
  if (!currentId) return null
  return selectedFormatById[currentId] ?? preferredFormat ?? null
}

function buildLeftHeaderActions(
  backLabel: string,
  handleGoBack: () => void,
  headerForeground: string,
  headerButtonBackground: string | undefined,
  headerButtonRipple: string | undefined,
): ScreenHeaderAction[] | undefined {
  if (Platform.OS === "ios") return undefined
  return [
    {
      label: backLabel,
      onPress: handleGoBack,
      icon: <Feather name="arrow-left" size={20} color={headerForeground} />,
      iosSfSymbol: "chevron.left",
      iconOnly: true,
      color: headerForeground,
      backgroundColor: headerButtonBackground,
      rippleColor: headerButtonRipple,
    },
  ]
}

export default function BookDetailScreen() {
  const { t } = useTranslation()
  const { id, libraryId } = useLocalSearchParams<{
    id?: string
    libraryId?: string
  }>()
  const segments = useSegments()
  const { colorScheme, palette } = useTheme()
  const headerHeight = useHeaderHeight()
  const { width: windowWidth } = useWindowDimensions()
  const [detailLayoutWidth, setDetailLayoutWidth] = useState<number | null>(
    null,
  )
  const storedLibraryId = useAppStore((s) => s.activeLibraryId)
  const activeLibraryId = libraryId ?? storedLibraryId
  const { data: books = [] } = useBooks(activeLibraryId)
  const libraries = useAppStore((s) => s.libraries)
  const activeLibrary = useMemo(
    () => libraries.find((l) => l.id === activeLibraryId) ?? null,
    [libraries, activeLibraryId],
  )
  const dataSources = useAppStore((s) => s.dataSources)
  const [currentId, setCurrentId] = useState<string | null>(id ?? null)
  const [detailCache, setDetailCache] = useState<
    Record<string, DetailCacheEntry>
  >({})
  const [detailReloadIndex, setDetailReloadIndex] = useState(0)
  const detailCacheRef = useRef(detailCache)
  const loadingIdsRef = useRef(new Set<string>())
  const reloadOnFocusRef = useRef(false)
  const detailCoverRef = useRef<RNView>(null)
  const { selectedFormatById, setBookReadingFormat } =
    useBookReadingFormat(activeLibrary)
  const { isFavorite, toggleFavorite } = useFavoriteBooks(activeLibrary, books)

  useEffect(() => {
    if (id && currentId === null) {
      setCurrentId(id)
    }
  }, [currentId, id])

  useEffect(() => {
    setDetailCache({})
    loadingIdsRef.current.clear()
  }, [activeLibraryId])

  useEffect(() => {
    detailCacheRef.current = detailCache
  }, [detailCache])

  useEffect(() => {
    if (!activeLibrary || !currentId) return
    let cancelled = false
    const loadingIds = loadingIdsRef.current

    const cacheEntry = detailCacheRef.current[currentId]
    if ((cacheEntry && !cacheEntry.loading) || loadingIds.has(currentId)) {
      return
    }

    const numericId = Number(currentId)
    if (!Number.isFinite(numericId) || numericId <= 0) {
      setDetailCache((prev) => ({
        ...prev,
        [currentId]: {
          detail: null,
          failure: "notFound",
          loading: false,
        },
      }))
      return
    }

    loadingIds.add(currentId)
    setDetailCache((prev) => ({
      ...prev,
      [currentId]: {
        detail: null,
        failure: null,
        loading: true,
      },
    }))

    void readBookDetailFromMetadata(activeLibrary, Math.trunc(numericId))
      .then((next) => {
        if (cancelled) return
        setDetailCache((prev) => ({
          ...prev,
          [currentId]: {
            detail: next,
            failure: next ? null : "notFound",
            loading: false,
          },
        }))
      })
      .catch(() => {
        if (cancelled) return
        setDetailCache((prev) => ({
          ...prev,
          [currentId]: {
            detail: null,
            failure: "loadFailed",
            loading: false,
          },
        }))
      })
      .finally(() => {
        if (!cancelled) {
          loadingIds.delete(currentId)
        }
      })

    return () => {
      cancelled = true
      loadingIds.delete(currentId)
    }
  }, [activeLibrary, currentId, detailReloadIndex])

  const currentEntry = currentId ? detailCache[currentId] : undefined
  const currentDetail = currentEntry?.detail ?? null

  const handleGoBack = useCallback(() => {
    router.back()
  }, [])

  const handleReturnToLibrary = useCallback(() => {
    router.replace("/library")
  }, [])

  const handleRetryDetail = useCallback(() => {
    if (!currentId) return
    loadingIdsRef.current.delete(currentId)
    setDetailCache((prev) => {
      const next = { ...prev }
      delete next[currentId]
      return next
    })
    setDetailReloadIndex((value) => value + 1)
  }, [currentId])

  useFocusEffect(
    useCallback(() => {
      if (!reloadOnFocusRef.current) return
      reloadOnFocusRef.current = false
      handleRetryDetail()
    }, [handleRetryDetail]),
  )

  const canEditMetadata = Boolean(
    activeLibrary && libraryTypeOf(activeLibrary) === "myreader" && currentId,
  )

  const handleEditMetadata = useCallback(() => {
    if (!currentId || !canEditMetadata) return
    reloadOnFocusRef.current = true
    router.push({
      pathname: (segments[0] === "book"
        ? "/book/edit"
        : "/library-book/edit") as "/library-book/edit",
      params: { id: currentId },
    })
  }, [canEditMetadata, currentId, segments])

  const detailColors = useMemo(
    () => getDetailColors(palette, colorScheme),
    [palette, colorScheme],
  )

  const handleToggleFavorite = useCallback(() => {
    if (!currentId) return
    void toggleFavorite(currentId)
  }, [currentId, toggleFavorite])

  const isCurrentFavorite = currentId ? isFavorite(currentId) : false
  const detailAvailableWidth = detailLayoutWidth ?? windowWidth
  const {
    detailHeroMode,
    detailCoverBorderRadius,
    headerForeground,
    headerButtonBackground,
    headerButtonRipple,
    contentTopInset,
  } = detailScreenLayout(detailAvailableWidth, headerHeight, palette)

  const leftActions = useMemo(
    () =>
      buildLeftHeaderActions(
        t("bookDetail.back"),
        handleGoBack,
        headerForeground,
        headerButtonBackground,
        headerButtonRipple,
      ),
    [
      handleGoBack,
      headerButtonBackground,
      headerButtonRipple,
      headerForeground,
      t,
    ],
  )

  const rightActions = useMemo(
    () =>
      buildDetailRightActions({
        hasDetail: Boolean(currentDetail),
        canEditMetadata,
        isFavorite: isCurrentFavorite,
        editLabel: t("bookEdit.title"),
        favoriteLabel: t("bookDetail.favorite"),
        headerForeground,
        primaryColor: palette.primary,
        headerButtonBackground,
        headerButtonRipple,
        onEdit: handleEditMetadata,
        onToggleFavorite: handleToggleFavorite,
      }),
    [
      canEditMetadata,
      currentDetail,
      handleEditMetadata,
      handleToggleFavorite,
      headerButtonBackground,
      headerButtonRipple,
      headerForeground,
      isCurrentFavorite,
      palette.primary,
      t,
    ],
  )

  const { options: baseOptions, toolbar } = useScreenHeader({
    title: t("bookDetail.title"),
    back: "hidden",
    close: Platform.OS === "ios" ? { label: t("common.close") } : undefined,
    left: leftActions,
    right: rightActions,
  })

  const options = useMemo(
    () =>
      buildBookDetailScreenOptions(
        baseOptions,
        headerForeground,
        detailHeroMode === "narrow",
      ),
    [baseOptions, detailHeroMode, headerForeground],
  )

  const browseFacet = (token: CatalogToken) => {
    if (!activeLibraryId) return
    router.push({
      pathname:
        segments[0] === "book" ? "/book/catalog" : "/library-book/catalog",
      params: { libraryId: activeLibraryId, tokens: JSON.stringify([token]) },
    })
  }

  const handleDetailLayout = useCallback((event: LayoutChangeEvent) => {
    const nextWidth = event.nativeEvent.layout.width
    setDetailLayoutWidth((currentWidth) =>
      currentWidth === nextWidth ? currentWidth : nextWidth,
    )
  }, [])

  const getListBook = useCallback(
    (bookId: string) => books.find((item) => item.id === bookId) ?? null,
    [books],
  )

  const handleSelectFormat = useCallback(
    (bookId: string, format: string | null) => {
      void setBookReadingFormat(bookId, format)
    },
    [setBookReadingFormat],
  )

  const openReader = useCallback(
    (
      bookId: string,
      format: string | null,
      coverUri?: BookItem["coverUri"],
    ) => {
      if (!format) return
      const navigate = () => {
        router.push({
          pathname: "/reader/[id]",
          params: { id: bookId, format },
        })
      }
      const coverNode = detailCoverRef.current
      if (!coverNode || !currentDetail) {
        navigate()
        return
      }

      const startTransition = async (
        frame: {
          x: number
          y: number
          width: number
          height: number
          borderRadius?: number
        },
        screenWidth?: number,
        screenHeight?: number,
        rootX?: number,
        rootY?: number,
        sourceViewTag?: number | null,
      ) => {
        await startReaderOpenTransition({
          bookId,
          format,
          coverUri,
          title: currentDetail.title,
          frame,
          screenWidth,
          screenHeight,
          rootX,
          rootY,
          sourceViewTag,
        })
        requestAnimationFrame(navigate)
      }

      if (Platform.OS === "ios") {
        coverNode.measureInWindow((x, y, width, height) => {
          const sourceViewTag = findNodeHandle(coverNode)
          const presentedFrame = __DEV__
            ? getReaderTransitionPresentedViewFrame()
            : null
          const frame = {
            x,
            y,
            width,
            height,
            borderRadius: detailCoverBorderRadius,
          }
          if (__DEV__) {
            console.info("[ReaderBookTransition] detail measure", {
              window: { x, y, width, height },
              presentedFrame,
              sourceViewTag,
              frame,
            })
          }
          void startTransition(
            frame,
            Dimensions.get("window").width,
            Dimensions.get("window").height,
            0,
            0,
            sourceViewTag,
          )
        })
        return
      }

      measureReaderTransitionFrame(
        coverNode,
        { borderRadius: detailCoverBorderRadius },
        ({ frame, screenWidth, screenHeight, rootX, rootY }) => {
          void startTransition(frame, screenWidth, screenHeight, rootX, rootY)
        },
      )
    },
    [currentDetail, detailCoverBorderRadius],
  )

  const selectedFormat = resolveSelectedBookFormat(
    currentId,
    selectedFormatById,
    currentDetail?.preferredFormat,
  )

  if (!currentId) {
    return (
      <>
        <Stack.Screen options={options} />
        {toolbar}
        <View
          className="flex-1 px-4 pt-4"
          style={{ backgroundColor: palette.background }}
        >
          <EmptyState
            title={t("bookDetail.missingParam.title")}
            detail={t("bookDetail.missingParam.detail")}
            action={
              <PrimaryButton
                title={t("bookDetail.backToLibrary")}
                onPress={handleReturnToLibrary}
              />
            }
            icon={{ ios: "exclamationmark.triangle.fill", android: "warning" }}
          />
        </View>
      </>
    )
  }

  if (!activeLibraryId || !activeLibrary) {
    return (
      <>
        <Stack.Screen options={options} />
        {toolbar}
        <View
          className="flex-1 px-4 pt-4"
          style={{ backgroundColor: palette.background }}
        >
          <EmptyState
            title={t("bookDetail.libraryUnavailable.title")}
            detail={t("bookDetail.libraryUnavailable.detail")}
            action={
              <PrimaryButton
                title={t("bookDetail.backToLibrary")}
                onPress={handleReturnToLibrary}
              />
            }
            icon={{ ios: "exclamationmark.triangle.fill", android: "warning" }}
          />
        </View>
      </>
    )
  }

  return (
    <View
      className="flex-1 overflow-hidden"
      onLayout={handleDetailLayout}
      style={{ backgroundColor: palette.background }}
    >
      <Stack.Screen options={options} />
      {toolbar}
      <ErrorBoundary
        title={t("bookDetail.loadFailed.title")}
        message={t("bookDetail.loadFailed.detail")}
        onRetry={handleRetryDetail}
      >
        <BookDetailContent
          onBrowse={browseFacet}
          activeLibrary={activeLibrary}
          availableWidth={detailAvailableWidth}
          bookId={currentId}
          colors={detailColors}
          contentTopInset={contentTopInset}
          detail={currentDetail}
          detailFailure={currentEntry?.failure ?? null}
          detailCoverRef={detailCoverRef}
          listBook={getListBook(currentId)}
          loadingDetail={currentEntry?.loading ?? true}
          onOpenReader={openReader}
          onReturnToLibrary={handleReturnToLibrary}
          onRetryDetail={handleRetryDetail}
          onSelectFormat={handleSelectFormat}
          selectedFormat={selectedFormat}
          dataSources={dataSources}
        />
      </ErrorBoundary>
    </View>
  )
}
