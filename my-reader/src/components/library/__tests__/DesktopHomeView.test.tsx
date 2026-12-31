import type { CalibreBook } from "@my-reader/tools/types/book"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import i18n from "@/i18n"
import { DesktopHomeView } from "../DesktopHomeView"

const mocks = vi.hoisted(() => ({
  getBooksPage: vi.fn(),
  getReadingStatistics: vi.fn(),
}))

vi.mock("@/lib/tauri-api", () => ({
  api: {
    getBooksPage: mocks.getBooksPage,
    getReadingStatistics: mocks.getReadingStatistics,
  },
}))

vi.mock("../BookCover", () => ({
  BookCover: ({ book }: { book: CalibreBook }) => (
    <div data-testid={`mock-cover-${book.id}`}>{book.title}</div>
  ),
}))

vi.mock("../BookMoreMenu", () => ({
  BookMoreMenu: () => <div data-testid="mock-book-more-menu" />,
  BookContextMenu: ({ children }: { children: React.ReactNode }) => (
    <>{children}</>
  ),
}))

function makeBook(
  id: number,
  title: string,
  extra?: Partial<CalibreBook>,
): CalibreBook {
  return {
    id,
    title,
    authorSort: `Author ${id}`,
    authors: [`Author ${id}`],
    tags: ["设计", "排版"],
    formats: ["EPUB"],
    readableFormats: ["EPUB"],
    preferredFormat: "EPUB",
    hasCover: false,
    path: `Author/${title} (${id})`,
    series: "静谧书房",
    seriesIndex: id,
    pubdate: null,
    timestamp: null,
    lastModified: null,
    comment: null,
    publisher: null,
    languages: ["zh"],
    rating: null,
    uuid: null,
    ...extra,
  }
}

function renderHome(props?: Partial<Parameters<typeof DesktopHomeView>[0]>) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  const onOpenReader = vi.fn()
  const onOpenDetail = vi.fn()
  const onBrowseLibrary = vi.fn()
  const onAddLibrary = vi.fn()

  const view = render(
    <QueryClientProvider client={queryClient}>
      <DesktopHomeView
        activeLibrary={{
          id: "lib-1",
          name: "静谧书房",
          path: "/Books",
          bookCount: 18,
          libraryType: "myreader",
          sourceType: "local",
        }}
        progressByBookId={{
          "1": { EPUB: 64 },
          "2": { EPUB: 28 },
          "3": { EPUB: 100 },
          "4": { EPUB: 0 },
        }}
        selectedFormatById={{}}
        onOpenReader={onOpenReader}
        onOpenDetail={onOpenDetail}
        onBrowseLibrary={onBrowseLibrary}
        onAddLibrary={onAddLibrary}
        {...props}
      />
    </QueryClientProvider>,
  )
  return {
    ...view,
    onOpenReader,
    onOpenDetail,
    onBrowseLibrary,
    onAddLibrary,
  }
}

describe("DesktopHomeView", () => {
  beforeEach(async () => {
    vi.clearAllMocks()
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    )
    await i18n.changeLanguage("zh-CN")
    mocks.getBooksPage.mockResolvedValue({
      items: [
        makeBook(1, "静谧书房：暖纸与排版札记"),
        makeBook(2, "雪线观测站"),
        makeBook(3, "山脊剖面"),
        makeBook(4, "晨昏分界"),
      ],
      total: 4,
    })
    mocks.getReadingStatistics.mockResolvedValue({
      totalDurationSeconds: 5400,
      longestStreakDays: 5,
      completedBooks: 2,
      days: {
        [`${new Date().getFullYear()}-01-01`]: 1800,
      },
    })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it("renders the continue reading hero card, recent reading shelf (including 0% and 100% entries), and overlay-scrollbar-free heatmap with styled tooltip", async () => {
    const user = userEvent.setup()
    const { onOpenReader, onOpenDetail } = renderHome()

    const continueCard = await screen.findByTestId("desktop-home-continue-card")
    expect(within(continueCard).getByText("64%")).toBeInTheDocument()

    await user.click(
      within(continueCard).getByRole("button", {
        name: i18n.t("home.continueReading"),
      }),
    )
    expect(onOpenReader).toHaveBeenCalledWith(
      expect.objectContaining({ id: 1, title: "静谧书房：暖纸与排版札记" }),
    )

    await user.click(
      within(continueCard).getByRole("button", {
        name: i18n.t("homeDeck.bookDetails"),
      }),
    )
    expect(onOpenDetail).toHaveBeenCalledWith(
      expect.objectContaining({ id: 1 }),
    )

    // All remaining lastRead books appear in Recent Reading (28%, 100% finished, and 0% opened)
    const recentSection = screen.getByTestId("desktop-home-recent-section")
    expect(
      within(recentSection).getByTestId("recent-book-card-2"),
    ).toBeInTheDocument()
    expect(
      within(recentSection).getByTestId("recent-book-card-3"),
    ).toBeInTheDocument()
    expect(
      within(recentSection).getByTestId("recent-book-card-4"),
    ).toBeInTheDocument()

    await user.click(within(recentSection).getByTestId("recent-book-card-3"))
    expect(onOpenReader).toHaveBeenCalledWith(
      expect.objectContaining({ id: 3, title: "山脊剖面" }),
    )

    // Heatmap uses hidden-scrollbar viewport class and renders statistics summary
    const statsSection = screen.getByTestId("desktop-home-stats-section")
    expect(within(statsSection).getByText("5天")).toBeInTheDocument()
    expect(within(statsSection).getByText("1.5小时")).toBeInTheDocument()
    expect(within(statsSection).getByText("2本")).toBeInTheDocument()
    expect(
      statsSection.querySelector(".myreader-overlay-viewport"),
    ).not.toBeNull()

    const jan1Cell = statsSection.querySelector(
      `[data-day="${new Date().getFullYear()}-01-01"]`,
    ) as HTMLElement | null
    expect(jan1Cell).not.toBeNull()
    expect(jan1Cell).not.toHaveAttribute("title")
    await user.hover(jan1Cell!)
    expect(await screen.findByRole("tooltip")).toHaveTextContent("30")
  })
})
