import type { CalibreBook } from "@my-reader/tools/types/book"
import type { Library as LibraryRecord } from "@my-reader/tools/types/library"
import { useQuery } from "@tanstack/react-query"
import {
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Flame,
  Trophy,
} from "lucide-react"
import { useMemo, useState } from "react"
import { useTranslation } from "react-i18next"
import { Button } from "@/components/ui/button"
import {
  Empty,
  EmptyContent,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty"
import {
  getBookProgressSnapshot,
  type ReadingProgressByBook,
} from "@/lib/readingProgress"
import { api } from "@/lib/tauri-api"
import { cn } from "@/lib/utils"
import { BookCover } from "./BookCover"

interface DesktopHomeViewProps {
  activeLibrary: LibraryRecord | null
  progressByBookId: ReadingProgressByBook
  selectedFormatById: Record<string, string>
  onOpenReader: (book: CalibreBook) => void
  onOpenDetail: (book: CalibreBook) => void
  onBrowseLibrary: () => void
  onAddLibrary: () => void
}

type HeatmapCell = {
  key: string
  date: Date
  inYear: boolean
}

function formatLocalDay(date: Date): string {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, "0")
  const d = String(date.getDate()).padStart(2, "0")
  return `${y}-${m}-${d}`
}

function intensityLevel(seconds: number): 0 | 1 | 2 | 3 | 4 {
  if (seconds <= 0) return 0
  const minutes = seconds / 60
  if (minutes < 15) return 1
  if (minutes < 30) return 2
  if (minutes < 60) return 3
  return 4
}

