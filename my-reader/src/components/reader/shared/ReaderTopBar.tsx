import { isTauri } from "@tauri-apps/api/core"
import { getCurrentWindow } from "@tauri-apps/api/window"
import {
  Bookmark,
  FolderBookmark,
  List,
  Search,
  Settings,
  SquarePen,
} from "lucide-react"
import type { ReactNode, MouseEvent as ReactMouseEvent } from "react"
import { useCallback, useEffect, useRef, useState } from "react"
import { useTranslation } from "react-i18next"
import { isMacPlatform, isWindowsPlatform } from "@/lib/platform"
import {
  releaseReaderTrafficLightsToSystemChrome,
  setReaderTrafficLightsVisible,
} from "@/lib/readerTrafficLights"
import { cn } from "@/lib/utils"
import { WindowsWindowControls } from "@/components/common/WindowsWindowControls"

interface ReaderTopBarProps {
  visible: boolean
  bookTitle: string
  chapterTitle: string
  bookmarked: boolean
  bookmarkDisabled?: boolean
  tocOpen?: boolean
  bookmarksOpen?: boolean
  annotationsOpen?: boolean
  searchOpen?: boolean
  settingsOpen?: boolean
  rightActionsStart?: ReactNode
  showReaderActions?: boolean
  previewNativeMacFullscreen?: boolean
  onToggleToc: () => void
  onToggleBookmarks?: () => void
  onToggleAnnotations?: () => void
  onToggleSearch?: () => void
  onToggleBookmark: () => void
  onToggleSettings: () => void
  /** 指针离开顶栏（例如移入 iframe 正文）时触发，用于延迟隐藏工具栏。 */
  scheduleChromeHide?: () => void
}

