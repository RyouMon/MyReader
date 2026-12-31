import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { api } from "@/lib/tauri-api"
import type { LlmProfileInput, SaveLlmProviderInput } from "@/lib/tauri-specta"

const key = ["llm-settings"]
export function useLlmSettings() {
  const client = useQueryClient()
  const query = useQuery({ queryKey: key, queryFn: () => api.getLlmConfig() })
  const save = useMutation({
    mutationFn: (input: SaveLlmProviderInput) => api.saveLlmProvider(input),
    onSuccess: (data) => client.setQueryData(key, data),
  })
  const remove = useMutation({
    mutationFn: (id: string) => api.removeLlmProfile(id),
    onSuccess: (data) => client.setQueryData(key, data),
  })
  const select = useMutation({
    mutationFn: (id: string | null) => api.selectLlmProfile(id),
    onSuccess: (data) => client.setQueryData(key, data),
  })
  const models = useMutation({
    mutationFn: (input: LlmProfileInput) => api.listLlmModels(input),
  })
  const probe = useMutation({
    mutationFn: (input: LlmProfileInput) => api.probeLlmProfile(input),
  })
  const error =
    save.error ??
    remove.error ??
    select.error ??
    query.error ??
    models.error ??
    probe.error
  return { query, save, remove, select, models, probe, error }
}
