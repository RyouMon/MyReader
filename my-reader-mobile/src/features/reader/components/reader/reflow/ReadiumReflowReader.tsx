import type { ReaderImageBook } from "@my-reader/tools/reader-image-export"
import { useReaderImageActions } from "../use-reader-image-actions"
import {
  resolveReaderStart,
  readerProgress,
  logReaderStart,
} from "../reader-publication-state"
import type {
  ContentResult,
  DecorationActivatedEvent,
  DecorationGroup,
  FontFamilyDeclaration,
  Locator,
  PublicationReadyEvent,
  ReaderCapabilities,
  ReadiumFile,
  ReadiumViewRef,
  SelectionAction,
  SelectionActionEvent,
  SelectionEvent,
  SelectionMenuConfig,
  TtsEngineConfig,
  TtsPlaybackState,
  TtsSynthesisCancelEvent,
  TtsSynthesisCompletion,
  TtsSynthesisRequestEvent,
} from "@my-reader/readium"
import {
  ReadiumView,
  publication as readiumPublication,
} from "@my-reader/readium"
import {
  positionIndexForLocator,
  resolveReaderToc,
} from "@my-reader/tools/reader-toc"
import {
  forwardRef,
  useCallback,
  useImperativeHandle,
  useMemo,
  useRef,
} from "react"
import { StyleSheet, View } from "react-native"

import type {
  ReaderState,
  ReaderTocItem,
} from "@/src/features/reader/components/reader/types"
import type {
  ColumnCount,
  FixedNavigationMode,
  FontFamilyKey,
  ReaderTheme,
  ReadingProgression,
  TextAlignment,
} from "@/src/store/app-store.types"
import {
  enhanceTocItemsWithContentLocators,
  linksToTocItems,
  locatorWithTocSelection,
  resolveNativeLocator,
} from "./reader-reflow-navigation"
import { buildPreferences } from "./reader-reflow-preferences"

const PROGRESS_PERCENT_MULTIPLIER = 100
const NO_READER_CAPABILITIES: ReaderCapabilities = {
  canSelectText: false,
  canDecorate: false,
  supportedDecorationStyles: [],
}

export type ReadiumReflowReaderRef = {
  sharePage: () => Promise<void>
  goTo: (locator: Locator, tocItem?: ReaderTocItem) => void
  clearSelection: () => void
  getBookmarkLocator: () => Promise<Locator | null>
  isBookmarkVisible: (locator: Locator) => Promise<boolean>
  reattachTtsViewport: (
    sessionId: string,
    viewportNavigationId: string,
  ) => Promise<boolean>
  returnToTtsPosition: (
    sessionId: string,
    viewportNavigationId: string,
  ) => Promise<boolean>
  startTts: (
    config: TtsEngineConfig,
    fromLocator: Locator | undefined,
    options: {
      sessionId: string
      startAtViewportStart?: boolean
      viewportDetached?: boolean
      viewportNavigationId?: string
    },
  ) => Promise<void>
  playTts: () => void
  pauseTts: () => void
  stopTts: () => void
  previousTts: () => void
  nextTts: () => void
  completeTtsSynthesis: (completion: TtsSynthesisCompletion) => void
}

