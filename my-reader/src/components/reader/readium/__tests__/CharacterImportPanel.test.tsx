import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { api } from "@/lib/tauri-api"
import type {
  BookCharacterDto,
  BookCharacterDto_Serialize,
  LlmStreamEventDto,
} from "@/lib/tauri-specta"
import { CharacterImportPanel } from "../CharacterImportPanel"

vi.mock("@tauri-apps/api/event", () => ({
  listen: vi.fn().mockResolvedValue(() => {}),
}))

vi.mock("@/lib/tauri-api", () => ({
  api: {
    getBookNarration: vi.fn().mockResolvedValue({}),
    draftBookCharacters: vi.fn(),
  },
}))
vi.mock("react-i18next", async (original) => ({
  ...(await original<typeof import("react-i18next")>()),
  useTranslation: () => ({ t: (key: string) => key }),
}))
beforeEach(() => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  )
})
afterEach(() => vi.unstubAllGlobals())

async function mount(onImport: (characters: BookCharacterDto[]) => void) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <CharacterImportPanel
        book={{
          libraryId: "library",
          bookId: 1,
          title: "Book",
          authors: [],
          language: "zh",
        }}
        mode="book"
        findIntroductions={async () => [
          {
            id: "cast.xhtml",
            title: "人物介绍",
            text: "林岚：旅人。",
            locator: {
              href: "cast.xhtml",
              type: "application/xhtml+xml",
              locations: {},
            },
          },
        ]}
        saving={false}
        onImport={onImport}
      />
    </QueryClientProvider>,
  )
  await screen.findByRole("checkbox", { name: "人物介绍" })
  fireEvent.click(screen.getByRole("button", { name: "narration.extract" }))
}

it("replaces the waiting label with live text, then shows only validated candidates", async () => {
  let emit!: (event: LlmStreamEventDto) => void
  let finish!: (characters: BookCharacterDto_Serialize[]) => void
  vi.mocked(api.draftBookCharacters).mockImplementationOnce(
    (_library, _request, progress) => {
      emit = progress!
      return new Promise((resolve) => {
        finish = resolve
      })
    },
  )
  const onImport = vi.fn()
  await mount(onImport)
  await screen.findByRole("status", { name: "narration.extracting" })
  act(() => emit({ kind: "reasoning", delta: "核对人物介绍\n正在整理林岚" }))
  expect(screen.getByText("核对人物介绍 正在整理林岚")).toBeVisible()
  expect(
    screen.queryByRole("button", { name: "narration.importSelected" }),
  ).not.toBeInTheDocument()
  expect(onImport).not.toHaveBeenCalled()
  await act(async () =>
    finish([
      {
        id: "",
        name: "林岚",
        nicknames: [],
        description: "旅人",
        source: null,
        voice: null,
        instructions: "",
      },
    ]),
  )
  await screen.findByRole("button", { name: "narration.importSelected" })
  await waitFor(() =>
    expect(screen.queryByRole("status")).not.toBeInTheDocument(),
  )
  expect(screen.getByText("林岚")).toBeVisible()
  expect(onImport).not.toHaveBeenCalled()
})

it("requires an explicit selection when every candidate already exists", async () => {
  const candidate: BookCharacterDto_Serialize = {
    id: "stable-id",
    name: "林岚",
    nicknames: [],
    description: "旅人",
    source: null,
    voice: null,
    instructions: "",
  }
  vi.mocked(api.draftBookCharacters).mockResolvedValueOnce([candidate])
  const onImport = vi.fn()
  await mount(onImport)
  const importButton = await screen.findByRole("button", {
    name: "narration.importSelected",
  })
  const checkbox = screen.getByRole("checkbox", {
    name: "narration.replaceCharacter",
  })
  expect(importButton).toBeDisabled()
  expect(checkbox).not.toBeChecked()
  fireEvent.click(checkbox)
  expect(importButton).toBeEnabled()
  expect(screen.getByText("narration.willReplace")).toBeVisible()
  fireEvent.click(checkbox)
  expect(importButton).toBeDisabled()
  expect(screen.getByText("narration.alreadyExists")).toBeVisible()
  fireEvent.click(checkbox)
  fireEvent.click(importButton)
  expect(onImport).toHaveBeenCalledExactlyOnceWith([candidate])
})

it("selects every candidate including existing names and can clear the selection", async () => {
  const candidates = ["", "existing"].map((id, index) => ({
    id,
    name: `Character ${index}`,
    nicknames: [],
    description: "",
    source: null,
    voice: null,
    instructions: "",
  }))
  vi.mocked(api.draftBookCharacters).mockResolvedValueOnce(candidates)
  const onImport = vi.fn()
  await mount(onImport)
  fireEvent.click(
    await screen.findByRole("button", { name: "common.selectAll" }),
  )
  expect(
    screen
      .getAllByRole("checkbox")
      .every((checkbox) => checkbox.getAttribute("data-state") === "checked"),
  ).toBe(true)
  expect(screen.getByText("narration.willReplace")).toBeVisible()
  fireEvent.click(screen.getByRole("button", { name: "common.deselectAll" }))
  expect(
    screen.getByRole("button", { name: "narration.importSelected" }),
  ).toBeDisabled()
  expect(screen.getByText("narration.alreadyExists")).toBeVisible()
  fireEvent.click(screen.getByRole("button", { name: "common.selectAll" }))
  fireEvent.click(
    screen.getByRole("button", { name: "narration.importSelected" }),
  )
  expect(onImport).toHaveBeenCalledWith(candidates)
})

it("cancels extracting without accepting its result and retains the passage selection for retry", async () => {
  let finish!: (value: BookCharacterDto_Serialize[]) => void
  let signal!: AbortSignal
  vi.mocked(api.draftBookCharacters).mockImplementationOnce(
    (_library, _request, _progress, abort) => {
      signal = abort!
      return new Promise((resolve) => {
        finish = resolve
      })
    },
  )
  const onImport = vi.fn()
  await mount(onImport)
  fireEvent.click(await screen.findByRole("button", { name: "common.cancel" }))
  expect(signal.aborted).toBe(true)
  expect(screen.getByRole("checkbox", { name: "人物介绍" })).toBeChecked()
  expect(
    screen.getByRole("button", { name: "narration.extract" }),
  ).toBeEnabled()
  await act(async () => finish([]))
  expect(
    screen.queryByRole("button", { name: "narration.importSelected" }),
  ).not.toBeInTheDocument()
  expect(screen.queryByRole("status")).not.toBeInTheDocument()
  expect(onImport).not.toHaveBeenCalled()
})
