import type { CatalogToken } from "@my-reader/tools/catalog-navigation"
import { errorMessage } from "@/lib/error-presentation"
import { apiErrorKind } from "@/lib/api-error"
import type { CalibreBook } from "@my-reader/tools/types/book"
import { useNavigate } from "@tanstack/react-router"
import { isTauri } from "@tauri-apps/api/core"
import { AlertCircle, Loader2 } from "lucide-react"
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty"
import { FormScrollArea } from "@/components/common/FormScrollArea"
import { FormTextField } from "@/components/common/FormTextField"
import { SaveButton } from "@/components/common/SaveButton"
import {
  useBookReadingFormats,
  useSetBookReadingFormat,
} from "@/hooks/queries/useBookReadingFormatsQuery"
import {
  useFavoriteBookMutations,
  useFavoriteBookSet,
} from "@/hooks/queries/useFavoriteBooksQuery"
import { useLibrariesQuery } from "@/hooks/queries/useLibrariesQuery"
import { useBookReadingProgress } from "@/hooks/queries/useReadingProgressQuery"
import { useOverlayScrollbar } from "@/hooks/use-overlay-scrollbar"
import { openReaderInNewWindow } from "@/lib/readerWindow"
import { getBookProgressSnapshot } from "@/lib/readingProgress"
import type { BookDetail } from "@/lib/tauri-api"
import { api } from "@/lib/tauri-api"
import { cn } from "@/lib/utils"
import { useLibraryUiStore } from "@/stores/libraryUiStore"
import { BookDetailFrame, DETAIL_CARD_CLASS } from "./BookDetailFrame"
import { BookDetailHero } from "./BookDetailHero"
import { BookDetailFormats } from "./BookDetailFormats"
import { BookDetailSections } from "./BookDetailSections"
import { useBookDetailCover } from "@/hooks/useBookDetailCover"

interface BookDetailPaneProps {
  onBrowse?: (token: CatalogToken) => void
  bookId: string
  className?: string
  onBackToList?: () => void
  forceNarrowHero?: boolean
  forceWideHero?: boolean
  wideBackdropHost?: HTMLDivElement | null
  onLibraryChanged?: () => void
  onDeleteBook?: (book: Pick<BookDetail, "id" | "title">) => void
}

const MOBILE_HERO_BREAKPOINT = 559

type BookDetailFailure = "libraryUnavailable" | "loadFailed" | "notFound"

function classifyBookDetailFailure(error: unknown): BookDetailFailure {
  const kind = apiErrorKind(error)
  if (kind === "NoActiveLibrary" || kind === "LibraryNotFound")
    return "libraryUnavailable"
  return kind === "NotFound" ? "notFound" : "loadFailed"
}