export type ReadiumReflowReaderProps = {
  imageBook?: ReaderImageBook
  /** Native filesystem path to the EPUB archive（`toNativeFilesystemPath(fileUri)`）。 */
  epubPath: string
  /** 自 DB 恢复的 Readium Locator，作为 `ReadiumFile.initialLocation` 传给原生层。 */
  initialLocator?: Locator
  onStateChange: (state: ReaderState) => void
  onPositionsReady?: (positions: Locator[]) => void
  onPublicationLanguagesReady?: (languages: string[]) => void
  onPublicationReady?: (publicationId: string) => void
  onPublicationLayoutReady?: (layout: string | null) => void
  onReadingProgressionReady?: (progression: ReadingProgression) => void
  onCapabilitiesReady?: (capabilities: ReaderCapabilities) => void
  onDecorationActivated?: (event: DecorationActivatedEvent) => void
  onSelectionAction?: (event: SelectionActionEvent) => void
  onSelectionChange?: (event: SelectionEvent) => void
  onTtsStateChange?: (event: TtsPlaybackState) => void
  onTtsSynthesisRequest?: (event: TtsSynthesisRequestEvent) => void
  onTtsSynthesisCancel?: (event: TtsSynthesisCancelEvent) => void
  onTocReady: (items: ReaderTocItem[]) => void
  onUserLocationChange?: (
    locator: Locator,
    navigationId: string,
    navigationKind: "pageTurn" | "programmatic",
  ) => void
  onRequestClose: () => void
  onToggleChrome?: () => void
  theme?: ReaderTheme
  fontFamily?: FontFamilyKey
  fontFamilyDeclarations?: FontFamilyDeclaration[]
  fontSize?: number
  lineHeight?: number
  paddingX?: number
  textAlign?: TextAlignment
  columnCount?: ColumnCount
  navigationMode?: FixedNavigationMode
  language?: string
  decorations?: DecorationGroup[]
  selectionActions?: SelectionAction[]
  selectionMenu?: SelectionMenuConfig
  customSelectionMenu?: boolean
}

const ReadiumReflowReader = forwardRef<
  ReadiumReflowReaderRef,
  ReadiumReflowReaderProps
