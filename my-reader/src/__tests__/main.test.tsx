import { fireEvent } from "@testing-library/react"
import { expect, it, vi } from "vitest"

vi.mock("react-dom/client", () => ({
  default: { createRoot: () => ({ render: vi.fn() }) },
}))
vi.mock("@tanstack/react-router", () => ({
  createRouter: vi.fn(),
  RouterProvider: vi.fn(),
}))
vi.mock("../components/AppThemeProvider", () => ({ AppThemeProvider: vi.fn() }))
vi.mock("../components/AppLanguageProvider", () => ({
  AppLanguageProvider: vi.fn(),
}))
vi.mock("../routeTree.gen", () => ({ routeTree: {} }))
vi.mock("../lib/pdfWorker", () => ({ ensurePdfJsWorker: async () => {} }))
vi.mock("../forward-console-to-log", () => ({
  installForwardConsoleToLog: vi.fn(),
}))
vi.mock("../stores/libraryUiStore", () => ({
  useLibraryUiStore: { getState: () => ({ hydrateActiveLibraryId: vi.fn() }) },
}))

it("keeps native context menus available for editing and copying a selection", async () => {
  document.body.innerHTML = `<div id="root">
    <p>Book title</p><input/><textarea></textarea>
    <div contenteditable="true"><em>Rename</em></div>
    <div class="select-text"><span>Excerpt</span></div>
  </div>`
  await import("../main")
  const title = document.querySelector("p")!
  expect(fireEvent.contextMenu(title)).toBe(false)
  for (const selector of ["input", "textarea", "em", "span"]) {
    expect(fireEvent.contextMenu(document.querySelector(selector)!)).toBe(true)
  }
  const range = document.createRange()
  range.selectNodeContents(title)
  const selection = window.getSelection()!
  selection.addRange(range)
  expect(fireEvent.contextMenu(title)).toBe(true)
  selection.removeAllRanges()
  expect(fireEvent.contextMenu(title)).toBe(false)
})
