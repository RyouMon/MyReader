import { ReaderNavigationButtons } from "@/components/reader/shared/ReaderNavigationButtons"
import { locatorToJson } from "@/lib/readium/locator"
import { pdfPageImages } from "@/lib/reader-image"
import { useReaderNavigationHistory } from "@/hooks/reader/useReaderNavigationHistory"
import { errorMessage } from "@/lib/error-presentation"
import type { Locator } from "@readium/shared"
import { Minus, Plus, Settings } from "lucide-react"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { useTranslation } from "react-i18next"
import { useTheme } from "@/components/AppThemeProvider"
import type { ReadiumBookmarkRow } from "@/components/reader/readium/ReadiumBookmarkList"
import { ReadiumBookmarkPanel } from "@/components/reader/readium/ReadiumBookmarkPanel"
import {
  ReadiumTocPanel,
  type ReadiumTocRow,
} from "@/components/reader/readium/ReadiumTocPanel"
import { FixedLayoutNativePager } from "@/components/reader/shared/FixedLayoutNativePager"
import { FixedLayoutSettingsPanel } from "@/components/reader/shared/FixedLayoutSettingsPanel"
import { ReaderBottomStatusBar } from "@/components/reader/shared/ReaderBottomStatusBar"
import { ReaderChromeShell } from "@/components/reader/shared/ReaderChromeShell"
import { ReaderPaginateEdgeTurnStrips } from "@/components/reader/shared/ReaderPaginateEdgeTurnStrips"
import {
  READER_SETTINGS_CONTENT_CLASS,
  ReaderSidePanelFrame,
  ReaderSidePanelHeader,
  ReaderSidePanelScrollArea,
} from "@/components/reader/shared/ReaderSidePanelChrome"
import { useFixedLayoutPanzoom } from "@/hooks/reader/useFixedLayoutPanzoom"
import { useLocatorProgressSync } from "@/hooks/reader/useLocatorProgressSync"
import { useReaderBookmarks } from "@/hooks/reader/useReaderBookmarks"
import { useReaderKeyboardPageTurn } from "@/hooks/reader/useReaderKeyboardPageTurn"
import { useReaderPaginateEdgeHover } from "@/hooks/reader/useReaderPaginateEdgeHover"
import { useReaderPanels } from "@/hooks/reader/useReaderPanels"
import { useReadingChrome } from "@/hooks/reader/useReadingChrome"
import {
  displayProgressionForPosition,
  positionForDisplayProgressPercent,
} from "@/lib/readingProgress"
import {
  deserializeReaderBookmarkLocator,
  pdfPageForBookmark,
} from "@/lib/readium/bookmarks"
import {
  consumeWheelPageTurn,
  createWheelPageTurnState,
  wheelZoomFactor,
  zoomAtPoint,
} from "@/lib/readium/fixedLayoutGestures"
import {
  buildFixedLayoutSpreads,
  spreadIndexForPage,
} from "@/lib/readium/fixedLayoutPagination"
import { resolveFixedBackgroundColor } from "@/lib/readium/fixedLayoutPreferences"
import { type PdfOutlineItem, PdfNavigator } from "@/lib/readium/PdfNavigator"
import { useAppUiStore } from "@/stores/appUiStore"

export type ReadiumPdfReaderProps = {
  bookTitle: string
  bookAuthors?: string[]
  fileUrl: string
  initialSavedLocator: Locator | null
  libraryId: string | null
  bookId: number
  format: string
  progressSyncEnabled: boolean
}

function usePdfLayout(landscape: boolean) {
  const { resolvedTheme } = useTheme()
  const background = useAppUiStore((state) => state.fixedLayout.background)
  const navigationMode = useAppUiStore(
    (state) => state.fixedLayout.navigationMode,
  )
  const spreadMode = useAppUiStore((state) => state.fixedLayout.spreadMode)
  const direction = useAppUiStore((state) => state.fixedLayout.direction)
  const backgroundColor = resolveFixedBackgroundColor(background, resolvedTheme)
  const doublePage =
    navigationMode === "horizontal" &&
    (spreadMode === "double" || (spreadMode === "auto" && landscape))
  return { navigationMode, direction, backgroundColor, doublePage }
}

function resolveActivePdfOutlineItem(
  outlineItems: PdfOutlineItem[],
  pageNum: number,
): PdfOutlineItem | null {
  if (outlineItems.length === 0) return null
  let best: PdfOutlineItem | null = null
  for (const item of outlineItems) {
    if (
      item.pageNumber <= pageNum &&
      (!best || item.pageNumber >= best.pageNumber)
    ) {
      best = item
    }
  }
  return best ?? outlineItems[0] ?? null
}

