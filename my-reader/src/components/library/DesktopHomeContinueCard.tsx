import type { CalibreBook } from "@my-reader/tools/types/book"
import { BookOpen } from "lucide-react"
import { useTranslation } from "react-i18next"
import { Button } from "@/components/ui/button"
import { BookCover } from "./BookCover"
import { BookMoreMenu } from "./BookMoreMenu"

export interface ReadingHomeEntry {
  book: CalibreBook
  percent: number
  format: string
}

interface DesktopHomeContinueCardProps {
  entry: ReadingHomeEntry
  libraryId: string | null
  fileActionsEnabled: boolean
  onOpenReader: (book: CalibreBook) => void
  onOpenDetail: (book: CalibreBook) => void
}

function useContinueMeta(book: CalibreBook, roundedPercent: number) {
  const { t } = useTranslation()
  const ctaLabel =
    roundedPercent >= 100
      ? t("bookCard.readAgain")
      : roundedPercent > 0
        ? t("home.continueReading")
        : t("bookCard.startReading")
  const progressText =
    roundedPercent >= 100
      ? t("bookRow.finished")
      : roundedPercent > 0
        ? `${roundedPercent}%`
        : t("bookRow.unread")
  const seriesText = book.series
    ? book.seriesIndex != null
      ? t("bookDetail.series", {
          series: book.series,
          index: book.seriesIndex,
        })
      : book.series
    : null
  return { ctaLabel, progressText, seriesText }
}

export function DesktopHomeContinueCard({
  entry,
  libraryId,
  fileActionsEnabled,
  onOpenReader,
  onOpenDetail,
}: DesktopHomeContinueCardProps) {
  const { t } = useTranslation()
  const { book, percent, format } = entry
  const roundedPercent = Math.round(percent)
  const { ctaLabel, progressText, seriesText } = useContinueMeta(
    book,
    roundedPercent,
  )

  return (
    <div
      data-testid="desktop-home-continue-card"
      className="group/hero flex flex-1 items-stretch gap-6 sm:gap-7"
    >
      <button
        type="button"
        onClick={() => onOpenReader(book)}
        aria-label={t("bookCard.openBook", { title: book.title })}
        className="shrink-0 self-start overflow-hidden rounded-xl shadow-md transition-all duration-200 ease-out hover:-translate-y-1 hover:shadow-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      >
        <BookCover
          book={book}
          libraryId={libraryId}
          showProgress={false}
          probeCoverWhenUnknown
          deferFallbackMetaUntilError
          className="aspect-[2/3] w-40 rounded-xl sm:w-44 xl:w-52"
          titleClassName="text-base"
        />
      </button>

      <div className="flex min-w-0 flex-1 flex-col justify-between gap-5 py-0.5">
        <div className="space-y-2.5">
          <div className="flex items-start justify-between gap-2">
            <button
              type="button"
              title={book.title}
              onClick={() => onOpenDetail(book)}
              className="min-w-0 flex-1 text-start text-xl leading-[1.3] font-semibold tracking-tight text-foreground transition-colors hover:text-primary focus-visible:rounded-sm focus-visible:outline-2 focus-visible:outline-ring xl:text-2xl"
            >
              <span className="line-clamp-2">{book.title}</span>
            </button>
            <div className="-mt-0.5 shrink-0">
              <BookMoreMenu
                book={book}
                libraryId={libraryId}
                fileActionsEnabled={fileActionsEnabled}
                selectedFormat={format || undefined}
                triggerVariant="row"
              />
            </div>
          </div>

          <p className="truncate text-sm text-ink-2">
            {book.authors.join(", ") || t("bookDetail.unknownAuthor")}
          </p>

          {seriesText || format ? (
            <div className="flex flex-wrap items-center gap-2 pt-0.5 text-xs text-ink-2">
              {format ? (
                <span className="rounded-full border border-border-strong bg-card px-2.5 py-0.5 font-semibold text-foreground">
                  {format.toUpperCase()}
                </span>
              ) : null}
              {seriesText ? (
                <span className="truncate">{seriesText}</span>
              ) : null}
            </div>
          ) : null}
        </div>

        <div className="max-w-md space-y-4">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs text-ink-2">
              <span>{t("bookDetail.readingProgress")}</span>
              <span className="text-sm font-semibold tabular-nums text-foreground">
                {progressText}
              </span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-border-strong/70">
              <div
                className="h-full rounded-full bg-primary transition-[width] duration-300 ease-out"
                style={{
                  width: `${
                    roundedPercent > 0
                      ? Math.max(3, Math.min(100, roundedPercent))
                      : 0
                  }%`,
                }}
              />
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <Button size="sm" onClick={() => onOpenReader(book)}>
              <BookOpen className="size-4" />
              {ctaLabel}
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => onOpenDetail(book)}
            >
              {t("homeDeck.bookDetails")}
            </Button>
          </div>
        </div>
      </div>
    </div>
  )
}
