import {
  inferLlmProviderName,
  LLM_ENDPOINT_PRESETS,
} from "@my-reader/tools/llm-providers"
import { ProviderModels } from "./provider-models"
import { useEffect, useRef, useState } from "react"
import { Stack, useLocalSearchParams } from "expo-router"
import { useScreenHeader } from "@/src/navigation/hooks/use-screen-header"
import { randomUUID } from "expo-crypto"
import {
  closeModelDiscovery,
  openModelDiscovery,
} from "./model-discovery-session"
import { ProviderTextField } from "./provider-text-field"
import { useTranslation } from "react-i18next"
import { ActivityIndicator } from "react-native"
import {
  Button,
  FormSelect,
  Screen,
  SuggestionsOverlayHost,
} from "@/src/components"
import { useDismissModal } from "@/src/navigation/hooks/use-dismiss-modal"
import { useThemePalette } from "@/src/design/tokens"
import { useLlmSettings } from "@/src/domain/llm/use-llm-settings"
import { getLlmCredential } from "@/src/services/core/llm"
import type {
  LlmProviderSettings,
  LlmProfileInput,
} from "@/src/services/core/llm"
import { errorMessage } from "@/src/i18n/error-message"
import { Text, View } from "@/tw"
import { createSaveAction } from "@/src/navigation/toolbar-action-helpers"
import { useFormValidation } from "@/src/components/ui/use-form-validation"
import { llmFormErrors } from "./provider-validation"
import { ProviderConnectionFields } from "./provider-connection-fields"
import { useDeleteAction } from "@/src/navigation/hooks/use-delete-action"

const protocolTitles: Record<string, string> = {
  chatCompletions: "Chat Completions",
  responses: "Responses",
}
const protocolActions = Object.entries(protocolTitles).map(([id, title]) => ({
  id,
  title,
}))

const newModel = (model = "") => ({
  id: randomUUID(),
  model,

  contextWindow: 32768,
  maxOutputTokens: undefined as number | undefined,
})

const newProfile = (): LlmProviderSettings => ({
  id: "",
  name: "",
  protocol: "chatCompletions",
  endpoint: "https://api.openai.com/v1",
  models: [newModel()],
  hasCredential: false,
})

export default function LlmProviderFormScreen() {
  const { t } = useTranslation()
  const palette = useThemePalette()
  const { providerId } = useLocalSearchParams<{ providerId?: string }>()
  const { query, save, remove, models, probe, error } = useLlmSettings()
  const [draft, setDraft] = useState<LlmProviderSettings | null>(() =>
    providerId ? null : newProfile(),
  )
  const [credential, setCredential] = useState("")
  const clearCredential = !credential.trim()
  const [credentialError, setCredentialError] = useState<unknown>(null)
  const [testedInput, setTestedInput] = useState<string | null>(null)
  const [testModelId, setTestModelId] = useState<string | null>(null)
  const selectedTestModel = resolveTestModel(draft, testModelId)
  const inputIdentity = JSON.stringify([
    draft,
    selectedTestModel?.id,
    credential,
    clearCredential,
  ])
  const provider = query.data?.providers.find((item) => item.id === providerId)
  useEffect(() => {
    if (!provider || draft) return
    let active = true
    void getLlmCredential(provider.id)
      .then((value) => {
        if (!active) return
        setCredential(value ?? "")
        setDraft(provider)
      })
      .catch((cause: unknown) => {
        if (active) setCredentialError(cause)
      })
    return () => {
      active = false
    }
  }, [provider, draft])
  const missing = providerId && query.isSuccess && !provider
  const loadError = providerLoadError(error, credentialError, Boolean(missing))
  const input = currentProfileInput(
    draft,
    credential,
    clearCredential,
    selectedTestModel,
  )
  const errors = draft ? llmFormErrors(draft, t) : {}
  const validation = useFormValidation(errors)
  const dismissModal = useDismissModal("/settings/llm-providers")
  const busy = save.isPending || remove.isPending
  const deleteAction = useDeleteAction({
    name: draft?.name ?? "",
    disabled: busy,
    onDelete: () => {
      if (!draft?.id || busy) return
      remove.mutate(draft.id, {
        onSuccess: dismissModal,
      })
    },
  })
  const { options, toolbar } = useScreenHeader({
    title: t(providerId ? "llm.edit" : "llm.add"),
    close: { target: "/settings/llm-providers" },
    right: draft
      ? [
          ...(draft.id ? [deleteAction] : []),
          createSaveAction({
            label: t("llm.save"),
            color: palette.primary,
            loading: save.isPending,
            disabled: busy,
            onPress: () => {
              if (!validation.validate() || busy) return
              save.mutate(
                { provider: draft, credential, clearCredential },
                {
                  onSuccess: dismissModal,
                },
              )
            },
          }),
        ]
      : undefined,
  })
  return (
    <>
      <Stack.Screen options={options} />
      {toolbar}
      <SuggestionsOverlayHost testID="llm-suggestions-host">
        <Screen maxWidth={600}>
          {providerId && !draft && !loadError ? (
            <ActivityIndicator color={palette.primary} />
          ) : null}
          {loadError ? (
            <Text
              selectable
              accessibilityRole="alert"
              className="px-4 text-sm"
              style={{ color: palette.danger }}
            >
              {errorMessage(loadError)}
            </Text>
          ) : null}
          {draft && input ? (
            <View className="gap-3">
              <FormSelect
                label={t("llm.protocol")}
                value={protocolTitles[draft.protocol] ?? draft.protocol}
                actions={protocolActions.map((action) => ({
                  ...action,
                  state: action.id === draft.protocol ? "on" : "off",
                }))}
                onSelect={(protocol) => setDraft({ ...draft, protocol })}
              />
              <ProviderConnectionFields
                kind="llm"
                value={{ ...draft, credential }}
                endpointSuggestions={LLM_ENDPOINT_PRESETS.map((preset) => ({
                  label: preset.label,
                  value: preset.url,
                }))}
                endpointSuggestionsLabel={t("llm.endpoint")}
                alwaysShowSuggestions
                validation={validation}
                onChange={(connection) => {
                  setDraft({
                    ...draft,
                    name: connection.name,
                    endpoint: connection.endpoint,
                  })
                  setCredential(connection.credential)
                }}
              />
              <LlmModelList
                draft={draft}
                onChange={setDraft}
                models={models}
                input={input}
                validation={validation}
              />
              <LlmConnectionTest
                models={draft.models}
                selectedModel={selectedTestModel}
                onSelectModel={setTestModelId}
                busy={busy}
                probe={probe}
                tested={probe.isSuccess && testedInput === inputIdentity}
                onTest={() => {
                  if (!validation.validate()) return
                  probe.mutate(input, {
                    onSuccess: () => setTestedInput(inputIdentity),
                  })
                }}
              />
            </View>
          ) : null}
        </Screen>
      </SuggestionsOverlayHost>
    </>
  )
}

