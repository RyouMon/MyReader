import { appendLlmProgress } from "@my-reader/tools/llm-progress"
import { useMutation } from "@tanstack/react-query"
import { useCallback, useEffect, useRef, useState } from "react"
import { api } from "@/lib/tauri-api"
import type {
  BookNarrationSettingsDto,
  NarrationAutoCastRequestDto,
} from "@/lib/tauri-specta"

export function useCharacterAutoCast(
  libraryId: string | null,
  bookId: number,
  onSuccess?: (settings: BookNarrationSettingsDto) => void | Promise<void>,
) {
  const [progress, setProgress] = useState({ libraryId, bookId, text: "" })
  const generation = useRef(0)
  const controller = useRef<AbortController | null>(null)
  useEffect(
    () => () => {
      generation.current += 1
      controller.current?.abort()
    },
    [libraryId, bookId],
  )
  const autoCast = useMutation({
    mutationFn: async (request: NarrationAutoCastRequestDto) => {
      const current = ++generation.current
      controller.current?.abort()
      const abort = new AbortController()
      controller.current = abort
      let output = { kind: "", text: "" }
      setProgress({ libraryId, bookId, text: "" })
      try {
        const result = await api.autoCastBookCharacters(
          libraryId!,
          request,
          (event) => {
            if (current !== generation.current) return
            output = appendLlmProgress(output, event)
            setProgress({ libraryId, bookId, text: output.text })
          },
          abort.signal,
        )
        if (abort.signal.aborted)
          throw new DOMException("Aborted", "AbortError")
        return result
      } finally {
        if (controller.current === abort) controller.current = null
        if (current === generation.current) {
          generation.current += 1
          setProgress({ libraryId, bookId, text: "" })
        }
      }
    },
    onSuccess,
  })
  const resetAutoCast = autoCast.reset
  const cancelAutoCast = useCallback(() => {
    generation.current += 1
    controller.current?.abort()
    resetAutoCast()
    setProgress({ libraryId, bookId, text: "" })
  }, [libraryId, bookId, resetAutoCast])
  return {
    autoCast,
    cancelAutoCast,
    autoCastProgress:
      progress.libraryId === libraryId && progress.bookId === bookId
        ? progress.text
        : "",
  }
}
