import { readerChromePalette } from "@my-reader/tools/reader-chrome-palette"
import { readerThemePresetFor } from "@my-reader/tools/reader-themes"
import {
  type CSSProperties,
  type ReactNode,
  type PointerEvent as ReactPointerEvent,
  type Ref,
  useEffect,
  useMemo,
  useState,
  useCallback,
} from "react"
import { ReaderPanelsBackdrop } from "@/components/reader/shared/ReaderPanelsBackdrop"
import { ReaderTopBar } from "@/components/reader/shared/ReaderTopBar"
import { ReadingChromeEdgeZones } from "@/components/reader/shared/ReadingChromeEdgeZones"
import { useReaderImageActions } from "@/hooks/reader/useReaderImageActions"
import { ReaderImageMenu, ReaderShareMenu } from "./ReaderImageMenu"
import type { ReaderImageSource } from "@/types/reader"
import { cn } from "@/lib/utils"

const READER_ROOT_LAYOUT =
  "reader-window-root relative flex h-full min-h-0 w-full max-w-full flex-col overflow-hidden"

export type ReaderChromeTopBarConfig = {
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
}

export type ReaderChromeShellProps = {
  getPageImages?: () => Promise<ReaderImageSource[]>
  bookAuthors?: string[]
  imagePosition?: number
  imageActions?: boolean
  readerRootRef: Ref<HTMLDivElement>
  chromeVisible: boolean
  showChrome: () => void
  /** 指针离开阅读器根或顶栏时延迟隐藏工具栏（与 `useReadingChrome` 的 `scheduleChromeHide` 一致）。 */
  scheduleChromeHide: () => void
  expandBottomForTts?: boolean
  topBar: ReaderChromeTopBarConfig
  tocPanel: ReactNode
  bookmarkPanel?: ReactNode
  annotationsPanel?: ReactNode
  searchPanel?: ReactNode
  settingsPanel: ReactNode
  /** 插在正文区域之前（如 EPUB 宿主 iframe 的全局样式）。 */
  beforeMain?: ReactNode
  main: ReactNode
  /** 底栏；无则省略。 */
  bottomChrome?: ReactNode
  /** 底部状态栏（页码、进度文字），轻量悬浮风格。 */
  bottomStatusBar?: ReactNode
  /** 底部位置显示区域内的历史导航按钮。 */
  historyNavigation?: ReactNode
  /** 叠在正文区上的左右翻页按钮。 */
  edgeTurnOverlays?: ReactNode
  /** 追加在根布局 class 上。 */
  rootClassName?: string
  /** 任一侧栏展开时显示顶栏下方的点击蒙层并调用关闭。 */
  panelsOpen?: boolean
  onClosePanels?: () => void
  /** 当前阅读主题，用于设置 data-reader-theme 以驱动工具栏颜色。 */
  theme?: string
  readerMode?: "fixed-layout"
  /** 固定版式阅读画布背景；写入外壳变量，确保侧栏打开时也能即时更新。 */
  readerBackgroundColor?: string
}

type ReaderChromeStyle = CSSProperties &
  Record<`--${string}`, string> & {
    "--viewer-bg"?: string
  }

export function readerChromeThemeStyle(
  theme?: string,
  readerMode?: "fixed-layout",
): ReaderChromeStyle | undefined {
  if (!theme || readerMode === "fixed-layout") return undefined

  const preset = readerThemePresetFor(theme)
  const palette = readerChromePalette(
    preset.foregroundColor,
    preset.backgroundColor,
  )

  return {
    color: palette.text,
    "--bg": palette.sheetSurface,
    "--bg-secondary": palette.segmentIdle,
    "--ink-1": palette.text,
    "--ink-2": palette.textMuted,
    "--ink-inverse": palette.bg,
    "--background": palette.sheetSurface,
    "--foreground": palette.text,
    "--card": palette.segmentIdle,
    "--card-foreground": palette.text,
    "--popover": palette.sheetSurface,
    "--popover-foreground": palette.text,
    "--primary": palette.accent,
    "--primary-foreground": palette.bg,
    "--secondary": palette.segmentIdle,
    "--secondary-foreground": palette.text,
    "--muted": palette.segmentIdle,
    "--muted-foreground": palette.textMuted,
    "--accent": palette.segmentActive,
    "--accent-foreground": palette.text,
    "--border": palette.border,
    "--border-strong": palette.textFaint,
    "--input": palette.border,
    "--ring": palette.accent,
    // MUI variables must be scoped here instead of inheriting the app palette.
    "--mui-palette-primary-main": palette.accent,
    "--mui-palette-primary-contrastText": palette.bg,
    "--mui-palette-background-default": palette.sheetSurface,
    "--mui-palette-background-paper": palette.sheetSurface,
    "--mui-palette-text-primary": palette.text,
    "--mui-palette-text-secondary": palette.textMuted,
    "--mui-palette-text-disabled": palette.textFaint,
    "--mui-palette-divider": palette.border,
    "--mui-palette-action-active": palette.textMuted,
    "--mui-palette-action-hover": palette.segmentIdle,
    "--mui-palette-action-selected": palette.segmentActive,
    "--mui-palette-action-focus": palette.segmentActive,
    "--mui-palette-action-disabled": palette.textFaint,
    "--mui-palette-action-disabledBackground": palette.segmentIdle,
    "--reader-chrome-bg": palette.bg,
    "--reader-chrome-fg": palette.text,
    "--reader-chrome-muted": palette.textMuted,
    "--reader-chrome-border": palette.border,
    "--reader-chrome-hover": palette.segmentIdle,
    "--reader-chrome-active": palette.accent,
    "--reader-chrome-action-surface": palette.actionSurface,
    "--reader-chrome-action-text": palette.actionText,
    "--reader-chrome-segment-idle": palette.segmentIdle,
    "--reader-chrome-segment-active": palette.segmentActive,
    "--reader-chrome-toc-row-idle": "transparent",
    "--reader-chrome-toc-row-hover": palette.segmentIdle,
    "--reader-chrome-toc-row-active": palette.tocRowActive,
    "--reader-chrome-slider-track": palette.sliderTrack,
    "--reader-panel-bg": palette.sheetSurface,
  }
}