function buildYearWeeks(year: number): HeatmapCell[][] {
  const jan1 = new Date(year, 0, 1)
  const dec31 = new Date(year, 11, 31)
  const startOffset = (jan1.getDay() + 6) % 7 // Monday = 0
  const start = new Date(year, 0, 1 - startOffset)
  const endOffset = 6 - ((dec31.getDay() + 6) % 7)
  const end = new Date(year, 11, 31 + endOffset)

  const weeks: HeatmapCell[][] = []
  const cursor = new Date(start)
  while (cursor <= end) {
    const week: HeatmapCell[] = []
    for (let i = 0; i < 7; i += 1) {
      const current = new Date(cursor)
      week.push({
        key: formatLocalDay(current),
        date: current,
        inYear: current.getFullYear() === year,
      })
      cursor.setDate(cursor.getDate() + 1)
    }
    weeks.push(week)
  }
  return weeks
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
  const { t, i18n } = useTranslation()
  const currentYear = new Date().getFullYear()
  const [year, setYear] = useState(currentYear)
  const [selectedDay, setSelectedDay] = useState<{
    key: string
    date: Date
    seconds: number
  } | null>(null)

  const libraryId = activeLibrary?.id ?? null

  const recentReadQuery = useQuery({
    queryKey: ["desktopHomeRecentRead", libraryId],
    queryFn: () => api.getBooksPage(libraryId, 0, 24, "lastRead", null),
    enabled: Boolean(libraryId),
  })

  const statsQuery = useQuery({
    queryKey: ["desktopReadingStatistics", libraryId, year],
    queryFn: () =>
      api.getReadingStatistics(libraryId, `${year}-01-01`, `${year}-12-31`),
    enabled: Boolean(libraryId),
  })

  const readingBooks = useMemo(() => {
    const items = recentReadQuery.data?.items ?? []
    const withProgress: Array<{
      book: CalibreBook
      percent: number
    }> = []
    for (const book of items) {
      const preferredFormat =
        selectedFormatById[String(book.id)] ?? book.preferredFormat
      const snapshot = getBookProgressSnapshot(
        progressByBookId,
        book.id,
        preferredFormat,
      )
      const percent = snapshot?.percent
      if (typeof percent === "number" && percent > 0 && percent < 100) {
        withProgress.push({
          book,
          percent,
        })
      }
    }
    return withProgress
  }, [progressByBookId, recentReadQuery.data?.items, selectedFormatById])

  const heroBook = readingBooks[0] ?? null
  const recentShelfBooks = readingBooks.slice(1, 7)

  const locale = i18n.resolvedLanguage || i18n.language || "en"
  const weeks = useMemo(() => buildYearWeeks(year), [year])
  const todayKey = formatLocalDay(new Date())
  const daysMap = statsQuery.data?.days ?? {}
  const totalSeconds = statsQuery.data?.totalDurationSeconds ?? 0
  const totalHours = Math.floor(totalSeconds / 3600)
  const totalMinutes = Math.round((totalSeconds % 3600) / 60)

  const dayFormatter = useMemo(
    () =>
      new Intl.DateTimeFormat(locale, {
        month: "short",
        day: "numeric",
        weekday: "short",
      }),
    [locale],
  )
  const monthLabels = useMemo(() => {
    const fmt = new Intl.DateTimeFormat(locale, { month: "short" })
    const seen = new Set<number>()
    return weeks.map((week) => {
      const firstInYear = week.find((d) => d.inYear && d.date.getDate() <= 7)
      if (!firstInYear) return ""
      const month = firstInYear.date.getMonth()
      if (seen.has(month)) return ""
      seen.add(month)
      return fmt.format(firstInYear.date)
    })
  }, [locale, weeks])

  const weekdayLabels = useMemo(() => {
    const fmt = new Intl.DateTimeFormat(locale, { weekday: "narrow" })
    // 2024-01-01 was a Monday
    return Array.from({ length: 7 }, (_, idx) =>
      fmt.format(new Date(2024, 0, 1 + idx)),
    )
  }, [locale])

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
      data-testid="desktop-home-view"
      className="flex-1 overflow-y-auto px-6 py-6"
    >
      <div className="mx-auto flex max-w-5xl flex-col gap-6">
        <div className="flex items-baseline justify-between gap-4">
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-foreground">
              {t("home.title")}
            </h1>
            <p className="text-xs text-muted-foreground">
              {activeLibrary.name}
            </p>
          </div>
          <Button variant="outline" size="sm" onClick={onBrowseLibrary}>
            {t("home.viewBooks")}
          </Button>
        </div>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <section className="flex flex-col gap-3 lg:col-span-5">
            <h2 className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
              {t("home.continueReading")}
            </h2>
            {heroBook ? (
              <div className="flex flex-1 flex-col justify-between gap-4 rounded-xl border border-border bg-card p-5 shadow-xs">
                <div className="flex gap-4">
                  <button
                    type="button"
                    onClick={() => onOpenDetail(heroBook.book)}
                    className="shrink-0 overflow-hidden rounded-md focus-visible:outline-2 focus-visible:outline-ring"
                  >
                    <BookCover
                      book={heroBook.book}
                      libraryId={libraryId}
                      showProgress={false}
                      className="h-36 w-25 rounded-md"
                    />
                  </button>
                  <div className="flex min-w-0 flex-1 flex-col justify-between py-0.5">
                    <div className="space-y-1">
                      <button
                        type="button"
                        onClick={() => onOpenDetail(heroBook.book)}
                        className="line-clamp-2 text-start text-base font-semibold text-foreground hover:text-primary"
                      >
                        {heroBook.book.title}
                      </button>
                      <p className="truncate text-sm text-muted-foreground">
                        {heroBook.book.authors.join(", ") ||
                          t("bookDetail.unknownAuthor")}
                      </p>
                    </div>
                    <div className="space-y-1.5 pt-2">
                      <div className="flex items-center justify-between text-xs text-muted-foreground">
                        <span>{t("bookDetail.readingProgress")}</span>
                        <span className="font-medium tabular-nums text-foreground">
                          {Math.round(heroBook.percent)}%
                        </span>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                        <div
                          className="h-full rounded-full bg-primary transition-all"
                          style={{
                            width: `${Math.max(2, Math.min(100, heroBook.percent))}%`,
                          }}
                        />
                      </div>
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    size="sm"
                    className="flex-1"
                    onClick={() => onOpenReader(heroBook.book)}
                  >
                    {t("home.continueReading")}
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => onOpenDetail(heroBook.book)}
                  >
                    {t("bookDetail.libraryInfo")}
                  </Button>
                </div>
              </div>
            ) : (
              <div className="flex flex-1 flex-col items-center justify-center gap-3 rounded-xl border border-border bg-card p-6 text-center">
                <p className="text-sm font-medium text-foreground">
                  {t("home.noReadingHistory.title")}
                </p>
                <p className="max-w-xs text-xs text-muted-foreground">
                  {t("home.noReadingHistory.detail")}
                </p>
                <Button size="sm" variant="outline" onClick={onBrowseLibrary}>
                  {t("home.noReadingHistory.action")}
                </Button>
              </div>
            )}
          </section>

          <section className="flex flex-col gap-3 lg:col-span-7">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
                {t("home.readingStats.title")}
              </h2>
              <div className="flex items-center gap-1">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label={t("home.readingStats.previousYear")}
                  onClick={() => {
                    setSelectedDay(null)
                    setYear((y) => y - 1)
                  }}
                >
                  <ChevronLeft className="size-4" />
                </Button>
                <span className="min-w-12 text-center text-xs font-semibold tabular-nums text-foreground">
                  {year}
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  disabled={year >= currentYear}
                  aria-label={t("home.readingStats.nextYear")}
                  onClick={() => {
                    setSelectedDay(null)
                    setYear((y) => Math.min(currentYear, y + 1))
                  }}
                >
                  <ChevronRight className="size-4" />
                </Button>
              </div>
            </div>

            <div className="flex flex-1 flex-col justify-between gap-4 rounded-xl border border-border bg-card p-5 shadow-xs">
              <div className="grid grid-cols-3 gap-3">
                <div className="rounded-lg bg-muted/50 px-3 py-2.5">
                  <div className="text-[11px] text-muted-foreground">
                    {t("home.readingStats.totalDuration")}
                  </div>
                  <div className="mt-1 text-base font-semibold tabular-nums text-foreground">
                    {totalHours > 0
                      ? `${totalHours}${t("home.readingStats.hourUnit")} ${totalMinutes}m`
                      : `${totalMinutes}m`}
                  </div>
                </div>
                <div className="rounded-lg bg-muted/50 px-3 py-2.5">
                  <div className="flex items-center gap-1 text-[11px] text-muted-foreground">
                    <Flame className="size-3 text-primary" />
                    <span>{t("home.readingStats.streak")}</span>
                  </div>
                  <div className="mt-1 text-base font-semibold tabular-nums text-foreground">
                    {statsQuery.data?.longestStreakDays ?? 0}
                    {t("home.readingStats.dayUnit")}
                  </div>
                </div>
                <div className="rounded-lg bg-muted/50 px-3 py-2.5">
                  <div className="flex items-center gap-1 text-[11px] text-muted-foreground">
                    <Trophy className="size-3 text-primary" />
                    <span>{t("home.readingStats.completed")}</span>
                  </div>
                  <div className="mt-1 text-base font-semibold tabular-nums text-foreground">
                    {statsQuery.data?.completedBooks ?? 0}
                    {t("home.readingStats.bookUnit")}
                  </div>
                </div>
              </div>

              <div className="overflow-x-auto pb-1">
                <div className="inline-flex flex-col gap-1">
                  <div className="flex items-center gap-[3px] ps-5">
                    {weeks.map((week, colIdx) => (
                      <div
                        key={week[0]?.key ?? colIdx}
                        className="w-[11px] overflow-visible text-[10px] whitespace-nowrap text-muted-foreground"
                      >
                        {monthLabels[colIdx]}
                      </div>
                    ))}
                  </div>
                  <div className="flex items-start gap-1.5">
                    <div className="flex flex-col gap-[3px] pt-px">
                      {weekdayLabels.map((label, idx) => (
                        <span
                          key={idx}
                          className="flex h-[11px] items-center text-[9px] leading-none text-muted-foreground"
                        >
                          {idx % 2 === 0 ? label : ""}
                        </span>
                      ))}
                    </div>
                    <div className="flex gap-[3px]">
                      {weeks.map((week, colIdx) => (
                        <div
                          key={week[0]?.key ?? colIdx}
                          className="flex flex-col gap-[3px]"
                        >
                          {week.map((cell) => {
                            if (!cell.inYear) {
                              return (
                                <span key={cell.key} className="size-[11px]" />
                              )
                            }
                            const seconds = daysMap[cell.key] ?? 0
                            const level = intensityLevel(seconds)
                            const isFuture = cell.key > todayKey
                            const label =
                              seconds > 0
                                ? `${dayFormatter.format(cell.date)} · ${t("home.readingStats.readingMinutes", { count: Math.max(1, Math.round(seconds / 60)) })}`
                                : `${dayFormatter.format(cell.date)} · ${t("home.readingStats.noRecord")}`
                            return (
                              <button
                                key={cell.key}
                                type="button"
                                disabled={isFuture}
                                title={label}
                                aria-label={label}
                                onClick={() =>
                                  setSelectedDay({
                                    key: cell.key,
                                    date: cell.date,
                                    seconds,
                                  })
                                }
                                className={cn(
                                  "size-[11px] rounded-[2.5px] transition-transform hover:scale-125 focus-visible:outline-1 focus-visible:outline-ring",
                                  level === 0 && "bg-muted",
                                  level === 1 && "bg-primary/35",
                                  level === 2 && "bg-primary/55",
                                  level === 3 && "bg-primary/75",
                                  level === 4 && "bg-primary",
                                  isFuture && "opacity-35",
                                  selectedDay?.key === cell.key &&
                                    "ring-1 ring-foreground",
                                )}
                              />
                            )
                          })}
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>
                  {selectedDay
                    ? `${dayFormatter.format(selectedDay.date)} · ${
                        selectedDay.seconds > 0
                          ? t("home.readingStats.readingMinutes", {
                              count: Math.max(
                                1,
                                Math.round(selectedDay.seconds / 60),
                              ),
                            })
                          : t("home.readingStats.noRecord")
                      }`
                    : "\u00A0"}
                </span>
                <div className="flex items-center gap-1 text-[11px]">
                  <span className="size-2.5 rounded-[2px] bg-muted" />
                  <span className="size-2.5 rounded-[2px] bg-primary/35" />
                  <span className="size-2.5 rounded-[2px] bg-primary/55" />
                  <span className="size-2.5 rounded-[2px] bg-primary/75" />
                  <span className="size-2.5 rounded-[2px] bg-primary" />
                </div>
              </div>
            </div>
          </section>
        </div>

        {recentShelfBooks.length > 0 ? (
          <section className="flex flex-col gap-3">
            <h2 className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
              {t("home.recentReading")}
            </h2>
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-6">
              {recentShelfBooks.map(({ book, percent }) => (
                <button
                  key={book.id}
                  type="button"
                  onClick={() => onOpenReader(book)}
                  className="group flex flex-col gap-2 rounded-lg p-2 text-start transition-colors hover:bg-accent/50"
                >
                  <BookCover
                    book={book}
                    libraryId={libraryId}
                    progress={{ percent }}
                    className="aspect-[2/3] w-full rounded-md"
                  />
                  <div className="min-w-0">
                    <div className="truncate text-xs font-medium text-foreground group-hover:text-primary">
                      {book.title}
                    </div>
                    <div className="truncate text-[11px] text-muted-foreground">
                      {Math.round(percent)}%
                    </div>
                  </div>
                </button>
              ))}
            </div>
          </section>
        ) : null}
      </div>
    </div>
  )
}