function PdfZoomControls({
  chromeVisible,
  currentZoomScale,
  onZoomOut,
  onZoomReset,
  onZoomIn,
}: {
  chromeVisible: boolean
  currentZoomScale: number
  onZoomOut: () => void
  onZoomReset: () => void
  onZoomIn: () => void
}) {
  return (
    <div className="flex items-center gap-1" data-reader-window-no-drag="true">
      <button
        type="button"
        className="reader-chrome-icon-btn"
        data-chrome-visible={chromeVisible ? "true" : "false"}
        data-shape="circle"
        disabled={currentZoomScale <= 1.01}
        aria-label="Zoom out"
        title="Zoom out (⌘-)"
        onClick={onZoomOut}
      >
        <Minus className="size-[15px]" />
      </button>
      <button
        type="button"
        className="h-8 min-w-12 rounded-full px-2 text-xs font-medium tabular-nums text-reader-chrome-fg/90 transition-colors hover:bg-[var(--reader-chrome-hover)] disabled:opacity-60"
        disabled={Math.abs(currentZoomScale - 1) < 0.01}
        aria-label="Reset zoom"
        title="Reset zoom (⌘0)"
        onClick={onZoomReset}
      >
        {Math.round(currentZoomScale * 100)}%
      </button>
      <button
        type="button"
        className="reader-chrome-icon-btn"
        data-chrome-visible={chromeVisible ? "true" : "false"}
        data-shape="circle"
        disabled={currentZoomScale >= 3.99}
        aria-label="Zoom in"
        title="Zoom in (⌘+)"
        onClick={onZoomIn}
      >
        <Plus className="size-[15px]" />
      </button>
    </div>
  )
}

function usePdfZoomShortcuts(
  enabled: boolean,
  onZoomIn: () => void,
  onZoomOut: () => void,
  onZoomReset: () => void,
) {
  useEffect(() => {
    if (!enabled) return
    const handleZoomKey = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey) return
      if (event.key === "=" || event.key === "+") {
        event.preventDefault()
        onZoomIn()
      } else if (event.key === "-") {
        event.preventDefault()
        onZoomOut()
      } else if (event.key === "0") {
        event.preventDefault()
        onZoomReset()
      }
    }
    window.addEventListener("keydown", handleZoomKey)
    return () => window.removeEventListener("keydown", handleZoomKey)
  }, [enabled, onZoomIn, onZoomOut, onZoomReset])
}

function buildPdfTocRows(
  outlineItems: PdfOutlineItem[],
  totalPages: number,
  formatPageTitle: (page: number) => string,
): ReadiumTocRow[] {
  if (outlineItems.length > 0) {
    return outlineItems.map((item) => ({
      key: item.key,
      depth: item.depth,
      title: item.title,
      href: `page-${item.pageNumber}`,
      type: "application/pdf",
    }))
  }
  if (totalPages < 1) return []
  return Array.from({ length: totalPages }, (_, index) => ({
    key: `page-${index + 1}`,
    depth: 0,
    title: formatPageTitle(index + 1),
    href: `page-${index + 1}`,
    type: "application/pdf",
  }))
}

function PdfErrorChrome({
  readerRootRef,
  showChrome,
  scheduleChromeHide,
  backgroundColor,
  bookTitle,
  initError,
}: {
  readerRootRef: ReturnType<typeof useReadingChrome>["readerRootRef"]
  showChrome: () => void
  scheduleChromeHide: () => void
  backgroundColor: string
  bookTitle: string
  initError: string
}) {
  const { t } = useTranslation()
  return (
    <ReaderChromeShell
      readerRootRef={readerRootRef}
      chromeVisible
      showChrome={showChrome}
      scheduleChromeHide={scheduleChromeHide}
      readerMode="fixed-layout"
      readerBackgroundColor={backgroundColor}
      topBar={{
        bookTitle,
        chapterTitle: "",
        bookmarked: false,
        showReaderActions: false,
        onToggleToc: () => {},
        onToggleBookmark: () => {},
        onToggleSettings: () => {},
      }}
      tocPanel={null}
      settingsPanel={null}
      main={
        <div className="flex min-h-0 w-full flex-1 items-center justify-center bg-reader-bg p-8 text-center text-reader-fg">
          <div className="flex max-w-md flex-col items-center gap-4">
            <p className="font-medium text-destructive">
              {t("reader.loadFailed")}
            </p>
            <p className="select-text whitespace-pre-wrap break-words text-sm text-reader-chrome-muted">
              {initError}
            </p>
            <button
              type="button"
              className="h-9 rounded-md border border-reader-chrome-border bg-[var(--reader-chrome-action-surface)] px-5 text-sm font-medium text-[var(--reader-chrome-action-text)] transition-colors hover:bg-[var(--reader-chrome-hover)]"
              onClick={() => window.location.reload()}
            >
              {t("common.retry")}
            </button>
          </div>
        </div>
      }
    />
  )
}

