import "@/i18n"
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import type { ReaderChromeShellProps } from "@/components/reader/shared/ReaderChromeShell"
import { useAppUiStore } from "@/stores/appUiStore"
import { ReadiumPdfReader } from "../ReadiumPdfReader"

const { getDocument } = vi.hoisted(() => ({ getDocument: vi.fn() }))
vi.mock("pdfjs-dist", () => ({ getDocument }))
vi.mock("@/lib/pdfWorker", () => ({ ensurePdfJsWorker: vi.fn() }))
vi.mock("@/components/AppThemeProvider", () => ({
  useTheme: () => ({ resolvedTheme: "light" }),
}))
vi.mock("@/hooks/reader/useReaderBookmarks", () => ({
  useReaderBookmarks: () => ({ bookmarks: [] }),
}))
vi.mock("@/hooks/reader/useReaderNavigationHistory", () => ({
  useReaderNavigationHistory: () => ({
    jump: vi.fn(),
    dismissRemoteHint: vi.fn(),
  }),
}))
vi.mock("@/hooks/reader/useLocatorProgressSync", () => ({
  useLocatorProgressSync: vi.fn(),
}))
vi.mock("@/components/reader/shared/ReaderChromeShell", () => ({
  ReaderChromeShell: ({
    main,
    topBar,
    bottomStatusBar,
  }: ReaderChromeShellProps) => (
    <>
      <h1>{topBar.chapterTitle}</h1>
      {topBar.rightActionsStart}
      {main}
      {bottomStatusBar}
    </>
  ),
}))

const previousLayout = useAppUiStore.getState().fixedLayout
const props = {
  bookTitle: "PDF",
  fileUrl: "book.pdf",
  initialSavedLocator: null,
  libraryId: null,
  bookId: 1,
  format: "pdf",
  progressSyncEnabled: false,
}
const originalScroll = HTMLElement.prototype.scrollIntoView

beforeEach(() => {
  useAppUiStore.setState({
    fixedLayout: { ...previousLayout, navigationMode: "vertical" },
  })
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  )
  HTMLElement.prototype.scrollIntoView = vi.fn()
})

afterEach(() => {
  cleanup()
  useAppUiStore.setState({ fixedLayout: previousLayout })
  HTMLElement.prototype.scrollIntoView = originalScroll
  vi.unstubAllGlobals()
})

function openBook(getOutline: () => Promise<unknown[]>) {
  const destroy = vi.fn()
  const pdf = {
    numPages: 6,
    loadingTask: { destroy },
    getOutline,
    getDestination: async () => [{ num: 12 }],
    getPageIndex: async () => 2,
  }
  getDocument.mockReturnValue({ promise: Promise.resolve(pdf) })
  return { ...render(<ReadiumPdfReader {...props} />), destroy }
}

it("uses zero-based and named PDF destinations for nested chapters and keyboard navigation", async () => {
  const { destroy, unmount } = openBook(async () => [
    {
      title: " Preface ",
      dest: [0],
      items: [{ title: "Chapter A", dest: "intro" }],
    },
    { title: "Appendix", dest: [5] },
  ])
  expect(
    await screen.findByRole("heading", { name: "Preface" }),
  ).toBeInTheDocument()
  const slider = screen.getByRole("slider")
  fireEvent.keyDown(slider, { key: "ArrowRight" })
  fireEvent.keyDown(slider, { key: "ArrowUp" })
  expect(screen.getByRole("heading")).toHaveTextContent("Chapter A")
  fireEvent.keyDown(slider, { key: "End" })
  expect(screen.getByRole("heading")).toHaveTextContent("Appendix")
  fireEvent.keyDown(slider, { key: "ArrowDown" })
  expect(screen.getByRole("heading")).toHaveTextContent("Chapter A")
  fireEvent.keyDown(slider, { key: "Home" })
  expect(screen.getByRole("heading")).toHaveTextContent("Preface")
  unmount()
  expect(destroy).toHaveBeenCalledOnce()
})

it("keeps vertical zoom anchored to the viewport center or the wheel pointer, including with no outline", async () => {
  const { container } = openBook(async () => [])
  await waitFor(() => expect(container.querySelector("canvas")).not.toBeNull())
  const canvas = container.querySelector("canvas")!
  const viewport = canvas.parentElement!.parentElement!
  canvas.style.width = "400px"
  canvas.style.height = "600px"
  viewport.scrollTop = 100
  viewport.scrollLeft = 40
  Object.defineProperties(viewport, {
    clientWidth: { value: 200 },
    clientHeight: { value: 300 },
  })
  const reset = screen.getByRole("button", { name: "Reset zoom" })
  fireEvent.keyDown(window, { key: "+" })
  expect(reset).toBeDisabled()
  fireEvent.keyDown(window, { key: "=", metaKey: true })
  expect(reset).toHaveTextContent("125%")
  expect(viewport.scrollTop).toBeCloseTo(162.5)
  expect(viewport.scrollLeft).toBeCloseTo(75)
  fireEvent.keyDown(window, { key: "-", ctrlKey: true })
  expect(reset).toBeDisabled()
  expect(viewport.scrollTop).toBeCloseTo(100)
  expect(fireEvent.wheel(canvas, { deltaY: -80 })).toBe(true)
  expect(
    fireEvent.wheel(canvas, {
      ctrlKey: true,
      deltaY: -80,
      clientX: 25,
      clientY: 30,
    }),
  ).toBe(false)
  const factor = parseFloat(canvas.style.width) / 400
  expect(factor).toBeGreaterThan(1)
  expect(viewport.scrollLeft).toBeCloseTo((40 + 25) * factor - 25)
  expect(viewport.scrollTop).toBeCloseTo((100 + 30) * factor - 30)
  fireEvent.keyDown(window, { key: "0", metaKey: true })
  expect(reset).toBeDisabled()
  expect(parseFloat(canvas.style.height)).toBeCloseTo(600)
})
