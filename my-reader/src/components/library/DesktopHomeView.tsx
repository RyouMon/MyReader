import type { CalibreBook } from "@my-reader/tools/types/book"
import {
  isRemoteLibrarySourceType,
  type Library as LibraryRecord,
} from "@my-reader/tools/types/library"
import { useQuery } from "@tanstack/react-query"
import { BookOpen } from "lucide-react"
import { useMemo, useRef } from "react"
import { useTranslation } from "react-i18next"
import { Button } from "@/components/ui/button"
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty"
import { useOverlayScrollbar } from "@/hooks/use-overlay-scrollbar"
import {
  getBookProgressSnapshot,
  type ReadingProgressByBook,
} from "@/lib/readingProgress"
import { api } from "@/lib/tauri-api"
import { BookCover } from "./BookCover"
import { BookContextMenu, BookMoreMenu } from "./BookMoreMenu"
import { BookProgressLabel } from "./BookProgressLabel"
import {
  DesktopHomeContinueCard,
  type ReadingHomeEntry,
} from "./DesktopHomeContinueCard"
import { DesktopHomeStatsSection } from "./DesktopHomeStatsSection"

interface DesktopHomeViewProps {
  activeLibrary: LibraryRecord | null
  progressByBookId: ReadingProgressByBook
  selectedFormatById: Record<string, string>
  onOpenReader: (book: CalibreBook) => void
  onOpenDetail: (book: CalibreBook) => void
  onBrowseLibrary: () => void
  onAddLibrary: () => void
}

