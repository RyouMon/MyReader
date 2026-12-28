import type { CalibreBook } from "@my-reader/tools/types/book"
import { memo } from "react"
import { useTranslation } from "react-i18next"
import {
  type BookDownloadStateOptions,
  useBookDownloadState,
} from "@/hooks/queries/useBookDownloadState"
import { cn } from "@/lib/utils"
import { BookCover, type BookProgressSnapshot } from "./BookCover"
import { BookDownloadIndicator } from "./BookDownloadIndicator"
import { BookContextMenu, BookMoreMenu } from "./BookMoreMenu"
import { BookProgressLabel } from "./BookProgressLabel"

interface BookCardProps {
  book: CalibreBook
  libraryId: string | null
  onRead?: (book: CalibreBook) => void
  onOpenReader?: (book: CalibreBook) => void
  onMore?: (book: CalibreBook) => void
  onDeleteBook?: (book: CalibreBook) => void
  progress?: BookProgressSnapshot
  fileActionsEnabled?: boolean
  selectedFormat?: string
  active?: boolean
  fileStateSource?: BookDownloadStateOptions["fileStateSource"]
}

/**
 * Renders the desktop cover-first book card.
 */
const BookCard = memo(function BookCard({
  book,
  libraryId,
  onRead,
  onDeleteBook,
  progress,
  fileActionsEnabled = true,
  selectedFormat,
  active = false,
  fileStateSource,
}: BookCardProps) {
  const { t } = useTranslation()
  const downloadState = useBookDownloadState(
    libraryId,
    book.id,
    book.readableFormats,
    selectedFormat,
    {
      bookUuid: book.uuid,
      fileStateSource,
      preferredFormat: book.preferredFormat,
    },
  )

  return (
    <BookContextMenu
      book={book}
      libraryId={libraryId}
      fileActionsEnabled={fileActionsEnabled}
      selectedFormat={selectedFormat}
      onDeleteBook={onDeleteBook ? () => onDeleteBook(book) : undefined}
    >
      <div
        className={cn(
          "group/card relative min-w-0 cursor-pointer rounded-lg outline-none transition-colors has-[.book-card-primary-trigger:focus-visible]:ring-2 has-[.book-card-primary-trigger:focus-visible]:ring-ring",
        )}
        onClick={() => onRead?.(book)}
      >
        <button
          type="button"
          className="book-card-primary-trigger sr-only"
          aria-current={active ? "page" : undefined}
          aria-label={t("bookCard.openBook", { title: book.title })}
          onClick={(event) => {
            event.stopPropagation()
            onRead?.(book)
          }}
        />
        {active ? (
          <span
            aria-hidden
            className="pointer-events-none absolute -inset-1.5 rounded-xl bg-primary-soft"
          />
        ) : null}
        <div className="relative z-10 aspect-[2/3] w-full overflow-hidden rounded-lg transition duration-200 ease-out group-hover/card:-translate-y-1 group-hover/card:shadow-md group-active/card:scale-[0.98]">
          <BookCover
            book={book}
            libraryId={libraryId}
            progress={progress}
            className="size-full rounded-lg"
            titleClassName="text-xs"
            showSpine={false}
            deferFallbackMetaUntilError
            probeCoverWhenUnknown
          />
          <div className="absolute top-2 end-2 z-20 opacity-0 transition-opacity group-hover/card:opacity-100 group-focus-within/card:opacity-100">
            <BookMoreMenu
              book={book}
              libraryId={libraryId}
              fileActionsEnabled={fileActionsEnabled}
              selectedFormat={selectedFormat}
              triggerVariant="card"
              onDeleteBook={onDeleteBook ? () => onDeleteBook(book) : undefined}
            />
          </div>
        </div>

        <div className="relative z-10 mt-2 overflow-hidden px-0.5 pb-0.5">
          <p
            className={cn(
              "truncate text-sm font-medium leading-[1.35] text-foreground transition-colors duration-200",
              "group-hover/card:text-primary",
              active && "text-primary",
            )}
          >
            {book.title}
          </p>
          <div className="mt-0.5 flex min-w-0 items-center gap-1.5">
            <div className="min-w-0 flex-1">
              <BookProgressLabel progress={progress} />
            </div>
            <BookDownloadIndicator state={downloadState} variant="icon" />
          </div>
          {progress?.syncedLabel ? (
            <div className="mt-1 flex items-center gap-1.5">
              <span className="text-[10px] text-muted-foreground">
                {progress.syncedLabel}
              </span>
            </div>
          ) : null}
        </div>
      </div>
    </BookContextMenu>
  )
})

export default BookCard