function LlmConnectionTest({
  models,
  selectedModel,
  onSelectModel,
  busy,
  probe,
  tested,
  onTest,
}: {
  models: LlmProviderSettings["models"]
  selectedModel?: LlmProviderSettings["models"][number]
  onSelectModel: (id: string) => void
  busy: boolean
  probe: ReturnType<typeof useLlmSettings>["probe"]
  tested: boolean
  onTest: () => void
}) {
  const { t } = useTranslation()
  const palette = useThemePalette()
  return (
    <>
      {models.length > 1 ? (
        <FormSelect
          label={t("llm.testModel")}
          value={selectedModel?.model || t("aiProviders.newModel")}
          actions={models.map((item) => ({
            id: item.id,
            title: item.model || t("aiProviders.newModel"),
            state: item.id === selectedModel?.id ? "on" : "off",
          }))}
          onSelect={onSelectModel}
        />
      ) : null}
      <View className="border-t pt-3" style={{ borderColor: palette.border }}>
        <Button
          title={t("llm.test")}
          variant="ghost"
          className="self-start"
          icon={{ ios: "network", android: "network-check" }}
          loading={probe.isPending}
          disabled={busy || probe.isPending}
          onPress={onTest}
        />
      </View>
      {tested ? (
        <Text
          accessibilityRole="text"
          className="px-4 text-sm"
          style={{ color: palette.textMuted }}
        >
          {t("llm.testPassed")}
        </Text>
      ) : null}
    </>
  )
}

