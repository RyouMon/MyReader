import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { act, renderHook, waitFor } from "@testing-library/react-native"
import type { ReactNode } from "react"
import { autoCastBookCharacters } from "@/src/services/core/narration"
import { useCharacterAutoCast } from "./use-character-auto-cast"

jest.mock("@/src/services/core/narration", () => ({
  autoCastBookCharacters: jest.fn(),
}))

const library = {
  id: "lib-1",
  name: "Test Library",
  type: "myreader" as const,
  source: "local" as const,
  path: "/tmp/lib",
  bookCount: 1,
}

function createWrapper() {
  const client = new QueryClient({
    defaultOptions: { mutations: { retry: false } },
  })
  return function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={client}>{children}</QueryClientProvider>
  }
}

describe("useCharacterAutoCast", () => {
  beforeEach(() => {
    jest.clearAllMocks()
  })

  it("streams LLM progress, invokes onSuccess, and clears progress on finish", async () => {
    let emitProgress!: (kind: string, delta: string) => void
    let finishRequest!: (result: unknown) => void
    jest
      .mocked(autoCastBookCharacters)
      .mockImplementation((_lib, _req, onProgress) => {
        emitProgress = onProgress!
        return new Promise((resolve) => {
          finishRequest = resolve
        }) as never
      })

    const onSuccess = jest.fn()
    const { result } = renderHook(
      () => useCharacterAutoCast(library, 7, onSuccess),
      { wrapper: createWrapper() },
    )

    act(() => {
      result.current.autoCast.mutate({
        bookId: 7,
        language: "zh-CN",
        targets: [{ kind: "archetype", archetype: "youthMale" }],
      })
    })

    await waitFor(() => expect(autoCastBookCharacters).toHaveBeenCalledTimes(1))
    act(() => {
      emitProgress("content", "分配少年音色…")
    })
    expect(result.current.autoCastProgress).toContain("分配少年音色…")

    const updated = {
      bookId: 7,
      enabled: true,
      revision: 2,
      identityRevision: 1,
      characters: [],
      mergeSources: [],
    }
    await act(async () => {
      finishRequest(updated)
    })
    await waitFor(() => expect(onSuccess.mock.calls[0]?.[0]).toEqual(updated))
    expect(result.current.autoCastProgress).toBe("")
  })

  it("aborts an in-flight auto-cast when cancelAutoCast is called", async () => {
    let capturedSignal: AbortSignal | undefined
    jest
      .mocked(autoCastBookCharacters)
      .mockImplementation((_lib, _req, _onProgress, signal) => {
        capturedSignal = signal
        return new Promise(() => {}) as never
      })

    const { result } = renderHook(() => useCharacterAutoCast(library, 7), {
      wrapper: createWrapper(),
    })

    act(() => {
      result.current.autoCast.mutate({
        bookId: 7,
        language: "zh-CN",
        targets: [{ kind: "archetype", archetype: "adultFemale" }],
      })
    })
    await waitFor(() => expect(capturedSignal).toBeDefined())
    expect(capturedSignal?.aborted).toBe(false)

    act(() => {
      result.current.cancelAutoCast()
    })
    expect(capturedSignal?.aborted).toBe(true)
    expect(result.current.autoCastProgress).toBe("")
  })
})