export default function BookDetailPane({
  bookId,
  className,
  onBrowse,
  onBackToList,
  forceNarrowHero = false,
  forceWideHero = false,
  wideBackdropHost,
  onLibraryChanged,
  onDeleteBook,
}: BookDetailPaneProps) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const activeLibraryId = useLibraryUiStore((s) => s.activeLibraryId)
  const { data: libraries = [], isLoading: librariesLoading } =
    useLibrariesQuery()
  const { data: selectedFormatById = {} } =
    useBookReadingFormats(activeLibraryId)
  const { data: progressByBookId = {} } =
    useBookReadingProgress(activeLibraryId)
  const setBookReadingFormat = useSetBookReadingFormat(activeLibraryId)
  const activeLibrary = libraries.find((l) => l.id === activeLibraryId) ?? null
  const { favoriteSet } = useFavoriteBookSet(activeLibraryId)
  const {
    addFavoriteBook,
    removeFavoriteBook,
    isPending: favoritePending,
  } = useFavoriteBookMutations(activeLibraryId)

  const [book, setBook] = useState<BookDetail | null>(null)
  const [seriesBooks, setSeriesBooks] = useState<CalibreBook[]>([])
  const [loading, setLoading] = useState(true)
  const [failure, setFailure] = useState<BookDetailFailure | null>(null)
  const [reloadIndex, setReloadIndex] = useState(0)
  const [synopsisExpanded, setSynopsisExpanded] = useState(false)
  const [selectedFormat, setSelectedFormat] = useState<string | null>(null)
  const [isNarrowHero, setIsNarrowHero] = useState(false)
  const [showNarrowCoverBackdrop, setShowNarrowCoverBackdrop] = useState(false)
  const [metadataDialogOpen, setMetadataDialogOpen] = useState(false)
  const [draftTitle, setDraftTitle] = useState("")
  const [draftAuthors, setDraftAuthors] = useState("")
  const [draftComment, setDraftComment] = useState("")
  const [draftTags, setDraftTags] = useState("")
  const [draftSeries, setDraftSeries] = useState("")
  const [draftSeriesIndex, setDraftSeriesIndex] = useState("")
  const [draftPublisher, setDraftPublisher] = useState("")
  const [savingMetadata, setSavingMetadata] = useState(false)
  const [detailHeroElement, setDetailHeroElement] =
    useState<HTMLDivElement | null>(null)

  const bodyHostRef = useRef<HTMLDivElement>(null)
  const bodyRef = useRef<HTMLDivElement>(null)
  const mobileCoverArtRef = useRef<HTMLDivElement>(null)

  useOverlayScrollbar(
    bodyHostRef,
    bodyRef,
    !loading && !failure && Boolean(book),
  )

  const updateNarrowCoverBackdrop = useCallback(() => {
    const body = bodyRef.current
    if (!body) return

    const coverHeight = mobileCoverArtRef.current?.offsetHeight ?? 0
    if (coverHeight <= 0) {
      setShowNarrowCoverBackdrop(false)
      return
    }

    const threshold = Math.max(0, coverHeight)
    const nextVisible = body.scrollTop >= threshold
    setShowNarrowCoverBackdrop((current) =>
      current === nextVisible ? current : nextVisible,
    )
  }, [])

  const handleDetailScroll = useCallback(() => {
    if (!isNarrowHero) return
    updateNarrowCoverBackdrop()
  }, [isNarrowHero, updateNarrowCoverBackdrop])

  useEffect(() => {
    let cancelled = false

    async function load() {
      setLoading(true)
      setFailure(null)
      setBook(null)
      if (librariesLoading) return
      if (!activeLibraryId || !activeLibrary) {
        setFailure("libraryUnavailable")
        setLoading(false)
        return
      }
      console.info(
        `Start to load book detail page. book id: "${bookId}", library id: "${activeLibraryId ?? ""}"`,
      )
      try {
        const detail = await api.getBookDetail(activeLibraryId, Number(bookId))
        if (cancelled) return
        setBook(detail)
        setFailure(null)
        setSeriesBooks([])
        setSelectedFormat(null)
        console.info(
          `Success to load book detail. book id: ${detail.id}, title: "${detail.title}", series: "${detail.series ?? ""}"`,
        )

        if (detail.series) {
          console.info(
            `Start to load series books. series name: "${detail.series}", exclude book id: ${detail.id}`,
          )
          const related = await api.getSeriesBooks(
            activeLibraryId,
            detail.series,
            detail.id,
          )
          if (cancelled) return
          setSeriesBooks(related)
          console.info(`Success to load series books. count: ${related.length}`)
        }
      } catch (e) {
        if (cancelled) return
        console.error(
          `Failed to load book detail page. book id: "${bookId}", library id: "${activeLibraryId ?? ""}", error:`,
          e,
        )
        setFailure(classifyBookDetailFailure(e))
      } finally {
        if (!cancelled) {
          setLoading(false)
        }
      }
    }
    load()

    return () => {
      cancelled = true
    }
  }, [activeLibrary, activeLibraryId, bookId, librariesLoading, reloadIndex])

  useEffect(() => {
    if (!bookId) return
    bodyRef.current?.scrollTo({ top: 0 })
    setSynopsisExpanded(false)
    setShowNarrowCoverBackdrop(false)
  }, [bookId])

  useLayoutEffect(() => {
    const hero = detailHeroElement
    if (!hero) return

    const updateNarrowHero = (width: number) => {
      setIsNarrowHero(
        !forceWideHero && (forceNarrowHero || width <= MOBILE_HERO_BREAKPOINT),
      )
    }

    updateNarrowHero(hero.getBoundingClientRect().width)

    if (typeof ResizeObserver === "undefined") {
      const handleResize = () =>
        updateNarrowHero(hero.getBoundingClientRect().width)
      window.addEventListener("resize", handleResize)
      return () => window.removeEventListener("resize", handleResize)
    }

    const observer = new ResizeObserver(([entry]) => {
      if (!entry) return
      updateNarrowHero(entry.contentRect.width)
    })
    observer.observe(hero)
    return () => observer.disconnect()
  }, [detailHeroElement, forceNarrowHero, forceWideHero])

  useEffect(() => {
    if (!isNarrowHero) {
      setShowNarrowCoverBackdrop(false)
      return
    }

    const frame = window.requestAnimationFrame(updateNarrowCoverBackdrop)
    return () => window.cancelAnimationFrame(frame)
  }, [isNarrowHero, updateNarrowCoverBackdrop])

  const { coverSrc, handleCoverError } = useBookDetailCover(
    book,
    activeLibraryId,
  )

  const isFavorite = favoriteSet.has(Number(bookId))
  const handleToggleFavorite = useCallback(() => {
    if (!activeLibraryId) return
    const id = Number(bookId)
    if (!Number.isFinite(id) || id <= 0) return
    if (isFavorite) {
      void removeFavoriteBook(id)
    } else {
      void addFavoriteBook(id)
    }
  }, [activeLibraryId, addFavoriteBook, bookId, isFavorite, removeFavoriteBook])

  const handleReturnToLibrary = useCallback(() => {
    if (onBackToList) {
      onBackToList()
      return
    }
    void navigate({ to: "/", replace: true })
  }, [navigate, onBackToList])

  const handleOpenMetadataEditor = useCallback(() => {
    if (!book) return
    setDraftTitle(book.title)
    setDraftAuthors(book.authors.join(", "))
    setDraftComment(book.comment ?? "")
    setDraftTags((book.tags ?? []).join(", "))
    setDraftSeries(book.series ?? "")
    setDraftSeriesIndex(
      typeof book.seriesIndex === "number" && Number.isFinite(book.seriesIndex)
        ? String(book.seriesIndex)
        : "",
    )
    setDraftPublisher(book.publisher ?? "")
    setMetadataDialogOpen(true)
  }, [book])

  const handleSaveMetadata = useCallback(async () => {
    if (!book || savingMetadata) return
    const title = draftTitle.trim()
    const authors = draftAuthors
      .split(/[,，]/)
      .map((author) => author.trim())
      .filter(Boolean)
    if (!title || authors.length === 0) return

    const trimmedSeries = draftSeries.trim()
    const trimmedSeriesIndex = draftSeriesIndex.trim()
    const parsedSeriesIndex =
      trimmedSeries && trimmedSeriesIndex.length > 0
        ? Number(trimmedSeriesIndex)
        : null
    if (
      parsedSeriesIndex !== null &&
      (!Number.isFinite(parsedSeriesIndex) || parsedSeriesIndex < 0)
    ) {
      return
    }
    const tags = draftTags
      .split(/[,，]/)
      .map((tag) => tag.trim())
      .filter(Boolean)
    const comment = draftComment.trim()
    const publisher = draftPublisher.trim()

    setSavingMetadata(true)
    try {
      const updated = await api.updateBookMetadata(
        activeLibraryId,
        book.id,
        title,
        authors,
        {
          comment: comment.length > 0 ? comment : null,
          tags,
          series: trimmedSeries.length > 0 ? trimmedSeries : null,
          seriesIndex:
            trimmedSeries.length > 0 && parsedSeriesIndex !== null
              ? parsedSeriesIndex
              : null,
          publisher: publisher.length > 0 ? publisher : null,
        },
      )
      setBook((current) => (current ? { ...current, ...updated } : current))
      setMetadataDialogOpen(false)
      onLibraryChanged?.()
    } catch (error) {
      toast.error(t("bookDetail.updateMetadataFailed"), {
        description: errorMessage(error),
      })
    } finally {
      setSavingMetadata(false)
    }
  }, [
    activeLibraryId,
    book,
    draftAuthors,
    draftComment,
    draftPublisher,
    draftSeries,
    draftSeriesIndex,
    draftTags,
    draftTitle,
    onLibraryChanged,
    savingMetadata,
    t,
  ])

  const navigateToRead = useCallback(
    async (id: number, fmt?: string) => {
      if (isTauri()) {
        console.info(
          `Start to open reader window from book detail. book id: ${id}, format: "${fmt?.toUpperCase() ?? ""}", title: "${book?.title ?? ""}"`,
        )
        try {
          await openReaderInNewWindow(
            String(id),
            fmt?.toUpperCase(),
            book?.title,
          )
          console.info(
            `Success to open reader window from book detail. book id: ${id}`,
          )
        } catch (e) {
          console.error(
            `Failed to open reader window from book detail. book id: ${id}, error:`,
            e,
          )
        }
        return
      }
      console.info(
        `Start to navigate to in-app reader. book id: ${id}, format: "${fmt?.toUpperCase() ?? ""}"`,
      )
      navigate({
        to: "/read/$bookId",
        params: { bookId: String(id) },
        search: fmt ? { format: fmt.toUpperCase() } : {},
      })
      console.info(`Success to navigate to in-app reader. book id: ${id}`)
    },
    [navigate, book?.title],
  )

  if (loading || failure || !book) {
    return (
      <BookDetailStatus
        loading={loading}
        failure={failure}
        className={className}
        onRetry={() => setReloadIndex((value) => value + 1)}
        onReturnToLibrary={handleReturnToLibrary}
      />
    )
  }

  const activeSelectedFormat =
    selectedFormat ??
    selectedFormatById[String(book.id)] ??
    book.preferredFormat
  const currentProgress = getBookProgressSnapshot(
    progressByBookId,
    book.id,
    activeSelectedFormat,
  )
  const isRemoteLibrary =
    activeLibrary?.sourceType != null && activeLibrary.sourceType !== "local"
  const isManagedLibrary = activeLibrary?.libraryType === "myreader"

  return (
    <BookDetailFrame
      className={className}
      title={book.title}
      isNarrowHero={isNarrowHero}
      forceWideHero={forceWideHero}
      wideBackdropHost={wideBackdropHost}
      showNarrowCoverBackdrop={showNarrowCoverBackdrop}
      coverSrc={coverSrc}
      handleCoverError={handleCoverError}
      bodyHostRef={bodyHostRef}
      bodyRef={bodyRef}
      handleDetailScroll={handleDetailScroll}
      setDetailHeroElement={setDetailHeroElement}
      hero={
        <BookDetailHero
          onBrowse={onBrowse}
          book={book}
          coverSrc={coverSrc}
          handleCoverError={handleCoverError}
          mobileCoverArtRef={mobileCoverArtRef}
          synopsisExpanded={synopsisExpanded}
          setSynopsisExpanded={setSynopsisExpanded}
          reading={{
            selectedFormat: activeSelectedFormat,
            progress: currentProgress,
            onRead: navigateToRead,
          }}
          actions={{
            libraryId: activeLibraryId,
            isRemoteLibrary,
            isManagedLibrary,
            isFavorite,
            favoritePending,
            onToggleFavorite: handleToggleFavorite,
            onEditMetadata: handleOpenMetadataEditor,
            onDeleteBook,
          }}
        />
      }
      content={
        <>
          <BookDetailFormats
            book={book}
            activeSelectedFormat={activeSelectedFormat}
            progressByBookId={progressByBookId}
            isRemoteLibrary={isRemoteLibrary}
            activeLibraryId={activeLibraryId}
            onSelectFormat={(format) => {
              setSelectedFormat(format)
              void setBookReadingFormat(book.id, format)
            }}
            navigateToRead={navigateToRead}
          />

          <BookDetailSections
            book={book}
            seriesBooks={seriesBooks}
            libraryId={activeLibraryId}
            libraryName={activeLibrary?.name ?? null}
            onOpenBook={(id) =>
              void navigate({
                to: "/book/$bookId",
                replace: true,
                search: true,
                params: { bookId: String(id) },
              })
            }
          />
        </>
      }
      dialog={
        <BookMetadataDialog
          open={metadataDialogOpen}
          onOpenChange={setMetadataDialogOpen}
          draftTitle={draftTitle}
          setDraftTitle={setDraftTitle}
          draftAuthors={draftAuthors}
          setDraftAuthors={setDraftAuthors}
          draftComment={draftComment}
          setDraftComment={setDraftComment}
          draftTags={draftTags}
          setDraftTags={setDraftTags}
          draftSeries={draftSeries}
          setDraftSeries={setDraftSeries}
          draftSeriesIndex={draftSeriesIndex}
          setDraftSeriesIndex={setDraftSeriesIndex}
          draftPublisher={draftPublisher}
          setDraftPublisher={setDraftPublisher}
          savingMetadata={savingMetadata}
          onSave={handleSaveMetadata}
        />
      }
    />
  )
}