>(function ReadiumReflowReader(
  {
    epubPath,
    imageBook,
    initialLocator,
    onStateChange,
    onPositionsReady,
    onPublicationLanguagesReady,
    onPublicationReady,
    onPublicationLayoutReady,
    onReadingProgressionReady,
    onCapabilitiesReady,
    onDecorationActivated,
    onSelectionAction,
    onSelectionChange,
    onTtsStateChange,
    onTtsSynthesisRequest,
    onTtsSynthesisCancel,
    onTocReady,
    onUserLocationChange,
    onToggleChrome,
    theme = "paper",
    fontFamily = "default",
    fontFamilyDeclarations,
    fontSize = 18,
    lineHeight = 1.85,
    paddingX = 20,
    textAlign = "auto",
    columnCount = "auto",
    navigationMode = "horizontal",
    language,
    decorations,
    selectionActions,
    selectionMenu,
    customSelectionMenu,
  },
  ref,
) {
  const readiumRef = useRef<ReadiumViewRef>(null)
  const imageActions = useReaderImageActions(readiumRef, imageBook)
  const tocItemsRef = useRef<ReaderTocItem[]>([])
  const selectedTocItemRef = useRef<ReaderTocItem | null>(null)
  const positionsRef = useRef<Locator[]>([])
  const currentLocatorRef = useRef<Locator | null>(null)
  const chapterTitleRef = useRef("")
  const publicationReadySeqRef = useRef(0)

  useImperativeHandle(
    ref,
    () => ({
      sharePage: imageActions.sharePage,
      goTo: (locator: Locator, tocItem?: ReaderTocItem) => {
        selectedTocItemRef.current = tocItem ?? null
        readiumRef.current?.goTo(locator)
      },
      clearSelection: () => readiumRef.current?.clearSelection(),
      getBookmarkLocator: () =>
        readiumRef.current?.getBookmarkLocator() ?? Promise.resolve(null),
      isBookmarkVisible: (locator: Locator) =>
        readiumRef.current?.isBookmarkVisible(locator) ??
        Promise.resolve(false),
      reattachTtsViewport: (sessionId: string, viewportNavigationId: string) =>
        readiumRef.current?.reattachTtsViewport(
          sessionId,
          viewportNavigationId,
        ) ?? Promise.resolve(false),
      returnToTtsPosition: (sessionId: string, viewportNavigationId: string) =>
        readiumRef.current?.returnToTtsPosition(
          sessionId,
          viewportNavigationId,
        ) ?? Promise.resolve(false),
      startTts: (config, fromLocator, options) => {
        const reader = readiumRef.current
        if (!reader) {
          return Promise.reject(new Error("TTS_READER_VIEW_UNAVAILABLE"))
        }
        return reader.startTts(config, fromLocator, options)
      },
      playTts: () => readiumRef.current?.playTts(),
      pauseTts: () => readiumRef.current?.pauseTts(),
      stopTts: () => readiumRef.current?.stopTts(),
      previousTts: () => readiumRef.current?.previousTts(),
      nextTts: () => readiumRef.current?.nextTts(),
      completeTtsSynthesis: (completion) =>
        readiumRef.current?.completeTtsSynthesis(completion),
    }),
    [imageActions.sharePage],
  )

  const file = useMemo<ReadiumFile>(
    () => ({
      url: epubPath,
      initialLocation: initialLocator,
    }),
    [epubPath, initialLocator],
  )

  const preferences = useMemo(
    () =>
      buildPreferences(
        theme,
        fontFamily,
        fontSize,
        lineHeight,
        paddingX,
        textAlign,
        columnCount,
        language,
        navigationMode === "vertical",
      ),
    [
      theme,
      fontFamily,
      fontSize,
      lineHeight,
      paddingX,
      textAlign,
      columnCount,
      language,
      navigationMode,
    ],
  )

  const handlePublicationReady = useCallback(
    (event: PublicationReadyEvent) => {
      const publicationSeq = publicationReadySeqRef.current + 1
      publicationReadySeqRef.current = publicationSeq
      onPublicationReady?.(event.publicationId)
      onPublicationLayoutReady?.(event.metadata.layout ?? null)
      onReadingProgressionReady?.(
        event.metadata.readingProgression === "rtl" ? "rtl" : "ltr",
      )
      onCapabilitiesReady?.(event.capabilities ?? NO_READER_CAPABILITIES)

      positionsRef.current = event.positions
      onPositionsReady?.(event.positions)
      const tocItems = linksToTocItems(event.tableOfContents, event.positions)
      tocItemsRef.current = tocItems
      onTocReady(tocItems)
      onPublicationLanguagesReady?.(event.metadata.language ?? [])

      const totalPages = Math.max(1, event.positions.length)

      // Resolve initial position using position/progression from stored locator,
      // then find the matching native locator from positions list.
      const { locator: startLocator, source: startSource } = resolveReaderStart(
        event.positions,
        publicationSeq === 1 ? initialLocator : undefined,
        currentLocatorRef.current,
        resolveNativeLocator,
      )
      currentLocatorRef.current = startLocator ?? null
      logReaderStart({
        format: "EPUB",
        publicationSeq,
        source: startSource,
        positions: event.positions.length,
        stored: initialLocator,
        resolved: startLocator,
      })

      const currentPage = startLocator
        ? positionIndexForLocator(event.positions, startLocator)
        : 0
      const progress = readerProgress(startLocator)
      const chapterTitle =
        ((startLocator
          ? resolveReaderToc({
              toc: tocItems,
              positions: event.positions,
              locator: startLocator,
              fallbackTitle: chapterTitleRef.current || event.metadata.title,
            }).title
          : null) ??
          chapterTitleRef.current) ||
        event.metadata.title
      chapterTitleRef.current = chapterTitle

      onStateChange({
        ready: true,
        currentPage,
        totalPages,
        progress,
        chapterTitle,
        loading: false,
        error: null,
        locator: startLocator,
      })

      void readiumPublication
        .getContent(event.publicationId)
        .then((contentResult) => {
          if (publicationReadySeqRef.current !== publicationSeq) return

          const result = contentResult as ContentResult & {
            content?: ContentResult["utterances"]
          }
          const utterances = result.utterances ?? result.content ?? []
          const enhancedTocItems = enhanceTocItemsWithContentLocators(
            tocItemsRef.current,
            utterances,
          )
          if (enhancedTocItems === tocItemsRef.current) return

          tocItemsRef.current = enhancedTocItems
          onTocReady(enhancedTocItems)

          const currentLocator = currentLocatorRef.current
          if (!currentLocator) return

          const enhancedTitle =
            resolveReaderToc({
              toc: enhancedTocItems,
              positions: positionsRef.current,
              locator: currentLocator,
              fallbackTitle: chapterTitleRef.current,
            }).title ?? chapterTitleRef.current
          if (enhancedTitle === chapterTitleRef.current) return

          const positions = positionsRef.current
          const totalPages = Math.max(1, positions.length)
          const currentPage = positionIndexForLocator(positions, currentLocator)
          const progression =
            currentLocator.locations?.totalProgression ??
            currentLocator.locations?.progression ??
            0
          chapterTitleRef.current = enhancedTitle
          onStateChange({
            ready: true,
            currentPage,
            totalPages,
            progress: Math.round(progression * PROGRESS_PERCENT_MULTIPLIER),
            chapterTitle: enhancedTitle,
            loading: false,
            error: null,
            locator: currentLocator,
          })
        })
        .catch(() => {
          // Content locators refine TOC matching only; reading must continue if
          // the optional content pass is unavailable for a publication.
        })
    },
    [
      initialLocator,
      onPositionsReady,
      onPublicationLanguagesReady,
      onPublicationReady,
      onPublicationLayoutReady,
      onReadingProgressionReady,
      onCapabilitiesReady,
      onTocReady,
      onStateChange,
    ],
  )

  const emitLocationState = useCallback(
    (locator: Locator, selectedToc: ReaderTocItem | null) => {
      const positions = positionsRef.current
      const totalPages = Math.max(1, positions.length)
      const progression =
        locator.locations?.totalProgression ??
        locator.locations?.progression ??
        0
      const progress = Math.round(progression * PROGRESS_PERCENT_MULTIPLIER)

      const tocItems = tocItemsRef.current
      const stateLocator = locatorWithTocSelection(locator, selectedToc)
      currentLocatorRef.current = stateLocator

      const currentPage = positionIndexForLocator(positions, stateLocator)

      const chapterTitle =
        resolveReaderToc({
          toc: tocItems,
          positions,
          locator: stateLocator,
          selectedTocItem: selectedToc,
          fallbackTitle:
            stateLocator.title ?? locator.title ?? chapterTitleRef.current,
        }).title ?? chapterTitleRef.current
      chapterTitleRef.current = chapterTitle

      onStateChange({
        ready: true,
        currentPage,
        totalPages,
        progress,
        chapterTitle,
        loading: false,
        error: null,
        locator: stateLocator,
      })
    },
    [onStateChange],
  )

  const handleLocationChange = useCallback(
    (
      locator: Locator,
      source?: "tts" | "user",
      navigationId?: string,
      navigationKind?: "pageTurn" | "programmatic",
    ) => {
      const selectedToc = selectedTocItemRef.current
      selectedTocItemRef.current = null
      emitLocationState(locator, selectedToc)
      if (source === "user" && navigationId) {
        onUserLocationChange?.(
          locator,
          navigationId,
          navigationKind ?? "pageTurn",
        )
      }
    },
    [emitLocationState, onUserLocationChange],
  )

  return (
    <View style={styles.reader}>
      <ReadiumView
        ref={readiumRef}
        file={file}
        preferences={preferences}
        fontFamilyDeclarations={fontFamilyDeclarations}
        decorations={decorations}
        selectionActions={selectionActions}
        selectionMenu={selectionMenu}
        customSelectionMenu={customSelectionMenu}
        style={styles.reader}
        onPublicationReady={handlePublicationReady}
        onLocationChange={handleLocationChange}
        onDecorationActivated={onDecorationActivated}
        onSelectionAction={onSelectionAction}
        onSelectionChange={onSelectionChange}
        onTtsStateChange={onTtsStateChange}
        onTtsSynthesisRequest={onTtsSynthesisRequest}
        onTtsSynthesisCancel={onTtsSynthesisCancel}
        // onTap is emitted by the native navigator; the wrapping View's
        // touch handlers don't receive events on Android because the native
        // reader view consumes them.
        onTap={onToggleChrome}
        onImagePress={imageActions.onImagePress}
      />
    </View>
  )
})

export default ReadiumReflowReader

const styles = StyleSheet.create({
  reader: {
    flex: 1,
  },
})