function PdfSurfaceCanvas({
  containerRef,
  backgroundColor,
  readiumNavReady,
  navigationMode,
  horizontalScrollerRef,
  spreads,
  currentSpreadIndex,
  direction,
  zoomed,
  goToSpread,
  verticalScrollRef,
  onVerticalScroll,
  totalPages,
  pageNum,
}: {
  containerRef: React.RefObject<HTMLDivElement>
  backgroundColor: string
  readiumNavReady: boolean
  navigationMode: "horizontal" | "vertical"
  horizontalScrollerRef: React.RefObject<HTMLDivElement>
  spreads: ReturnType<typeof buildFixedLayoutSpreads>
  currentSpreadIndex: number
  direction: "ltr" | "rtl"
  zoomed: boolean
  goToSpread: (index: number) => void
  verticalScrollRef: React.RefObject<HTMLDivElement>
  onVerticalScroll: () => void
  totalPages: number
  pageNum: number
}) {
  const { t } = useTranslation()
  return (
    <div
      data-reader-share-surface
      ref={containerRef}
      className="relative flex min-h-0 min-w-0 flex-1 basis-0 flex-col items-center justify-center overflow-hidden"
      style={{ backgroundColor }}
    >
      {!readiumNavReady ? (
        <div className="text-sm text-muted-foreground">
          {t("reader.loadingPdf")}
        </div>
      ) : navigationMode === "horizontal" ? (
        <FixedLayoutNativePager
          scrollerRef={horizontalScrollerRef}
          spreads={spreads}
          currentSpreadIndex={currentSpreadIndex}
          direction={direction}
          zoomed={zoomed}
          onSpreadIndexChange={goToSpread}
          renderSpread={(spread) => (
            <div
              data-fixed-layout-panzoom-target
              className="relative flex h-full w-full min-w-0 items-center justify-center"
            >
              <canvas
                data-pdf-spread-page={spread[0]}
                className="block max-h-none max-w-none shrink-0 shadow-md"
              />
            </div>
          )}
        />
      ) : (
        <div
          ref={verticalScrollRef}
          className="h-full w-full overflow-auto overscroll-contain"
          onScroll={onVerticalScroll}
        >
          {Array.from({ length: totalPages }, (_, index) => {
            const page = index + 1
            const shouldRender = Math.abs(page - pageNum) <= 2
            return (
              <div
                key={page}
                data-pdf-page-slot={page}
                className="relative flex min-h-full w-full items-center justify-center p-4"
              >
                {shouldRender ? (
                  <canvas
                    data-pdf-page={page}
                    className="block max-h-none max-w-none shrink-0 shadow-md"
                  />
                ) : null}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

function resolvePdfSpreadMode(
  navigationMode: "horizontal" | "vertical",
  doublePage: boolean,
): "single" | "double" {
  return navigationMode === "vertical"
    ? "single"
    : doublePage
      ? "double"
      : "single"
}

function usePdfVerticalWheelZoom({
  containerRef,
  verticalScrollRef,
  verticalScaleRef,
  navRef,
  navigationMode,
  readiumNavReady,
  setVerticalZoomScale,
  renderPdfPages,
}: {
  containerRef: React.RefObject<HTMLDivElement | null>
  verticalScrollRef: React.RefObject<HTMLDivElement | null>
  verticalScaleRef: React.MutableRefObject<number>
  navRef: React.MutableRefObject<PdfNavigator | null>
  navigationMode: "horizontal" | "vertical"
  readiumNavReady: boolean
  setVerticalZoomScale: (scale: number) => void
  renderPdfPages: () => void
}) {
  useEffect(() => {
    const container = containerRef.current
    if (!container || navigationMode !== "vertical" || !readiumNavReady) return
    const onWheel = (event: WheelEvent) => {
      const rect = container.getBoundingClientRect()
      const input = {
        clientX: event.clientX,
        clientY: event.clientY,
        ctrlKey: event.ctrlKey,
        metaKey: event.metaKey,
        deltaMode: event.deltaMode,
        deltaX: event.deltaX,
        deltaY: event.deltaY,
        deltaZ: event.deltaZ,
        timeStamp: event.timeStamp,
      }
      const factor = wheelZoomFactor(input, {
        width: rect.width,
        height: rect.height,
      })
      if (factor === null) return
      event.preventDefault()

      const previousScale = verticalScaleRef.current
      const scale = zoomAtPoint(
        { scale: previousScale, offsetX: 0, offsetY: 0 },
        factor,
        {
          x: event.clientX - rect.left - rect.width / 2,
          y: event.clientY - rect.top - rect.height / 2,
        },
        { width: rect.width, height: rect.height },
        1,
        4,
      ).scale
      const scroll = verticalScrollRef.current
      const ratio = scale / previousScale
      if (scroll && ratio !== 1) {
        const localX = event.clientX - rect.left
        const localY = event.clientY - rect.top
        scroll
          .querySelectorAll<HTMLCanvasElement>("canvas[data-pdf-page]")
          .forEach((canvas) => {
            const width = Number.parseFloat(canvas.style.width)
            const height = Number.parseFloat(canvas.style.height)
            if (Number.isFinite(width))
              canvas.style.width = `${width * ratio}px`
            if (Number.isFinite(height))
              canvas.style.height = `${height * ratio}px`
          })
        scroll.scrollLeft = (scroll.scrollLeft + localX) * ratio - localX
        scroll.scrollTop = (scroll.scrollTop + localY) * ratio - localY
      }
      verticalScaleRef.current = scale
      setVerticalZoomScale(scale)
      const nav = navRef.current
      if (nav) nav.renderScale = scale
      renderPdfPages()
    }
    container.addEventListener("wheel", onWheel, { passive: false })
    return () => container.removeEventListener("wheel", onWheel)
  }, [
    containerRef,
    navRef,
    navigationMode,
    readiumNavReady,
    renderPdfPages,
    setVerticalZoomScale,
    verticalScaleRef,
    verticalScrollRef,
  ])
}

function derivePdfReaderFlags({
  activeOutlineItem,
  bookmarksOpen,
  currentLocator,
  direction,
  format,
  horizontalZoomScale,
  initError,
  libraryId,
  navigationMode,
  progressSyncEnabled,
  readiumNavReady,
  settingsOpen,
  tocOpen,
  totalPages,
  verticalZoomScale,
}: {
  activeOutlineItem: PdfOutlineItem | null
  bookmarksOpen: boolean
  currentLocator: Locator | null
  direction: "ltr" | "rtl"
  format: string
  horizontalZoomScale: number
  initError: string | null
  libraryId: string | null
  navigationMode: "horizontal" | "vertical"
  progressSyncEnabled: boolean
  readiumNavReady: boolean
  settingsOpen: boolean
  tocOpen: boolean
  totalPages: number
  verticalZoomScale: number
}) {
  const panelsOpen = tocOpen || bookmarksOpen || settingsOpen
  const pageNum = currentLocator?.locations?.position ?? 1
  const displayProgression =
    displayProgressionForPosition(pageNum, totalPages) ?? null
  return {
    panelsOpen,
    pageNum,
    activeTocKey: activeOutlineItem ? activeOutlineItem.key : `page-${pageNum}`,
    chapterTitle: activeOutlineItem?.title ?? "",
    displayProgression,
    progressPercent: (displayProgression ?? 0) * 100,
    syncEnabled:
      progressSyncEnabled &&
      Boolean(libraryId) &&
      format.length > 0 &&
      totalPages > 0,
    currentZoomScale:
      navigationMode === "horizontal" ? horizontalZoomScale : verticalZoomScale,
    shortcutsActive: readiumNavReady && !initError,
    keyboardTurnActive: readiumNavReady && !panelsOpen && !initError,
    edgeTurnActive:
      navigationMode === "horizontal" && readiumNavReady && !panelsOpen,
    isRtl: direction === "rtl",
  }
}

export function ReadiumPdfReader({
  bookTitle,
  bookAuthors,
  fileUrl,
  initialSavedLocator,
  libraryId,
  bookId,
  format,
  progressSyncEnabled,
}: ReadiumPdfReaderProps) {
  const { t } = useTranslation()
  const containerRef = useRef<HTMLDivElement>(null)
  const horizontalScrollerRef = useRef<HTMLDivElement>(null)
  const verticalScrollRef = useRef<HTMLDivElement>(null)
  const verticalScrollPageChangeRef = useRef(false)
  const verticalScaleRef = useRef(1)
  const wheelTurnRef = useRef(createWheelPageTurnState())
  const navRef = useRef<PdfNavigator | null>(null)
  const {
    tocOpen,
    bookmarksOpen,
    settingsOpen,
    toggleToc,
    toggleBookmarks,
    toggleSettings,
    closePanels,
  } = useReaderPanels()
  const panelsOpen = tocOpen || bookmarksOpen || settingsOpen
  const { readerRootRef, chromeVisible, showChrome, scheduleChromeHide } =
    useReadingChrome(false, panelsOpen)
  const [initError, setInitError] = useState<string | null>(null)
  const [readiumNavReady, setReadiumNavReady] = useState(false)
  const [currentLocator, setCurrentLocator] = useState<Locator | null>(null)
  const history = useReaderNavigationHistory({
    libraryId,
    bookId,
    format,
    currentLocator,
    enabled: progressSyncEnabled,
  })
  const readerBookmarks = useReaderBookmarks({
    libraryId,
    bookId,
    format,
    currentLocator,
  })
  const [totalPages, setTotalPages] = useState(0)
  const [outlineItems, setOutlineItems] = useState<PdfOutlineItem[]>([])
  const [verticalZoomScale, setVerticalZoomScale] = useState(1)
  const [landscape, setLandscape] = useState(true)
  const { navigationMode, direction, backgroundColor, doublePage } =
    usePdfLayout(landscape)
  const pageNum = currentLocator?.locations?.position ?? 1
  const spreads = useMemo(
    () => buildFixedLayoutSpreads(totalPages, doublePage),
    [doublePage, totalPages],
  )
  const currentSpreadIndex = spreadIndexForPage(spreads, pageNum)

  const tocRows = useMemo(
    () =>
      buildPdfTocRows(outlineItems, totalPages, (page) =>
        t("reader.pageCount", { current: page, total: "" }).replace(" / ", ""),
      ),
    [outlineItems, t, totalPages],
  )

  const activeOutlineItem = useMemo(
    () => resolveActivePdfOutlineItem(outlineItems, pageNum),
    [outlineItems, pageNum],
  )

  useEffect(() => {
    let cancelled = false
    const nav = new PdfNavigator(fileUrl, {
      positionChanged: (locator) => {
        if (!cancelled) setCurrentLocator(locator)
      },
    })

    void (async () => {
      try {
        await nav.load(initialSavedLocator)
        if (cancelled) {
          await nav.destroy()
          return
        }
        navRef.current = nav
        const outline = await nav.getOutlineToc().catch(() => [])
        if (cancelled) {
          await nav.destroy()
          return
        }
        setOutlineItems(outline)
        setTotalPages(nav.totalPages)
        setCurrentLocator(nav.currentLocator)
        setReadiumNavReady(true)
      } catch (error) {
        if (!cancelled) setInitError(errorMessage(error))
      }
    })()

    return () => {
      cancelled = true
      setReadiumNavReady(false)
      setOutlineItems([])
      navRef.current = null
      void nav.destroy()
    }
  }, [fileUrl, initialSavedLocator])

  const renderPdfPages = useCallback(() => {
    const nav = navRef.current
    const container = containerRef.current
    if (!nav || !container || !readiumNavReady) return
    nav.spreadMode = resolvePdfSpreadMode(navigationMode, doublePage)
    const { width, height } = container.getBoundingClientRect()
    if (width <= 0 || height <= 0) return

    if (navigationMode === "horizontal") {
      horizontalScrollerRef.current
        ?.querySelectorAll<HTMLCanvasElement>("canvas[data-pdf-spread-page]")
        .forEach((canvas) => {
          const page = Number(canvas.dataset.pdfSpreadPage)
          if (!Number.isFinite(page)) return
          void nav.renderPageAt(canvas, page, width, height, direction, true)
        })
      return
    }

    verticalScrollRef.current
      ?.querySelectorAll<HTMLCanvasElement>("canvas[data-pdf-page]")
      .forEach((canvas) => {
        const page = Number(canvas.dataset.pdfPage)
        if (Number.isFinite(page) && Math.abs(page - pageNum) <= 2) {
          void nav.renderSinglePage(canvas, page, width, height)
        }
      })
  }, [direction, doublePage, navigationMode, pageNum, readiumNavReady])

  useEffect(() => {
    renderPdfPages()
  }, [renderPdfPages])

  useEffect(() => {
    const container = containerRef.current
    if (!container || !readiumNavReady) return
    let frame = 0
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect
      setLandscape((current) => {
        const next = width > height
        return current === next ? current : next
      })
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(renderPdfPages)
    })
    observer.observe(container)
    return () => {
      cancelAnimationFrame(frame)
      observer.disconnect()
    }
  }, [readiumNavReady, renderPdfPages])

  useEffect(() => {
    const nav = navRef.current
    if (!nav) return
    nav.spreadMode = resolvePdfSpreadMode(navigationMode, doublePage)
    if (navigationMode === "horizontal") {
      const spreadStart = spreads[currentSpreadIndex]?.[0]
      if (spreadStart && spreadStart !== nav.currentPage) {
        nav.goToPage(spreadStart)
      }
    }
  }, [currentSpreadIndex, doublePage, navigationMode, spreads])

  const goToPdfPage = useCallback(
    (pageNumber: number, recordHistory = false) => {
      const nav = navRef.current
      if (!nav) return
      nav.goToPage(pageNumber)
      if (recordHistory) history.jump(locatorToJson(nav.currentLocator))
      if (navigationMode === "vertical") {
        requestAnimationFrame(() => {
          verticalScrollRef.current
            ?.querySelector<HTMLElement>(`[data-pdf-page-slot="${pageNumber}"]`)
            ?.scrollIntoView({ block: "start" })
        })
      }
    },
    [history, navigationMode],
  )
  const onBookmarkSelect = useCallback(
    (bookmark: ReadiumBookmarkRow) => {
      const nav = navRef.current
      if (!nav) return
      const storedPage = pdfPageForBookmark(bookmark.locator, totalPages)
      if (storedPage !== null) {
        goToPdfPage(storedPage, true)
        closePanels()
        return
      }
      const locator = deserializeReaderBookmarkLocator(bookmark.locator)
      if (!locator) return
      nav.go(locator)
      goToPdfPage(nav.currentPage, true)
      closePanels()
    },
    [closePanels, goToPdfPage, totalPages],
  )
  const goToSpread = useCallback(
    (spreadIndex: number) => {
      const page = spreads[spreadIndex]?.[0]
      if (page) {
        history.dismissRemoteHint()
        goToPdfPage(page)
      }
    },
    [goToPdfPage, history, spreads],
  )
  const onPrevious = useCallback(() => {
    history.dismissRemoteHint()
    const nav = navRef.current
    if (!nav) return
    if (navigationMode === "horizontal") {
      goToSpread(Math.max(0, currentSpreadIndex - 1))
    } else {
      nav.goBackward()
      goToPdfPage(nav.currentPage)
    }
  }, [history, currentSpreadIndex, goToPdfPage, goToSpread, navigationMode])
  const onNext = useCallback(() => {
    history.dismissRemoteHint()
    const nav = navRef.current
    if (!nav) return
    if (navigationMode === "horizontal") {
      goToSpread(Math.min(spreads.length - 1, currentSpreadIndex + 1))
    } else {
      nav.goForward()
      goToPdfPage(nav.currentPage)
    }
  }, [
    history,
    currentSpreadIndex,
    goToPdfPage,
    goToSpread,
    navigationMode,
    spreads.length,
  ])

  const handleUnzoomedWheel = useCallback(
    (event: WheelEvent): boolean => {
      const horizontalTrackpad =
        event.deltaMode === WheelEvent.DOM_DELTA_PIXEL &&
        Math.abs(event.deltaX) > Math.abs(event.deltaY)
      if (horizontalTrackpad) return false

      const turn = consumeWheelPageTurn(
        wheelTurnRef.current,
        {
          clientX: event.clientX,
          clientY: event.clientY,
          ctrlKey: event.ctrlKey,
          metaKey: event.metaKey,
          deltaMode: event.deltaMode,
          deltaX: event.deltaX,
          deltaY: event.deltaY,
          deltaZ: event.deltaZ,
          timeStamp: event.timeStamp,
        },
        {
          width: horizontalScrollerRef.current?.clientWidth ?? 1,
          height: horizontalScrollerRef.current?.clientHeight ?? 1,
        },
      )
      if (!turn) return true
      const turnDirection =
        turn.axis === "x" && direction === "rtl"
          ? -turn.direction
          : turn.direction
      if (turnDirection > 0) onNext()
      else onPrevious()
      return true
    },
    [direction, onNext, onPrevious],
  )
  const onZoomSettled = useCallback(
    (scale: number) => {
      const nav = navRef.current
      const container = containerRef.current
      const canvas =
        horizontalScrollerRef.current?.querySelector<HTMLCanvasElement>(
          `canvas[data-pdf-spread-page="${spreads[currentSpreadIndex]?.[0] ?? 1}"]`,
        )
      if (!nav || !container || !canvas) return
      nav.renderScale = scale
      const { width, height } = container.getBoundingClientRect()
      void nav.renderPageAt(
        canvas,
        spreads[currentSpreadIndex]?.[0] ?? 1,
        width,
        height,
        direction,
        true,
      )
    },
    [currentSpreadIndex, direction, spreads],
  )
  const {
    zoomed,
    scale: horizontalZoomScale,
    zoomIn: horizontalZoomIn,
    zoomOut: horizontalZoomOut,
    resetZoom: horizontalResetZoom,
  } = useFixedLayoutPanzoom({
    scrollerRef: horizontalScrollerRef,
    targetKey: `${navigationMode}-${currentSpreadIndex}-${direction}-${doublePage}`,
    maxScale: 4,
    onUnzoomedWheel: handleUnzoomedWheel,
    onZoomSettled,
  })

  const applyVerticalZoom = useCallback(
    (nextScale: number) => {
      const clamped = Math.max(
        1,
        Math.min(4, Math.round(nextScale * 100) / 100),
      )
      const previousScale = verticalScaleRef.current
      const ratio = clamped / previousScale
      const scroll = verticalScrollRef.current
      if (scroll && ratio !== 1) {
        const centerX = scroll.clientWidth / 2
        const centerY = scroll.clientHeight / 2
        scroll
          .querySelectorAll<HTMLCanvasElement>("canvas[data-pdf-page]")
          .forEach((canvas) => {
            const width = Number.parseFloat(canvas.style.width)
            const height = Number.parseFloat(canvas.style.height)
            if (Number.isFinite(width))
              canvas.style.width = `${width * ratio}px`
            if (Number.isFinite(height))
              canvas.style.height = `${height * ratio}px`
          })
        scroll.scrollLeft = (scroll.scrollLeft + centerX) * ratio - centerX
        scroll.scrollTop = (scroll.scrollTop + centerY) * ratio - centerY
      }
      verticalScaleRef.current = clamped
      setVerticalZoomScale(clamped)
      const nav = navRef.current
      if (nav) nav.renderScale = clamped
      renderPdfPages()
    },
    [renderPdfPages],
  )

  const {
    activeTocKey,
    chapterTitle,
    displayProgression,
    progressPercent,
    syncEnabled,
    currentZoomScale,
    shortcutsActive,
    keyboardTurnActive,
    edgeTurnActive,
    isRtl,
  } = derivePdfReaderFlags({
    activeOutlineItem,
    bookmarksOpen,
    currentLocator,
    direction,
    format,
    horizontalZoomScale,
    initError,
    libraryId,
    navigationMode,
    progressSyncEnabled,
    readiumNavReady,
    settingsOpen,
    tocOpen,
    totalPages,
    verticalZoomScale,
  })

  useLocatorProgressSync({
    enabled: syncEnabled,
    libraryId,
    bookId,
    format,
    currentLocator,
    displayProgression,
  })

  const handleZoomIn = useCallback(() => {
    if (navigationMode === "horizontal") horizontalZoomIn()
    else applyVerticalZoom(verticalScaleRef.current + 0.25)
  }, [applyVerticalZoom, horizontalZoomIn, navigationMode])
  const handleZoomOut = useCallback(() => {
    if (navigationMode === "horizontal") horizontalZoomOut()
    else applyVerticalZoom(verticalScaleRef.current - 0.25)
  }, [applyVerticalZoom, horizontalZoomOut, navigationMode])
  const handleZoomReset = useCallback(() => {
    if (navigationMode === "horizontal") horizontalResetZoom()
    else applyVerticalZoom(1)
  }, [applyVerticalZoom, horizontalResetZoom, navigationMode])

  usePdfZoomShortcuts(
    shortcutsActive,
    handleZoomIn,
    handleZoomOut,
    handleZoomReset,
  )

  useEffect(() => {
    if (navigationMode !== "horizontal") return
    const nav = navRef.current
    if (!nav) return
    nav.renderScale = 1
    renderPdfPages()
  }, [navigationMode, renderPdfPages])

  useEffect(() => {
    if (navigationMode !== "vertical" || !readiumNavReady) return
    if (verticalScrollPageChangeRef.current) {
      verticalScrollPageChangeRef.current = false
      return
    }
    goToPdfPage(pageNum)
  }, [goToPdfPage, navigationMode, pageNum, readiumNavReady])

  const onVerticalScroll = useCallback(() => {
    const viewport = verticalScrollRef.current
    const nav = navRef.current
    if (!viewport || !nav || viewport.clientHeight <= 0) return
    const viewportCenter = viewport.scrollTop + viewport.clientHeight / 2
    let nextPage = nav.currentPage
    let closestDistance = Number.POSITIVE_INFINITY
    viewport
      .querySelectorAll<HTMLElement>("[data-pdf-page-slot]")
      .forEach((slot) => {
        const page = Number(slot.dataset.pdfPageSlot)
        const center = slot.offsetTop + slot.offsetHeight / 2
        const distance = Math.abs(center - viewportCenter)
        if (Number.isFinite(page) && distance < closestDistance) {
          nextPage = page
          closestDistance = distance
        }
      })
    if (nextPage === nav.currentPage) return
    history.dismissRemoteHint()
    verticalScrollPageChangeRef.current = true
    nav.goToPage(nextPage)
  }, [history])

  usePdfVerticalWheelZoom({
    containerRef,
    verticalScrollRef,
    verticalScaleRef,
    navRef,
    navigationMode,
    readiumNavReady,
    setVerticalZoomScale,
    renderPdfPages,
  })

  const onProgressSeek = useCallback(
    (progress: number) => {
      const nav = navRef.current
      if (!nav || nav.totalPages < 1) return
      const page = positionForDisplayProgressPercent(progress, nav.totalPages)
      if (page != null) goToPdfPage(page, true)
    },
    [goToPdfPage],
  )
  const resolveProgressCommit = useCallback(
    (progress: number) => {
      const page = positionForDisplayProgressPercent(progress, totalPages)
      return page == null
        ? 0
        : (displayProgressionForPosition(page, totalPages) ?? 0) * 100
    },
    [totalPages],
  )
  const getProgressPreview = useCallback(
    (nextProgress: number) => {
      const total = Math.max(1, totalPages)
      const current =
        positionForDisplayProgressPercent(nextProgress, total) ?? 1
      const label = t("reader.pageCount", { current, total })
      let outlineTitle: string | undefined
      for (const item of outlineItems) {
        if (item.pageNumber <= current) outlineTitle = item.title
      }
      return {
        chapterTitle: outlineTitle ?? label,
        label,
      }
    },
    [outlineItems, t, totalPages],
  )
  const onTocSelect = useCallback(
    (row: ReadiumTocRow) => {
      const match = /^page-(\d+)$/i.exec(row.href)
      if (match) goToPdfPage(Number(match[1]), true)
      closePanels()
    },
    [closePanels, goToPdfPage],
  )

  useReaderKeyboardPageTurn(keyboardTurnActive, isRtl, onPrevious, onNext)
  const { nearLeft, nearRight } = useReaderPaginateEdgeHover(
    edgeTurnActive,
    readerRootRef,
  )

  if (initError) {
    return (
      <PdfErrorChrome
        readerRootRef={readerRootRef}
        showChrome={showChrome}
        scheduleChromeHide={scheduleChromeHide}
        backgroundColor={backgroundColor}
        bookTitle={bookTitle}
        initError={initError}
      />
    )
  }

  return (
    <ReaderChromeShell
      imageActions
      bookAuthors={bookAuthors}
      imagePosition={pageNum}
      getPageImages={async () => {
        const nav = navRef.current
        const container = containerRef.current
        if (!nav || !container) throw new Error("READER_NOT_READY")
        return pdfPageImages(
          nav,
          container,
          navigationMode === "vertical"
            ? null
            : (spreads[currentSpreadIndex] ?? []),
        )
      }}
      historyNavigation={
        <ReaderNavigationButtons
          history={history}
          chromeVisible={chromeVisible}
          getLocationLabel={(locator) =>
            String(pdfPageForBookmark(locator, totalPages) ?? "")
          }
          onNavigate={(locator) => {
            const page = pdfPageForBookmark(locator, totalPages)
            if (page !== null) goToPdfPage(page)
          }}
        />
      }
      readerRootRef={readerRootRef}
      chromeVisible={chromeVisible}
      showChrome={showChrome}
      scheduleChromeHide={scheduleChromeHide}
      panelsOpen={panelsOpen}
      onClosePanels={closePanels}
      readerMode="fixed-layout"
      readerBackgroundColor={backgroundColor}
      topBar={{
        bookTitle,
        chapterTitle,
        bookmarked: readerBookmarks.bookmarked,
        bookmarkDisabled: !readerBookmarks.canToggle,
        tocOpen,
        bookmarksOpen,
        settingsOpen,
        rightActionsStart: (
          <PdfZoomControls
            chromeVisible={chromeVisible}
            currentZoomScale={currentZoomScale}
            onZoomOut={handleZoomOut}
            onZoomReset={handleZoomReset}
            onZoomIn={handleZoomIn}
          />
        ),
        onToggleToc: toggleToc,
        onToggleBookmarks: toggleBookmarks,
        onToggleBookmark: () => void readerBookmarks.toggleCurrentBookmark(),
        onToggleSettings: toggleSettings,
      }}
      tocPanel={
        <ReadiumTocPanel
          visible={tocOpen}
          rows={tocRows}
          activeKey={activeTocKey}
          onSelect={onTocSelect}
          onClose={closePanels}
        />
      }
      bookmarkPanel={
        <ReadiumBookmarkPanel
          visible={bookmarksOpen}
          bookmarks={readerBookmarks.bookmarks}
          activeBookmarkLocatorKey={readerBookmarks.currentBookmarkLocatorKey}
          loading={readerBookmarks.loading}
          mutating={readerBookmarks.mutating}
          error={readerBookmarks.loadError}
          onRetry={readerBookmarks.retry}
          onSelect={onBookmarkSelect}
          onDelete={readerBookmarks.deleteBookmark}
          onClose={closePanels}
        />
      }
      settingsPanel={
        <ReaderSidePanelFrame visible={settingsOpen} side="right">
          <ReaderSidePanelHeader
            title={t("reader.settingsShort")}
            icon={Settings}
            onClose={closePanels}
          />
          <ReaderSidePanelScrollArea className={READER_SETTINGS_CONTENT_CLASS}>
            <FixedLayoutSettingsPanel showPageDirection />
          </ReaderSidePanelScrollArea>
        </ReaderSidePanelFrame>
      }
      edgeTurnOverlays={
        navigationMode === "horizontal" ? (
          <ReaderPaginateEdgeTurnStrips
            direction={direction}
            showPrev={isRtl ? nearRight : nearLeft}
            showNext={isRtl ? nearLeft : nearRight}
            onPrev={onPrevious}
            onNext={onNext}
            prevLabel={t("reader.prevPage")}
            nextLabel={t("reader.nextPage")}
          />
        ) : null
      }
      bottomStatusBar={
        <ReaderBottomStatusBar
          visible={chromeVisible}
          direction={direction}
          emphasizePositionLabel
          leftText={
            totalPages > 0
              ? t("reader.pageCount", { current: pageNum, total: totalPages })
              : undefined
          }
          progress={progressPercent}
          getProgressPreview={getProgressPreview}
          resolveProgressCommit={resolveProgressCommit}
          onProgressChange={onProgressSeek}
          onProgressStepBackward={onPrevious}
          onProgressStepForward={onNext}
        />
      }
      main={
        <PdfSurfaceCanvas
          containerRef={containerRef}
          backgroundColor={backgroundColor}
          readiumNavReady={readiumNavReady}
          navigationMode={navigationMode}
          horizontalScrollerRef={horizontalScrollerRef}
          spreads={spreads}
          currentSpreadIndex={currentSpreadIndex}
          direction={direction}
          zoomed={zoomed}
          goToSpread={goToSpread}
          verticalScrollRef={verticalScrollRef}
          onVerticalScroll={onVerticalScroll}
          totalPages={totalPages}
          pageNum={pageNum}
        />
      }
    />
  )
}