function BookMetadataDialog({
  open,
  onOpenChange,
  draftTitle,
  setDraftTitle,
  draftAuthors,
  setDraftAuthors,
  draftComment,
  setDraftComment,
  draftTags,
  setDraftTags,
  draftSeries,
  setDraftSeries,
  draftSeriesIndex,
  setDraftSeriesIndex,
  draftPublisher,
  setDraftPublisher,
  savingMetadata,
  onSave,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  draftTitle: string
  setDraftTitle: (value: string) => void
  draftAuthors: string
  setDraftAuthors: (value: string) => void
  draftComment: string
  setDraftComment: (value: string) => void
  draftTags: string
  setDraftTags: (value: string) => void
  draftSeries: string
  setDraftSeries: (value: string) => void
  draftSeriesIndex: string
  setDraftSeriesIndex: (value: string) => void
  draftPublisher: string
  setDraftPublisher: (value: string) => void
  savingMetadata: boolean
  onSave: () => Promise<void>
}) {
  const { t } = useTranslation()
  const seriesIndexInvalid =
    draftSeries.trim().length > 0 &&
    draftSeriesIndex.trim().length > 0 &&
    (!Number.isFinite(Number(draftSeriesIndex.trim())) ||
      Number(draftSeriesIndex.trim()) < 0)

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[85vh] flex-col overflow-hidden">
        <DialogHeader className="shrink-0">
          <DialogTitle>{t("bookDetail.editMetadataTitle")}</DialogTitle>
          <DialogDescription>{t("bookMore.editMetadata")}</DialogDescription>
        </DialogHeader>
        <FormScrollArea className="-mx-1 min-h-0 flex-1 px-1">
          <div className="grid gap-4 py-1">
            <FormTextField
              id="book-title"
              value={draftTitle}
              disabled={savingMetadata}
              onChange={(event) => setDraftTitle(event.target.value)}
              label={t("bookDetail.titleLabel")}
            />
            <FormTextField
              id="book-authors"
              value={draftAuthors}
              placeholder={t("bookDetail.authorsPlaceholder")}
              disabled={savingMetadata}
              onChange={(event) => setDraftAuthors(event.target.value)}
              label={t("bookDetail.authorsLabel")}
            />
            <FormTextField
              id="book-synopsis"
              multiline
              minRows={3}
              maxRows={6}
              value={draftComment}
              disabled={savingMetadata}
              onChange={(event) => setDraftComment(event.target.value)}
              label={t("bookDetail.synopsisLabel")}
            />
            <FormTextField
              id="book-tags"
              value={draftTags}
              placeholder={t("bookDetail.tagsPlaceholder")}
              disabled={savingMetadata}
              onChange={(event) => setDraftTags(event.target.value)}
              label={t("bookDetail.tagsLabel")}
            />
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-[1fr_7.5rem]">
              <FormTextField
                id="book-series"
                value={draftSeries}
                disabled={savingMetadata}
                onChange={(event) => setDraftSeries(event.target.value)}
                label={t("bookDetail.seriesLabel")}
              />
              <FormTextField
                id="book-series-index"
                inputMode="decimal"
                value={draftSeriesIndex}
                disabled={savingMetadata || !draftSeries.trim()}
                onChange={(event) => setDraftSeriesIndex(event.target.value)}
                label={t("bookDetail.seriesIndexLabel")}
              />
            </div>
            <FormTextField
              id="book-publisher"
              value={draftPublisher}
              disabled={savingMetadata}
              onChange={(event) => setDraftPublisher(event.target.value)}
              label={t("bookDetail.publisherLabel")}
            />
          </div>
        </FormScrollArea>
        <DialogFooter className="shrink-0">
          <Button
            type="button"
            variant="outline"
            disabled={savingMetadata}
            onClick={() => onOpenChange(false)}
          >
            {t("common.cancel")}
          </Button>
          <SaveButton
            type="button"
            saving={savingMetadata}
            disabled={
              seriesIndexInvalid ||
              !draftTitle.trim() ||
              !draftAuthors
                .split(/[,，]/)
                .some((author) => author.trim().length > 0)
            }
            onClick={() => void onSave()}
          />
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function BookDetailStatus({
  loading,
  failure,
  className,
  onRetry,
  onReturnToLibrary,
}: {
  loading: boolean
  failure: BookDetailFailure | null
  className?: string
  onRetry: () => void
  onReturnToLibrary: () => void
}) {
  const { t } = useTranslation()
  if (loading) {
    return (
      <section
        className={cn(DETAIL_CARD_CLASS, className)}
        data-testid="book-detail-pane"
      >
        <Empty className="min-h-0 flex-1">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Loader2 className="animate-spin" />
            </EmptyMedia>
            <EmptyTitle>{t("bookDetail.loading")}</EmptyTitle>
          </EmptyHeader>
        </Empty>
      </section>
    )
  }

  const resolvedFailure = failure ?? "notFound"
  return (
    <section
      className={cn(DETAIL_CARD_CLASS, className)}
      data-testid="book-detail-pane"
    >
      <Empty className="min-h-0 flex-1">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <AlertCircle className="text-destructive" />
          </EmptyMedia>
          <EmptyTitle>{t(`bookDetail.${resolvedFailure}.title`)}</EmptyTitle>
          <EmptyDescription>
            {t(`bookDetail.${resolvedFailure}.detail`)}
          </EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <Button
            size="sm"
            onClick={
              resolvedFailure === "loadFailed" ? onRetry : onReturnToLibrary
            }
          >
            {t(
              resolvedFailure === "loadFailed"
                ? "bookDetail.retry"
                : "bookDetail.backToLibrary",
            )}
          </Button>
        </EmptyContent>
      </Empty>
    </section>
  )
}