export function ReaderTopBar({
  visible,
  bookTitle,
  chapterTitle,
  bookmarked,
  bookmarkDisabled = false,
  tocOpen,
  bookmarksOpen,
  annotationsOpen,
  searchOpen,
  settingsOpen,
  rightActionsStart,
  showReaderActions = true,
  previewNativeMacFullscreen = false,
  onToggleToc,
  onToggleBookmarks,
  onToggleAnnotations,
  onToggleSearch,
  onToggleBookmark,
  onToggleSettings,
  scheduleChromeHide,
}: ReaderTopBarProps) {
  const [useNativeMacWindowControls, setUseNativeMacWindowControls] = useState(
    () => !previewNativeMacFullscreen && isTauri() && isMacPlatform(),
  )
  const [isNativeMacFullscreen, setIsNativeMacFullscreen] = useState(false)
  const isNativeMacFullscreenRef = useRef(false)
  const effectiveUseNativeMacWindowControls =
    previewNativeMacFullscreen || useNativeMacWindowControls
  const effectiveNativeMacFullscreen =
    previewNativeMacFullscreen || isNativeMacFullscreen
  const useMacWindowSpacing = previewNativeMacFullscreen || isMacPlatform()
  const useWindowsWindowControls =
    !previewNativeMacFullscreen && isWindowsPlatform()

  useEffect(() => {
    if (previewNativeMacFullscreen) {
      setUseNativeMacWindowControls(false)
      return
    }
    if (!isTauri() || !isMacPlatform()) {
      setUseNativeMacWindowControls(false)
      return
    }

    let canceled = false
    const win = getCurrentWindow()

    async function syncNativeMacTitleBar(): Promise<void> {
      try {
        if (!(await win.isDecorated())) {
          await win.setDecorations(true)
        }
        await win.setTitleBarStyle("overlay")
        const decorated = await win.isDecorated()
        if (!canceled) {
          setUseNativeMacWindowControls(decorated)
        }
      } catch (e) {
        console.error("Failed to sync native macOS reader title bar:", e)
        if (!canceled) {
          setUseNativeMacWindowControls(false)
        }
      }
    }

    void syncNativeMacTitleBar()

    return () => {
      canceled = true
    }
  }, [previewNativeMacFullscreen])

  useEffect(() => {
    isNativeMacFullscreenRef.current = effectiveNativeMacFullscreen
  }, [effectiveNativeMacFullscreen])

  useEffect(() => {
    if (previewNativeMacFullscreen) {
      setIsNativeMacFullscreen(false)
      return
    }
    if (!isTauri() || !isMacPlatform()) {
      setIsNativeMacFullscreen(false)
      return
    }

    let canceled = false
    let unlistenResize: (() => void) | undefined
    const win = getCurrentWindow()

    async function syncFullscreenState(): Promise<void> {
      try {
        const fullscreen = await win.isFullscreen()
        if (!canceled) {
          setIsNativeMacFullscreen(fullscreen)
        }
      } catch (e) {
        console.error("Failed to sync macOS reader fullscreen state:", e)
        if (!canceled) {
          setIsNativeMacFullscreen(false)
        }
      }
    }

    void syncFullscreenState()
    void win
      .onResized(() => {
        void syncFullscreenState()
      })
      .then((unlisten) => {
        if (canceled) {
          unlisten()
          return
        }
        unlistenResize = unlisten
      })
      .catch((e) => {
        console.error("Failed to listen to macOS reader resize events:", e)
      })

    return () => {
      canceled = true
      unlistenResize?.()
    }
  }, [previewNativeMacFullscreen])

  useEffect(() => {
    if (previewNativeMacFullscreen) return
    if (!useNativeMacWindowControls) return

    if (isNativeMacFullscreen) {
      void releaseReaderTrafficLightsToSystemChrome().catch((e) => {
        console.error(
          "Failed to release macOS traffic lights to system chrome:",
          e,
        )
      })
      return
    }

    void setReaderTrafficLightsVisible(visible).catch((e) => {
      console.error("Failed to sync native macOS traffic lights visibility:", e)
    })
  }, [
    isNativeMacFullscreen,
    previewNativeMacFullscreen,
    useNativeMacWindowControls,
    visible,
  ])

  useEffect(() => {
    if (previewNativeMacFullscreen) return
    if (!useNativeMacWindowControls) return

    return () => {
      const restore = isNativeMacFullscreenRef.current
        ? releaseReaderTrafficLightsToSystemChrome
        : () => setReaderTrafficLightsVisible(true)

      void restore().catch((e) => {
        console.error("Failed to restore native macOS traffic lights:", e)
      })
    }
  }, [previewNativeMacFullscreen, useNativeMacWindowControls])

  const closeWindow = useCallback(() => {
    if (!isTauri()) return
    void getCurrentWindow().close()
  }, [])

  const minimizeWindow = useCallback(() => {
    if (!isTauri()) return
    void getCurrentWindow().minimize()
  }, [])

  const toggleMaximizeWindow = useCallback(() => {
    if (!isTauri()) return
    void getCurrentWindow().toggleMaximize()
  }, [])

  const startWindowDrag = useCallback(() => {
    if (!isTauri()) return
    void getCurrentWindow().startDragging()
  }, [])

  const startWindowDragFromHeader = useCallback(
    (event: ReactMouseEvent<HTMLElement>) => {
      if (event.button !== 0) return
      const target = event.target
      if (!(target instanceof Element)) return
      if (
        target.closest(
          'button,a,input,select,textarea,[role="button"],[data-reader-window-no-drag="true"]',
        )
      ) {
        return
      }
      event.preventDefault()
      if (event.detail === 2) {
        toggleMaximizeWindow()
      } else {
        startWindowDrag()
      }
    },
    [startWindowDrag, toggleMaximizeWindow],
  )
  const chromeVisibilityClass = cn(
    "transition-opacity duration-300 ease-out",
    visible ? "opacity-100" : "opacity-0",
  )
  const visibleChapterTitle = chapterTitle.trim()

  return (
    <header
      className={cn(
        "reader-window-header z-50 grid w-full grid-cols-[max-content_minmax(0,1fr)_max-content] items-center gap-3 pr-[9px]",
        useMacWindowSpacing ? "pl-[9px]" : "pl-5",
        !visible && "pointer-events-none",
      )}
      onMouseDown={startWindowDragFromHeader}
      onPointerDown={(event) => {
        if (event.pointerType !== "mouse") startWindowDragFromHeader(event)
      }}
      onPointerLeave={
        visible && scheduleChromeHide
          ? () => {
              scheduleChromeHide()
            }
          : undefined
      }
    >
      <div
        className={cn(
          "relative z-10 flex min-w-0 items-center justify-start",
          useMacWindowSpacing ? "gap-4" : "gap-5",
          chromeVisibilityClass,
        )}
      >
        <ReaderWindowButtons
          side="left"
          windows={useWindowsWindowControls}
          native={effectiveUseNativeMacWindowControls}
          fullscreen={effectiveNativeMacFullscreen}
          onClose={closeWindow}
          onMinimize={minimizeWindow}
          onZoom={toggleMaximizeWindow}
        />
        {showReaderActions ? (
          <ReaderNavigationActions
            visible={visible}
            tocOpen={tocOpen}
            bookmarksOpen={bookmarksOpen}
            annotationsOpen={annotationsOpen}
            onToggleToc={onToggleToc}
            onToggleBookmarks={onToggleBookmarks}
            onToggleAnnotations={onToggleAnnotations}
          />
        ) : null}
      </div>

      <div
        className={cn(
          "relative z-10 h-full w-full max-w-[42rem] min-w-0 justify-self-center overflow-hidden text-center",
          chromeVisibilityClass,
        )}
      >
        <span className="absolute inset-x-0 top-1/2 block w-full -translate-y-1/2 select-none truncate text-sm font-semibold leading-4 text-reader-chrome-fg/80">
          {bookTitle}
        </span>
        {visibleChapterTitle ? (
          <span className="absolute inset-x-0 top-[36px] block w-full select-none truncate text-xs font-medium leading-3 text-reader-chrome-muted/80">
            {visibleChapterTitle}
          </span>
        ) : null}
      </div>

      <div className="relative z-10 flex h-full items-center justify-end gap-[9px]">
        {showReaderActions ? (
          <ReaderUtilityActions
            visible={visible}
            rightActionsStart={rightActionsStart}
            onToggleSearch={onToggleSearch}
            searchOpen={searchOpen}
            onToggleSettings={onToggleSettings}
            settingsOpen={settingsOpen}
            onToggleBookmark={onToggleBookmark}
            bookmarked={bookmarked}
            bookmarkDisabled={bookmarkDisabled}
          />
        ) : null}
        <ReaderWindowButtons
          side="right"
          windows={useWindowsWindowControls}
          native={effectiveUseNativeMacWindowControls}
          fullscreen={effectiveNativeMacFullscreen}
          chromeVisibilityClass={chromeVisibilityClass}
          onClose={closeWindow}
          onMinimize={minimizeWindow}
          onZoom={toggleMaximizeWindow}
        />
      </div>
    </header>
  )
}