export function DesktopHomeView({
  activeLibrary,
  progressByBookId,
  selectedFormatById,
  onOpenReader,
  onOpenDetail,
  onBrowseLibrary,
  onAddLibrary,
}: DesktopHomeViewProps) {
  const { t } = useTranslation()
  const scrollHostRef = useRef<HTMLDivElement>(null)
  const scrollViewportRef = useRef<HTMLDivElement>(null)
  useOverlayScrollbar(scrollHostRef, scrollViewportRef, Boolean(activeLibrary))

  const libraryId = activeLibrary?.id ?? null
  const fileActionsEnabled = isRemoteLibrarySourceType(
    activeLibrary?.sourceType,
  )

  const recentReadQuery = useQuery({
    queryKey: ["desktopHomeRecentRead", libraryId],
    queryFn: () => api.getBooksPage(libraryId, 0, 24, "lastRead", null),
    enabled: Boolean(libraryId),
  })

  const readingEntries = useMemo<ReadingHomeEntry[]>(() => {
    const items = recentReadQuery.data?.items ?? []
    return items.map((book) => {
      const preferredFormat =
        selectedFormatById[String(book.id)] ??
        book.preferredFormat ??
        book.readableFormats[0] ??
        book.formats[0] ??
        ""
      const snapshot = getBookProgressSnapshot(
        progressByBookId,
        book.id,
        preferredFormat,
      )
      const rawPercent = snapshot?.percent
      const percent =
        typeof rawPercent === "number"
          ? Math.max(0, Math.min(100, rawPercent))
          : 0
      return {
        book,
        percent,
        format: preferredFormat,
      }
    })
  }, [progressByBookId, recentReadQuery.data?.items, selectedFormatById])

  const heroEntry = readingEntries[0] ?? null
  const recentShelfEntries = readingEntries.slice(1, 17)

  if (!activeLibrary) {
    return (
      <div className="flex flex-1 items-center justify-center p-8">
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <BookOpen />
            </EmptyMedia>
            <EmptyTitle>{t("sidebar.noLibraries")}</EmptyTitle>
          </EmptyHeader>
          <EmptyContent>
            <Button size="sm" onClick={onAddLibrary}>
              {t("addLibraryForm.label")}
            </Button>
          </EmptyContent>
        </Empty>
      </div>
    )
  }

  return (
    <div
      ref={scrollHostRef}
      data-overlayscrollbars-initialize
      className="min-h-0 flex-1"
    >
      <div
        ref={scrollViewportRef}
        data-testid="desktop-home-view"
        className="myreader-overlay-viewport h-full overflow-y-auto"
      >
        <div className="mx-auto flex max-w-[1640px] flex-col gap-9 px-6 pt-6 pb-10 lg:px-9">
          <div className="grid grid-cols-1 items-stretch gap-8 lg:grid-cols-12 lg:gap-10 xl:gap-12">
            <section className="flex flex-col gap-3 lg:col-span-6">
              <div className="flex h-6 items-center">
                <h2 className="text-sm font-semibold text-ink-2">
                  {t("home.continueReading")}
                </h2>
              </div>
              {heroEntry ? (
                <DesktopHomeContinueCard
                  entry={heroEntry}
                  libraryId={libraryId}
                  fileActionsEnabled={fileActionsEnabled}
                  onOpenReader={onOpenReader}
                  onOpenDetail={onOpenDetail}
                />
              ) : (
                <div className="flex flex-1 flex-col items-center justify-center py-6">
                  <Empty className="border-0 p-0">
                    <EmptyHeader>
                      <EmptyMedia variant="icon">
                        <BookOpen />
                      </EmptyMedia>
                      <EmptyTitle>
                        {t("home.noReadingHistory.title")}
                      </EmptyTitle>
                      <EmptyDescription>
                        {t("home.noReadingHistory.detail")}
                      </EmptyDescription>
                    </EmptyHeader>
                    <EmptyContent>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={onBrowseLibrary}
                      >
                        {t("home.noReadingHistory.action")}
                      </Button>
                    </EmptyContent>
                  </Empty>
                </div>
              )}
            </section>

            <DesktopHomeStatsSection libraryId={libraryId} />
          </div>

          {recentShelfEntries.length > 0 ? (
            <section
              data-testid="desktop-home-recent-section"
              className="flex flex-col gap-4"
            >
              <h2 className="text-sm font-semibold text-ink-2">
                {t("home.recentReading")}
              </h2>
              <div className="grid grid-cols-[repeat(auto-fill,minmax(156px,1fr))] gap-x-5 gap-y-6">
                {recentShelfEntries.map(({ book, percent, format }) => (
                  <BookContextMenu
                    key={book.id}
                    book={book}
                    libraryId={libraryId}
                    fileActionsEnabled={fileActionsEnabled}
                    selectedFormat={format || undefined}
                  >
                    <div
                      data-testid={`recent-book-card-${book.id}`}
                      onClick={() => onOpenReader(book)}
                      className="group/card relative min-w-0 cursor-pointer rounded-xl outline-none has-[.recent-card-trigger:focus-visible]:ring-2 has-[.recent-card-trigger:focus-visible]:ring-ring"
                    >
                      <button
                        type="button"
                        className="recent-card-trigger sr-only"
                        aria-label={t("bookCard.openBook", {
                          title: book.title,
                        })}
                        onClick={(event) => {
                          event.stopPropagation()
                          onOpenReader(book)
                        }}
                      />
                      <div className="relative aspect-[2/3] w-full overflow-hidden rounded-xl shadow-sm transition duration-200 ease-out group-hover/card:-translate-y-1 group-hover/card:shadow-md group-active/card:scale-[0.985]">
                        <BookCover
                          book={book}
                          libraryId={libraryId}
                          progress={{ percent }}
                          className="size-full rounded-xl"
                          titleClassName="text-sm"
                          showSpine={false}
                          deferFallbackMetaUntilError
                          probeCoverWhenUnknown
                        />
                        <div
                          className="absolute top-2 end-2 z-20 opacity-0 transition-opacity group-hover/card:opacity-100 group-focus-within/card:opacity-100"
                          onClick={(event) => event.stopPropagation()}
                        >
                          <BookMoreMenu
                            book={book}
                            libraryId={libraryId}
                            fileActionsEnabled={fileActionsEnabled}
                            selectedFormat={format || undefined}
                            triggerVariant="card"
                          />
                        </div>
                      </div>

                      <div className="mt-2.5 min-w-0 space-y-0.5 px-0.5">
                        <p className="truncate text-sm leading-snug font-semibold text-foreground transition-colors group-hover/card:text-primary">
                          {book.title}
                        </p>
                        <p className="truncate text-xs text-ink-2">
                          {book.authors.join(", ") ||
                            t("bookDetail.unknownAuthor")}
                        </p>
                        <div className="pt-0.5">
                          <BookProgressLabel progress={{ percent }} />
                        </div>
                      </div>
                    </div>
                  </BookContextMenu>
                ))}
              </div>
            </section>
          ) : null}
        </div>
      </div>
    </div>
  )
}
