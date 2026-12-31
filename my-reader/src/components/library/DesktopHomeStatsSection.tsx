import { useQuery } from "@tanstack/react-query"
import { ChevronLeft, ChevronRight } from "lucide-react"
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react"
import { useTranslation } from "react-i18next"
import { Button } from "@/components/ui/button"
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import { api } from "@/lib/tauri-api"
import { cn } from "@/lib/utils"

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

function formatTotalHours(totalSeconds: number, hourUnit: string): string {
  if (totalSeconds <= 0) return `0${hourUnit}`
  const hours = totalSeconds / 3600
  if (hours < 10) {
    return `${Math.max(0.1, Math.round(hours * 10) / 10)}${hourUnit}`
  }
  return `${Math.round(hours)}${hourUnit}`
}

export function DesktopHomeStatsSection({
  libraryId,
}: {
  libraryId: string | null
}) {
  const { t, i18n } = useTranslation()
  const currentYear = new Date().getFullYear()
  const [year, setYear] = useState(currentYear)
  const scrollViewportRef = useRef<HTMLDivElement | null>(null)
  const gridTrackRef = useRef<HTMLDivElement | null>(null)

  const statsQuery = useQuery({
    queryKey: ["desktopReadingStatistics", libraryId, year],
    queryFn: () =>
      api.getReadingStatistics(libraryId, `${year}-01-01`, `${year}-12-31`),
    enabled: Boolean(libraryId),
  })

  const locale = i18n.resolvedLanguage || i18n.language || "en"
  const weeks = useMemo(() => buildYearWeeks(year), [year])
  const todayKey = formatLocalDay(new Date())
  const daysMap = statsQuery.data?.days ?? {}
  const totalSeconds = statsQuery.data?.totalDurationSeconds ?? 0

  const todayColumnIndex = useMemo(() => {
    if (year !== currentYear) return -1
    return weeks.findIndex((week) => week.some((cell) => cell.key === todayKey))
  }, [currentYear, todayKey, weeks, year])

  const alignScrollToTargetWeek = useCallback(() => {
    const viewport = scrollViewportRef.current
    const track = gridTrackRef.current
    if (!viewport) return
    if (year < currentYear) {
      viewport.scrollLeft = 0
      return
    }
    const maxScroll = Math.max(0, viewport.scrollWidth - viewport.clientWidth)
    if (todayColumnIndex < 0 || !track || weeks.length === 0) {
      viewport.scrollLeft = maxScroll
      return
    }
    const cellStep = track.scrollWidth / weeks.length
    const desired =
      (todayColumnIndex + 1) * cellStep - viewport.clientWidth + cellStep * 4
    viewport.scrollLeft = Math.max(0, Math.min(maxScroll, desired))
  }, [currentYear, todayColumnIndex, weeks.length, year])

  useLayoutEffect(() => {
    alignScrollToTargetWeek()
  }, [alignScrollToTargetWeek])

  useEffect(() => {
    const viewport = scrollViewportRef.current
    if (!viewport || typeof ResizeObserver === "undefined") return
    const observer = new ResizeObserver(() => alignScrollToTargetWeek())
    observer.observe(viewport)
    return () => observer.disconnect()
  }, [alignScrollToTargetWeek])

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
    return Array.from({ length: 7 }, (_, idx) =>
      fmt.format(new Date(2024, 0, 1 + idx)),
    )
  }, [locale])

  const durationValue = formatTotalHours(
    totalSeconds,
    t("home.readingStats.hourUnit"),
  )

  return (
    <section
      data-testid="desktop-home-stats-section"
      className="flex flex-col gap-3 lg:col-span-6"
    >
      <div className="flex h-6 items-center justify-between gap-3">
        <h2 className="text-sm font-semibold text-ink-2">
          {t("home.readingStats.title")}
        </h2>

        <div className="flex items-center gap-1">
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label={t("home.readingStats.previousYear")}
            onClick={() => setYear((y) => y - 1)}
          >
            <ChevronLeft className="size-3.5" />
          </Button>
          <span className="min-w-14 text-center text-xs font-semibold tabular-nums text-foreground">
            {t("home.readingStats.year", { year })}
          </span>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            disabled={year >= currentYear}
            aria-label={t("home.readingStats.nextYear")}
            onClick={() => setYear((y) => Math.min(currentYear, y + 1))}
          >
            <ChevronRight className="size-3.5" />
          </Button>
        </div>
      </div>

      <div className="flex flex-1 flex-col justify-between gap-4 py-0.5">
        <dl className="flex flex-wrap items-start divide-x divide-border">
          <div className="pe-6 sm:pe-8">
            <dd className="text-xl leading-tight font-semibold tabular-nums text-foreground xl:text-2xl">
              {statsQuery.data?.longestStreakDays ?? 0}
              {t("home.readingStats.dayUnit")}
            </dd>
            <dt className="mt-1 text-xs text-ink-2">
              {t("home.readingStats.streak")}
            </dt>
          </div>
          <div className="px-6 sm:px-8">
            <dd className="text-xl leading-tight font-semibold tabular-nums text-foreground xl:text-2xl">
              {durationValue}
            </dd>
            <dt className="mt-1 text-xs text-ink-2">
              {t("home.readingStats.totalDuration")}
            </dt>
          </div>
          <div className="ps-6 sm:ps-8">
            <dd className="text-xl leading-tight font-semibold tabular-nums text-foreground xl:text-2xl">
              {statsQuery.data?.completedBooks ?? 0}
              {t("home.readingStats.bookUnit")}
            </dd>
            <dt className="mt-1 text-xs text-ink-2">
              {t("home.readingStats.completed")}
            </dt>
          </div>
        </dl>

        <div
          data-testid="desktop-home-heatmap"
          className="flex items-start gap-2.5"
        >
          <div className="flex shrink-0 flex-col gap-1 pt-[22px]">
            {weekdayLabels.map((label, idx) => (
              <span
                key={idx}
                className="flex h-[16px] items-center text-[11px] leading-none text-ink-2 xl:h-[20px]"
              >
                {idx === 0 || idx === 2 || idx === 4 ? label : ""}
              </span>
            ))}
          </div>

          <div
            ref={scrollViewportRef}
            onWheel={(event) => {
              if (
                Math.abs(event.deltaY) > Math.abs(event.deltaX) &&
                event.currentTarget.scrollWidth >
                  event.currentTarget.clientWidth
              ) {
                event.currentTarget.scrollLeft += event.deltaY
              }
            }}
            className="myreader-overlay-viewport min-w-0 flex-1 overflow-x-auto"
          >
            <TooltipProvider delayDuration={0}>
              <div ref={gridTrackRef} className="inline-flex flex-col gap-2">
                <div className="flex h-3.5 items-center gap-1">
                  {weeks.map((week, colIdx) => (
                    <div
                      key={week[0]?.key ?? colIdx}
                      className="w-[16px] shrink-0 overflow-visible text-[11px] leading-none whitespace-nowrap text-ink-2 xl:w-[20px]"
                    >
                      {monthLabels[colIdx]}
                    </div>
                  ))}
                </div>

                <div className="flex gap-1">
                  {weeks.map((week, colIdx) => (
                    <div
                      key={week[0]?.key ?? colIdx}
                      className="flex shrink-0 flex-col gap-1"
                    >
                      {week.map((cell) => {
                        if (!cell.inYear) {
                          return (
                            <span
                              key={cell.key}
                              className="size-[16px] xl:size-[20px]"
                            />
                          )
                        }
                        const seconds = daysMap[cell.key] ?? 0
                        const level = intensityLevel(seconds)
                        const isFuture = cell.key > todayKey
                        if (isFuture) {
                          return (
                            <span
                              key={cell.key}
                              aria-hidden="true"
                              className="size-[16px] rounded-[3.5px] bg-border/60 xl:size-[20px] xl:rounded-[4px] dark:bg-card"
                            />
                          )
                        }
                        const label =
                          seconds > 0
                            ? `${dayFormatter.format(cell.date)} · ${t("home.readingStats.readingMinutes", { count: Math.max(1, Math.round(seconds / 60)) })}`
                            : `${dayFormatter.format(cell.date)} · ${t("home.readingStats.noRecord")}`
                        return (
                          <Tooltip key={cell.key}>
                            <TooltipTrigger asChild>
                              <button
                                type="button"
                                data-day={cell.key}
                                aria-label={label}
                                className={cn(
                                  "size-[16px] rounded-[3.5px] transition-transform hover:ring-1 hover:ring-foreground/60 focus-visible:outline-1 focus-visible:outline-ring xl:size-[20px] xl:rounded-[4px]",
                                  level === 0 && "bg-accent/85 dark:bg-muted",
                                  level === 1 && "bg-primary/35",
                                  level === 2 && "bg-primary/55",
                                  level === 3 && "bg-primary/75",
                                  level === 4 && "bg-primary",
                                )}
                              />
                            </TooltipTrigger>
                            <TooltipContent
                              side="top"
                              sideOffset={6}
                              collisionPadding={12}
                            >
                              {label}
                            </TooltipContent>
                          </Tooltip>
                        )
                      })}
                    </div>
                  ))}
                </div>
              </div>
            </TooltipProvider>
          </div>
        </div>
      </div>
    </section>
  )
}