function LlmModelList({
  draft,
  onChange,
  models,
  input,
  validation,
}: {
  draft: LlmProviderSettings
  onChange: (draft: LlmProviderSettings) => void
  models: ReturnType<typeof useLlmSettings>["models"]
  input: LlmProfileInput
  validation: ReturnType<typeof useFormValidation>
}) {
  const { t } = useTranslation()
  const [selected, setSelected] = useState<number | null>(null)
  const invalidDetails = draft.models.findIndex(
    (model) =>
      validation.field(`${model.id}.context`).error ||
      validation.field(`${model.id}.output`).error,
  )
  useEffect(() => {
    if (invalidDetails >= 0) setSelected(invalidDetails)
  }, [invalidDetails])
  const source = JSON.stringify([
    input.profile.id,
    input.profile.endpoint,
    input.profile.protocol,
    input.credential,
    input.clearCredential,
  ])
  const currentSource = useRef(source)
  const currentDraft = useRef(draft)
  const activeDiscoverySession = useRef<number | null>(null)
  useEffect(() => {
    currentSource.current = source
    currentDraft.current = draft
  }, [draft, source])
  useEffect(() => {
    if (activeDiscoverySession.current !== null) {
      closeModelDiscovery(activeDiscoverySession.current)
      activeDiscoverySession.current = null
    }
  }, [source])
  useEffect(
    () => () => {
      if (activeDiscoverySession.current !== null) {
        closeModelDiscovery(activeDiscoverySession.current)
        activeDiscoverySession.current = null
      }
    },
    [],
  )
  const patch = (
    index: number,
    changes: Partial<LlmProviderSettings["models"][number]>,
  ) => onChange(updateModel(draft, index, changes)!)
  const updateTokenLimit = (
    index: number,
    field: "contextWindow" | "maxOutputTokens",
    value: string,
  ) => {
    if (!/^\d*$/.test(value) || !Number.isSafeInteger(Number(value))) return
    patch(index, {
      [field]: value
        ? Number(value)
        : field === "contextWindow"
          ? 0
          : undefined,
    })
  }
  return (
    <View className="gap-3">
      <ProviderModels
        models={draft.models}
        validation={validation}
        selected={selected}
        onSelect={setSelected}
        onChange={patch}
        onAdd={() => {
          onChange({ ...draft, models: [...draft.models, newModel()] })
          setSelected(null)
        }}
        onRemove={(index) => {
          onChange({
            ...draft,
            models: draft.models.filter((_, i) => i !== index),
          })
          setSelected(null)
        }}
        actions={
          <Button
            variant="ghost"
            size="sm"
            title={t("providerEditor.fetchModels")}
            icon={{ ios: "arrow.clockwise", android: "refresh" }}
            loading={models.isPending}
            disabled={!draft.endpoint.trim() || models.isPending}
            onPress={() =>
              models.mutate(input, {
                onSuccess: (ids) => {
                  if (source !== currentSource.current) return
                  const latest = currentDraft.current
                  const inferredName = inferLlmProviderName(latest.endpoint)
                  if (!latest.name.trim() && inferredName) {
                    onChange({ ...latest, name: inferredName })
                  }
                  const sessionId = openModelDiscovery({
                    models: ids.map((id) => ({ id })),
                    existing: latest.models.map((model) => model.model),
                    onAdd: (chosen) => {
                      const current = currentDraft.current
                      onChange({
                        ...current,
                        models: [
                          ...current.models.filter((model) =>
                            model.model.trim(),
                          ),
                          ...chosen
                            .filter(
                              (id) =>
                                !current.models.some(
                                  (model) => model.model === id,
                                ),
                            )
                            .map(newModel),
                        ],
                      })
                      setSelected(null)
                    },
                    onClose: () => {
                      if (activeDiscoverySession.current === sessionId) {
                        activeDiscoverySession.current = null
                      }
                    },
                  })
                  activeDiscoverySession.current = sessionId
                },
              })
            }
          />
        }
      >
        {(index) => (
          <View className="flex-row gap-2">
            <View className="min-w-0 flex-1">
              <ProviderTextField
                label={t("llm.context")}
                required
                {...validation.field(`${draft.models[index]!.id}.context`)}
                inputMode="numeric"
                keyboardType="number-pad"
                value={
                  draft.models[index]!.contextWindow
                    ? String(draft.models[index]!.contextWindow)
                    : ""
                }
                onChangeText={(value) =>
                  updateTokenLimit(index, "contextWindow", value)
                }
              />
            </View>
            <View className="min-w-0 flex-1">
              <ProviderTextField
                label={t("providerEditor.maxOutput")}
                {...validation.field(`${draft.models[index]!.id}.output`)}
                inputMode="numeric"
                keyboardType="number-pad"
                value={draft.models[index]!.maxOutputTokens?.toString() ?? ""}
                placeholder={t("providerEditor.automatic")}
                onChangeText={(value) =>
                  updateTokenLimit(index, "maxOutputTokens", value)
                }
              />
            </View>
          </View>
        )}
      </ProviderModels>
    </View>
  )
}

function resolveTestModel(
  draft: LlmProviderSettings | null,
  testModelId: string | null,
) {
  return draft?.models.find((m) => m.id === testModelId) ?? draft?.models[0]
}

function updateModel(
  provider: LlmProviderSettings | null,
  selected: number,
  patch: Partial<LlmProviderSettings["models"][number]>,
) {
  if (!provider) return null
  return {
    ...provider,
    models: provider.models.map((model, index) =>
      index === selected ? { ...model, ...patch } : model,
    ),
  }
}

function currentProfileInput(
  draft: LlmProviderSettings | null,
  credential: string,
  clearCredential: boolean,
  selectedModel?: LlmProviderSettings["models"][number],
): LlmProfileInput | null {
  if (!draft) return null
  const model = selectedModel ?? draft.models[0]
  return {
    profile: {
      ...draft,
      model: model?.model ?? "",
      contextWindow: model?.contextWindow ?? 32768,
      maxOutputTokens: model?.maxOutputTokens,
      revision: 0,
    },
    credential,
    clearCredential,
  }
}

function providerLoadError(
  error: unknown,
  credentialError: unknown,
  missing: boolean,
) {
  return (
    error ??
    credentialError ??
    (missing ? new Error("LLM_PROFILE_NOT_FOUND") : null)
  )
}