function ReaderNavigationActions({
  visible,
  tocOpen,
  bookmarksOpen,
  annotationsOpen,
  onToggleToc,
  onToggleBookmarks,
  onToggleAnnotations,
}: Pick<
  ReaderTopBarProps,
  | "visible"
  | "tocOpen"
  | "bookmarksOpen"
  | "annotationsOpen"
  | "onToggleToc"
  | "onToggleBookmarks"
  | "onToggleAnnotations"
>) {
  const { t } = useTranslation()
  return (
    <div className="flex items-center gap-[9px]">
      <TopBarButton
        title={t("reader.navigation")}
        onClick={onToggleToc}
        active={tocOpen}
        chromeVisible={visible}
      >
        <List className="size-[17px]" />
      </TopBarButton>
      {onToggleBookmarks ? (
        <TopBarButton
          title={t("reader.bookmarks")}
          onClick={onToggleBookmarks}
          active={bookmarksOpen}
          chromeVisible={visible}
        >
          <FolderBookmark className="size-[17px]" />
        </TopBarButton>
      ) : null}
      {onToggleAnnotations ? (
        <TopBarButton
          title={t("reader.annotations")}
          onClick={onToggleAnnotations}
          active={annotationsOpen}
          chromeVisible={visible}
        >
          <SquarePen className="size-[17px]" />
        </TopBarButton>
      ) : null}
    </div>
  )
}