function useSyncDocumentChromeThemeVariables(
  root: HTMLDivElement | null,
  chromeThemeStyle: CSSProperties | undefined,
) {
  useEffect(() => {
    if (!root || !chromeThemeStyle) return
    const html = root.ownerDocument.documentElement
    const appliedKeys: string[] = []
    const previousValues = new Map<string, string>()
    for (const [key, value] of Object.entries(chromeThemeStyle)) {
      if (!key.startsWith("--") || typeof value !== "string") continue
      previousValues.set(key, html.style.getPropertyValue(key))
      html.style.setProperty(key, value)
      appliedKeys.push(key)
    }
    return () => {
      for (const key of appliedKeys) {
        const prev = previousValues.get(key)
        if (prev) html.style.setProperty(key, prev)
        else html.style.removeProperty(key)
      }
    }
  }, [chromeThemeStyle, root])
}

function useEscapeClosesPanels(
  panelsOpen: boolean,
  onClosePanels: (() => void) | undefined,
) {
  useEffect(() => {
    if (!panelsOpen || !onClosePanels) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClosePanels()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [panelsOpen, onClosePanels])
}

function resolveOpenReaderPanelSides(
  topBar: ReaderChromeShellProps["topBar"],
  panelsOpen: boolean,
) {
  const leftPanelOpen = Boolean(
    topBar.tocOpen ||
      topBar.bookmarksOpen ||
      topBar.annotationsOpen ||
      topBar.searchOpen,
  )
  const rightPanelOpen = Boolean(
    panelsOpen && (!leftPanelOpen || topBar.settingsOpen),
  )
  return { leftPanelOpen, rightPanelOpen }
}

/**
 * EPUB / 漫画 / PDF 共用的阅读器外壳：顶栏、目录与设置侧栏、正文槽、底栏、边缘唤出条带。
 * 三种模式仅侧栏 / `main` / `bottomChrome` / `edgeTurnOverlays` 不同，工具栏显隐逻辑一致。
 */
export function ReaderChromeShell({
  readerRootRef,
  getPageImages,
  bookAuthors,
  imagePosition = 1,
  imageActions = false,
  chromeVisible,
  showChrome,
  scheduleChromeHide,
  expandBottomForTts = false,
  topBar,
  tocPanel,
  bookmarkPanel,
  annotationsPanel,
  searchPanel,
  settingsPanel,
  beforeMain,
  main,
  bottomChrome,
  bottomStatusBar,
  edgeTurnOverlays,
  historyNavigation,
  rootClassName,
  panelsOpen = false,
  onClosePanels,
  theme,
  readerMode,
  readerBackgroundColor,
}: ReaderChromeShellProps) {
  const [root, setRoot] = useState<HTMLDivElement | null>(null)
  const image = useReaderImageActions(
    imageActions ? root : null,
    { title: topBar.bookTitle, authors: bookAuthors },
    imagePosition,
  )
  const attachRoot = useCallback(
    (node: HTMLDivElement | null) => {
      setRoot(node)
      if (typeof readerRootRef === "function") readerRootRef(node)
      else if (readerRootRef)
        (readerRootRef as { current: HTMLDivElement | null }).current = node
    },
    [readerRootRef],
  )
  const sharePage = () => {
    void image.run("prepareShare", async () => {
      if (!getPageImages) throw new Error("READER_NOT_READY")
      return getPageImages()
    })
  }
  const chromeThemeStyle = useMemo(() => {
    const themeStyle = readerChromeThemeStyle(theme, readerMode)
    if (!readerBackgroundColor) return themeStyle
    return {
      ...themeStyle,
      "--reader-bg": readerBackgroundColor,
      "--viewer-bg": readerBackgroundColor,
    }
  }, [readerBackgroundColor, readerMode, theme])

  const onReaderRootPointerLeave = (e: ReactPointerEvent<HTMLDivElement>) => {
    const next = e.relatedTarget
    if (next instanceof Node && e.currentTarget.contains(next)) return
    scheduleChromeHide()
  }

  const setImageTarget = image.setTarget
  useEffect(() => {
    if (panelsOpen) {
      setImageTarget(null)
    }
  }, [panelsOpen, topBar.chapterTitle, setImageTarget])

  useSyncDocumentChromeThemeVariables(root, chromeThemeStyle)
  useEscapeClosesPanels(panelsOpen, onClosePanels)

  const { leftPanelOpen, rightPanelOpen } = resolveOpenReaderPanelSides(
    topBar,
    panelsOpen,
  )

  return (
    <div
      ref={attachRoot}
      className={cn(READER_ROOT_LAYOUT, rootClassName)}
      data-reader-theme={theme || undefined}
      data-reader-mode={readerMode}
      style={chromeThemeStyle}
      onFocusCapture={showChrome}
      onPointerLeave={onReaderRootPointerLeave}
    >
      <section
        className="reader-window-paper relative flex min-h-0 min-w-0 flex-1 flex-col overflow-clip"
        data-reader-theme={theme || undefined}
        data-reader-mode={readerMode}
        data-reader-chrome-visible={chromeVisible}
        style={chromeThemeStyle}
      >
        <ReaderTopBar
          bookTitle={topBar.bookTitle}
          chapterTitle={topBar.chapterTitle}
          visible={chromeVisible}
          bookmarked={topBar.bookmarked}
          bookmarkDisabled={topBar.bookmarkDisabled}
          tocOpen={topBar.tocOpen}
          bookmarksOpen={topBar.bookmarksOpen}
          annotationsOpen={topBar.annotationsOpen}
          searchOpen={topBar.searchOpen}
          settingsOpen={topBar.settingsOpen}
          rightActionsStart={
            <>
              {topBar.rightActionsStart}
              {imageActions && image.supported ? (
                <ReaderShareMenu
                  onShare={sharePage}
                  busy={image.busy}
                  visible={chromeVisible}
                />
              ) : null}
            </>
          }
          showReaderActions={topBar.showReaderActions}
          previewNativeMacFullscreen={topBar.previewNativeMacFullscreen}
          onToggleToc={topBar.onToggleToc}
          onToggleBookmarks={topBar.onToggleBookmarks}
          onToggleAnnotations={topBar.onToggleAnnotations}
          onToggleSearch={topBar.onToggleSearch}
          onToggleBookmark={topBar.onToggleBookmark}
          onToggleSettings={topBar.onToggleSettings}
          scheduleChromeHide={scheduleChromeHide}
        />
        {panelsOpen && onClosePanels ? (
          <ReaderPanelsBackdrop onClose={onClosePanels} />
        ) : null}
        <div
          className={cn(
            "reader-window-content relative z-0 flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden transition-[padding] duration-200",
            leftPanelOpen && "lg:ps-[22rem]",
            rightPanelOpen && "lg:pe-[22rem]",
          )}
        >
          {readerMode === "fixed-layout" && readerBackgroundColor ? (
            <div
              key={readerBackgroundColor}
              aria-hidden="true"
              className="reader-fixed-layout-background pointer-events-none absolute inset-0 z-0"
              style={{ backgroundColor: readerBackgroundColor }}
            />
          ) : null}
          {beforeMain}
          {main}
          {edgeTurnOverlays}
        </div>
        {bottomStatusBar ? (
          <div
            className="reader-window-footer z-[51] w-full"
            onPointerLeave={chromeVisible ? scheduleChromeHide : undefined}
          >
            {bottomStatusBar}
            {historyNavigation}
          </div>
        ) : null}
        {bottomChrome}
        {imageActions && image.supported ? (
          <ReaderImageMenu
            target={image.target}
            onClose={() => image.setTarget(null)}
            onAction={(action, source) => {
              void image.run(action, async () => [source])
            }}
          />
        ) : null}
        {tocPanel}
        {bookmarkPanel}
        {annotationsPanel}
        {searchPanel}
        {settingsPanel}
        <ReadingChromeEdgeZones
          passThrough={chromeVisible}
          onReveal={showChrome}
          expandBottomForTts={expandBottomForTts}
        />
      </section>
    </div>
  )
}
