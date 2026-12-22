import { appendLlmProgress } from "@my-reader/tools/llm-progress"
import type { CastTarget } from "@my-reader/tools/narration-plan"
import type { Library } from "@my-reader/tools/types/library"
import { useMutation } from "@tanstack/react-query"
import { useCallback, useEffect, useRef, useState } from "react"
import {
  autoCastBookCharacters,
  type BookNarrationSettings,
  type NarrationVoice,
} from "@/src/services/core/narration"

export function useCharacterAutoCast(
  library: Library | null,
  bookId: number,
  onSuccess?: (settings: BookNarrationSettings) => void | Promise<void>,
) {
  const controller = useRef<AbortController | null>(null)
  const [autoCastProgress, setAutoCastProgress] = useState("")
  useEffect(
    () => () => {
      controller.current?.abort()
    },
    [library?.id, bookId],
  )
  const autoCast = useMutation({
    mutationFn: async (request: {
      bookId: number
      language: string
      targets: CastTarget<NarrationVoice>[]
    }) => {
      controller.current?.abort()
      const current = new AbortController()
      controller.current = current
      let output = { kind: "", text: "" }
      let active = true
      setAutoCastProgress("")
      try {
        const result = await autoCastBookCharacters(
          library!,
          request,
          (kind, delta) => {
            if (!active || current.signal.aborted) return
            output = appendLlmProgress(output, { kind, delta })
            setAutoCastProgress(output.text)
          },
          current.signal,
        )
        if (current.signal.aborted)
          throw Object.assign(new Error("Aborted"), { name: "AbortError" })
        return result
      } finally {
        active = false
        if (controller.current === current) {
          controller.current = null
          if (!current.signal.aborted) setAutoCastProgress("")
        }
      }
    },
    onSuccess,
  })
  const resetAutoCast = autoCast.reset
  const cancelAutoCast = useCallback(() => {
    controller.current?.abort()
    resetAutoCast()
    setAutoCastProgress("")
  }, [resetAutoCast])
  return { autoCast, autoCastProgress, cancelAutoCast }
}