function ReaderUtilityActions({
  visible,
  rightActionsStart,
  onToggleSearch,
  searchOpen,
  onToggleSettings,
  settingsOpen,
  onToggleBookmark,
  bookmarked,
  bookmarkDisabled,
}: Pick<
  ReaderTopBarProps,
  | "visible"
  | "rightActionsStart"
  | "onToggleSearch"
  | "searchOpen"
  | "onToggleSettings"
  | "settingsOpen"
  | "onToggleBookmark"
  | "bookmarked"
  | "bookmarkDisabled"
>) {
  const { t } = useTranslation()
  return (
    <>
      {rightActionsStart}
      {onToggleSearch ? (
        <TopBarButton
          title={t("reader.search")}
          onClick={onToggleSearch}
          active={searchOpen}
          chromeVisible={visible}
        >
          <Search className="size-[17px]" />
        </TopBarButton>
      ) : null}
      <TopBarButton
        title={t("reader.settings")}
        onClick={onToggleSettings}
        active={settingsOpen}
        chromeVisible={visible}
      >
        <Settings className="size-[17px]" />
      </TopBarButton>
      <TopBarButton
        title={t("reader.bookmark")}
        onClick={onToggleBookmark}
        active={bookmarked}
        pressed={bookmarked}
        disabled={bookmarkDisabled}
        chromeVisible={visible}
        keepActiveIconVisible
      >
        <Bookmark
          className="size-[17px]"
          fill={bookmarked ? "currentColor" : "none"}
        />
      </TopBarButton>
    </>
  )
}

function ReaderWindowButtons({
  side,
  windows,
  native,
  fullscreen,
  chromeVisibilityClass,
  onClose,
  onMinimize,
  onZoom,
}: {
  side: "left" | "right"
  windows: boolean
  native: boolean
  fullscreen: boolean
  chromeVisibilityClass?: string
  onClose: () => void
  onMinimize: () => void
  onZoom: () => void
}) {
  const { t } = useTranslation()
  if (windows)
    return side === "left" ? null : (
      <div className={cn("h-full -mr-[9px]", chromeVisibilityClass)}>
        <WindowsWindowControls
          onClose={onClose}
          onMinimize={onMinimize}
          onToggleMaximize={onZoom}
        />
      </div>
    )
  if (side === "right") return null
  if (native)
    return fullscreen ? null : (
      <div aria-hidden className="h-3 w-[4.625rem] shrink-0" />
    )
  return (
    <MacWindowControls
      closeLabel={t("reader.close")}
      minimizeLabel={t("reader.minimize")}
      zoomLabel={t("reader.maximize")}
      onClose={onClose}
      onMinimize={onMinimize}
      onZoom={onZoom}
    />
  )
}

function TopBarButton({
  title,
  onClick,
  active,
  pressed,
  disabled = false,
  chromeVisible = true,
  keepActiveIconVisible = false,
  children,
}: {
  title: string
  onClick: () => void
  active?: boolean
  pressed?: boolean
  disabled?: boolean
  chromeVisible?: boolean
  keepActiveIconVisible?: boolean
  children: ReactNode
}) {
  return (
    <button
      type="button"
      title={title}
      onClick={onClick}
      aria-pressed={pressed}
      disabled={disabled}
      className="reader-chrome-icon-btn"
      data-active={active ? "true" : undefined}
      data-chrome-visible={chromeVisible ? "true" : "false"}
      data-keep-active-icon={keepActiveIconVisible ? "true" : undefined}
      data-shape="circle"
    >
      {children}
    </button>
  )
}

function MacWindowControls({
  closeLabel,
  minimizeLabel,
  zoomLabel,
  onClose,
  onMinimize,
  onZoom,
}: {
  closeLabel: string
  minimizeLabel: string
  zoomLabel: string
  onClose: () => void
  onMinimize: () => void
  onZoom: () => void
}) {
  return (
    <div className="reader-window-controls">
      <button
        type="button"
        className="reader-window-dot reader-window-dot-close"
        title={closeLabel}
        aria-label={closeLabel}
        onClick={onClose}
      >
        <span className="reader-window-control-icon" aria-hidden />
      </button>
      <button
        type="button"
        className="reader-window-dot reader-window-dot-minimize"
        title={minimizeLabel}
        aria-label={minimizeLabel}
        onClick={onMinimize}
      >
        <span className="reader-window-control-icon" aria-hidden />
      </button>
      <button
        type="button"
        className="reader-window-dot reader-window-dot-zoom"
        title={zoomLabel}
        aria-label={zoomLabel}
        onClick={onZoom}
      >
        <svg
          className="reader-window-control-icon"
          viewBox="0 0 12 12"
          aria-hidden
        >
          <title>{zoomLabel}</title>
          <path d="M3 1.75h3.75v1.1H4.88l2.35 2.35-.78.78L4.1 3.63V5.5H3V1.75Zm6 8.5H5.25v-1.1h1.87L4.77 6.8l.78-.78L7.9 8.37V6.5H9v3.75Z" />
        </svg>
      </button>
    </div>
  )
}
