import {
  TTS_PROVIDER_KINDS,
  ttsDefaultEndpoint,
  ttsEndpointSuggestions,
  ttsProviderMeta,
} from "@my-reader/tools/tts-providers"
import { ttsUsageMessage } from "@my-reader/tools/tts-selection-usage"
import { ttsVoiceLabel } from "@my-reader/tools/tts-voice-names"
import { Loader2 } from "lucide-react"
import {
  type CSSProperties,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react"
import { useTranslation } from "react-i18next"
import { AddPanelButton } from "@/components/common/AddPanelButton"
import { AppRow } from "@/components/common/AppRow"
import {
  FlowDialogChoice,
  FlowDialogContent,
  FlowDialogHeader,
} from "@/components/common/FlowDialog"
import { FormPasswordField } from "@/components/common/FormPasswordField"
import { FormScrollArea } from "@/components/common/FormScrollArea"
import { FormSelect, FormSelectItem } from "@/components/common/FormSelect"
import { FormSlider } from "@/components/common/FormSlider"
import { FormSuggestionField } from "@/components/common/FormSuggestionField"
import { FormSwitch } from "@/components/common/FormSwitch"
import { FormTextField } from "@/components/common/FormTextField"
import { GroupList, GroupListItem } from "@/components/common/GroupList"
import { RowActions } from "@/components/common/RowActions"
import { SaveButton } from "@/components/common/SaveButton"
import { SectionHeader } from "@/components/common/SectionHeader"
import { StatusNotice } from "@/components/common/StatusNotice"
import { TtsPreviewButton } from "@/components/common/TtsPreviewButton"
import { VoiceSelect } from "@/components/common/VoiceSelect"
import { TtsArchetypeVoices } from "@/components/settings/TtsArchetypeVoices"
import {
  TtsProviderModels,
  TtsTestModelSelect,
} from "@/components/settings/TtsProviderModels"
import { Dialog, DialogFooter } from "@/components/ui/dialog"
import { FieldGroup } from "@/components/ui/field"
import { Separator } from "@/components/ui/separator"
import { TTS_PITCH_RANGE, TTS_SPEED_RANGE } from "@/constants/tts"
import { useFormValidation } from "@/hooks/useFormValidation"
import { useProviderCredential } from "@/hooks/useProviderCredential"
import { useProviderTtsVoices } from "@/hooks/useQwenTts"
import { useTtsPreviewPlayer } from "@/hooks/useTtsPreviewPlayer"
import {
  TtsRemovalContext,
  useTtsRemovalConfirmation,
} from "@/hooks/useTtsRemovalConfirmation"
import { errorMessage } from "@/lib/error-presentation"
import { api } from "@/lib/tauri-api"
import type {
  TtsConfigDto,
  TtsPlaybackPreferencesDto,
  TtsProviderDto,
  TtsProviderKindDto,
} from "@/lib/tauri-specta"
import { notifyTtsConfigChanged } from "@/lib/tts/events"
import {
  newTtsProviderDraft,
  type TtsProviderDraft,
  modelVoices as usesModelVoices,
} from "@/lib/tts-provider-draft"

type ProfileDraft = TtsProviderDraft

const SETTINGS_EVENT_SOURCE = "settings-speech"
const DEFAULT_VOICE_LANGUAGE = "und"
const AUTOMATIC_VOICE_VALUE = "__automatic__"
const PREVIEW_LANGUAGE = "en"

function systemVoiceId(voice: SpeechSynthesisVoice): string {
  return voice.voiceURI || voice.name
}

function providerKindLabel(
  kind: TtsProviderKindDto,
  t: (key: string) => string,
): string {
  if (kind === "openAiCompatible") return t("settings.speech.openAiCompatible")
  if (kind === "volcengine") return t("ttsProviders.volcengine")
  return ttsProviderMeta(kind).defaultName
}

function profileDraft(provider: TtsProviderDto): ProfileDraft {
  return { ...provider, credential: "", clearCredential: false }
}

type TtsProviderManagerProps = {
  config: TtsConfigDto
  onConfigChange: (config: TtsConfigDto) => void | Promise<void>
  themeStyle?: CSSProperties
}

function finitePreference(
  value: number | null | undefined,
  fallback: number,
): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback
}

function useSystemSpeechVoices(enabled = true): SpeechSynthesisVoice[] {
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([])

  useEffect(() => {
    if (!enabled || typeof window === "undefined" || !window.speechSynthesis) {
      setVoices([])
      return
    }
    const updateVoices = () => setVoices(window.speechSynthesis.getVoices())
    updateVoices()
    window.speechSynthesis.addEventListener("voiceschanged", updateVoices)
    return () => {
      window.speechSynthesis.removeEventListener("voiceschanged", updateVoices)
    }
  }, [enabled])

  return voices
}

export default function SpeechSection() {
  const { t, i18n } = useTranslation()
  const previewLanguage =
    i18n?.resolvedLanguage || i18n?.language || PREVIEW_LANGUAGE
  const [config, setConfig] = useState<TtsConfigDto | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const systemVoices = useSystemSpeechVoices()
  const selectedEngine = config?.defaultEngine
  const selectedProfile =
    selectedEngine?.kind === "provider"
      ? config?.profiles.find(
          (profile) => profile.id === selectedEngine.profileId,
        )
      : undefined
  const providerVoices = useProviderTtsVoices(selectedProfile)
  const selectedDefaultVoiceId = configuredVoiceId(
    config,
    selectedEngine,
    providerVoices[0]?.id,
  )
  const { preview, previewing, previewVoiceId, stopPreview } =
    useTtsPreviewPlayer({
      config,
      engineId:
        selectedEngine?.kind === "provider"
          ? selectedEngine.profileId
          : "system",
      voiceId: selectedDefaultVoiceId,
      systemVoices,
      language: previewLanguage,
      onError: setError,
    })

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    void api
      .getTtsConfig()
      .then((next) => {
        if (!cancelled) setConfig(next)
      })
      .catch((loadError: unknown) => {
        if (!cancelled) setError(errorMessage(loadError))
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [])

  const applyConfig = async (next: TtsConfigDto) => {
    setConfig(next)
    await notifyTtsConfigChanged(SETTINGS_EVENT_SOURCE)
  }

  const selectEngine = async (profileId?: string) => {
    stopPreview()
    setSaving(true)
    setError(null)
    try {
      await applyConfig(
        await api.setTtsDefaultEngine(
          profileId ? { kind: "provider", profileId } : { kind: "system" },
        ),
      )
    } catch (saveError: unknown) {
      setError(errorMessage(saveError))
    } finally {
      setSaving(false)
    }
  }

  const selectVoice = async (voiceId: string) => {
    if (!config) return
    stopPreview()
    setSaving(true)
    setError(null)
    const voice = voiceId
      ? config.defaultEngine.kind === "provider"
        ? {
            engine: "provider" as const,
            profileId: config.defaultEngine.profileId,
            voiceId,
          }
        : { engine: "system" as const, voiceId }
      : null
    try {
      await applyConfig(
        await api.setTtsVoiceForLanguage(DEFAULT_VOICE_LANGUAGE, voice),
      )
    } catch (saveError: unknown) {
      setError(errorMessage(saveError))
    } finally {
      setSaving(false)
    }
  }

  const updatePlayback = async (patch: Partial<TtsPlaybackPreferencesDto>) => {
    if (!config) return
    const playback = { ...config.playback, ...patch }
    setConfig({ ...config, playback })
    setError(null)
    try {
      await applyConfig(await api.setTtsPlaybackPreferences(playback))
    } catch (saveError: unknown) {
      setError(errorMessage(saveError))
    }
  }

  if (loading) {
    return (
      <div className="grid h-full place-items-center" role="status">
        <Loader2 className="size-5 animate-spin text-muted-foreground" />
      </div>
    )
  }

  return (
    <div className="flex h-full flex-col">
      <div className="shrink-0 border-b border-border px-7 py-5 pb-4">
        <h1 className="text-xl font-semibold">{t("ttsSettings.defaults")}</h1>
      </div>

      <FormScrollArea className="flex-1 px-7 py-5">
        {error ? (
          <p className="select-text whitespace-pre-wrap break-words mb-4 rounded-md border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
            {error}
          </p>
        ) : null}
        {config ? (
          <FieldGroup className="gap-5">
            <div className="flex items-center justify-between gap-5 py-2">
              <p className="text-sm leading-6 text-foreground">
                {t("settings.speech.previewText")}
              </p>
              <TtsPreviewButton
                previewing={previewing}
                variant="default"
                className="shrink-0"
                disabled={saving}
                onClick={() => (previewing ? stopPreview() : void preview())}
              />
            </div>
            <DefaultEngineSettings
              config={config}
              saving={saving}
              selectedDefaultVoiceId={selectedDefaultVoiceId}
              systemVoices={systemVoices}
              providerVoices={providerVoices}
              previewLanguage={previewLanguage}
              selectEngine={selectEngine}
              selectVoice={selectVoice}
              preview={preview}
              previewVoiceId={previewVoiceId}
              stopPreview={stopPreview}
            />
            <FormSlider
              {...TTS_SPEED_RANGE}
              value={finitePreference(config.playback.speed, 1)}
              onCommit={(speed) => void updatePlayback({ speed })}
              disabled={saving}
              id="tts-default-speed"
              label={t("settings.speech.defaultSpeed")}
              formatValue={(value) => `${value.toFixed(1)}×`}
            />
            <FormSlider
              {...TTS_PITCH_RANGE}
              value={finitePreference(config.playback.pitch, 1)}
              onCommit={(pitch) => void updatePlayback({ pitch })}
              disabled={saving}
              id="tts-default-pitch"
              label={t("settings.speech.defaultPitch")}
              formatValue={(value) => value.toFixed(1)}
            />
            <Separator />
            <FormSwitch
              align="between"
              id="tts-skip-page-breaks"
              label={t("settings.speech.skipPageBreaks")}
              description={t("settings.speech.skipPageBreaksDescription")}
              checked={config.playback.skipPageBreaks}
              onCheckedChange={(checked) =>
                void updatePlayback({ skipPageBreaks: checked })
              }
            />
            <FormSwitch
              align="between"
              id="tts-skip-footnotes"
              label={t("settings.speech.skipFootnotes")}
              description={t("settings.speech.skipFootnotesDescription")}
              checked={config.playback.skipFootnotes}
              onCheckedChange={(checked) =>
                void updatePlayback({ skipFootnotes: checked })
              }
            />
            <Separator />
            <TtsArchetypeVoices
              config={config}
              saving={saving}
              systemVoices={systemVoices}
              previewLanguage={previewLanguage}
              onConfigChange={applyConfig}
              onError={setError}
            />
          </FieldGroup>
        ) : null}
      </FormScrollArea>
    </div>
  )
}

export function TtsProvidersSection() {
  const { t } = useTranslation()
  const [config, setConfig] = useState<TtsConfigDto | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    let active = true
    void api
      .getTtsConfig()
      .then((next) => {
        if (active) setConfig(next)
      })
      .catch((error: unknown) => {
        if (active) setError(errorMessage(error))
      })
    return () => {
      active = false
    }
  }, [])
  return (
    <section aria-label={t("ttsSettings.providers")}>
      <SectionHeader
        title={t("ttsSettings.providers")}
        description={t("aiProviders.ttsDescription")}
      />
      <div>
        {error ? <StatusNotice tone="error">{error}</StatusNotice> : null}
        {config ? (
          <TtsProviderManager
            config={config}
            onConfigChange={async (next) => {
              setConfig(next)
              await notifyTtsConfigChanged(SETTINGS_EVENT_SOURCE)
            }}
          />
        ) : !error ? (
          <Loader2 className="size-5 animate-spin" role="status" />
        ) : null}
      </div>
    </section>
  )
}

export function TtsProviderManager({
  config,
  onConfigChange,
  themeStyle,
}: TtsProviderManagerProps) {
  const { t } = useTranslation()
  const removal = useTtsRemovalConfirmation()
  const [draft, setDraft] = useState<ProfileDraft | null>(null)
  const [providerDialogOpen, setProviderDialogOpen] = useState(false)
  const [providerError, setProviderError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const loadCredential = useCallback((credential: string) => {
    setDraft((current) =>
      current
        ? { ...current, credential, clearCredential: !credential.trim() }
        : null,
    )
  }, [])
  const storedCredential = useProviderCredential(
    "tts",
    draft?.id,
    loadCredential,
  )

  const saveProfile = async () => {
    if (!draft) return
    const voices = draft.voices.map((voice) => voice.trim()).filter(Boolean)
    const models = draft.models.map((model) => ({
      ...model,
      model: model.model.trim(),
      voices: model.voices.map((voice) => voice.trim()).filter(Boolean),
    }))
    if (
      !draft.name.trim() ||
      !draft.endpoint.trim() ||
      !models.length ||
      new Set(models.map((model) => model.model)).size !== models.length ||
      models.some(
        (model) =>
          !model.model ||
          !(usesModelVoices(draft) ? model.voices : voices).length,
      )
    ) {
      setProviderError(t("settings.speech.validationRequired"))
      return
    }
    setSaving(true)
    setProviderError(null)
    const input = {
      provider: {
        id: draft.id,
        name: draft.name,
        kind: draft.kind,
        endpoint: draft.endpoint,
        voices: usesModelVoices(draft) ? [] : voices,
        voiceNames: draft.voiceNames,

        modelScopedVoices: usesModelVoices(draft),
        models,
        hasCredential: draft.hasCredential,
      },
      credential: draft.credential.trim() || null,
      clearCredential: draft.clearCredential,
    }
    try {
      if (!(await removal.confirm(draft))) return
      await onConfigChange(await api.saveTtsProvider(input))
      setDraft(null)
      setProviderDialogOpen(false)
    } catch (saveError: unknown) {
      setProviderError(errorMessage(saveError))
    } finally {
      setSaving(false)
    }
  }

  const openAddProvider = () => {
    removal.reset()
    setDraft(null)
    setProviderError(null)
    setProviderDialogOpen(true)
  }

  const openEditProvider = (profile: TtsProviderDto) => {
    removal.reset()
    setDraft(profileDraft(profile))
    setProviderError(null)
    setProviderDialogOpen(true)
  }

  const handleProviderDialogOpenChange = (open: boolean) => {
    setProviderDialogOpen(open)
    if (!open) {
      removal.reset()
      setDraft(null)
      setProviderError(null)
    }
  }

  const removeProfile = async (profileId: string) => {
    setSaving(true)
    try {
      await onConfigChange(await api.removeTtsProfile(profileId))
      setDraft((current) => (current?.id === profileId ? null : current))
    } finally {
      setSaving(false)
    }
  }

  return (
    <TtsRemovalContext.Provider value={removal.confirm}>
      <div data-slot="tts-provider-manager" style={themeStyle}>
        {config.providers.length ? (
          <GroupList>
            {config.providers.map((profile) => (
              <GroupListItem key={profile.id}>
                <AppRow
                  head={
                    <div
                      aria-hidden="true"
                      className="flex size-8 select-none items-center justify-center rounded-md bg-accent text-xs font-semibold tracking-tight text-accent-foreground"
                    >
                      {ttsProviderMeta(profile.kind).monogram}
                    </div>
                  }
                  body={profile.name}
                  detail={`${providerKindLabel(profile.kind, t)} · ${profile.endpoint}`}
                  actions={
                    <RowActions
                      name={profile.name}
                      disabled={saving}
                      onEdit={() => openEditProvider(profile)}
                      getDeleteDescription={async () =>
                        ttsUsageMessage(
                          await api.getTtsChangeUsage(profile.id, []),
                          t,
                        )
                      }
                      onDelete={() => removeProfile(profile.id)}
                    />
                  }
                />
              </GroupListItem>
            ))}
          </GroupList>
        ) : null}
        <div className="mt-3 overflow-hidden rounded-lg border border-dashed border-border">
          <AddPanelButton
            label={t("settings.speech.addProvider")}
            disabled={saving}
            onClick={openAddProvider}
          />
        </div>

        <ProviderDialog
          open={providerDialogOpen}
          draft={draft}
          error={providerError || storedCredential.error}
          loading={storedCredential.loading}
          saving={saving}
          onOpenChange={handleProviderDialogOpenChange}
          onChooseKind={(kind) =>
            setDraft(
              newTtsProviderDraft(
                kind,
                kind === "volcengine"
                  ? t("ttsProviders.volcengine")
                  : undefined,
              ),
            )
          }
          onBack={() => {
            setDraft(null)
            setProviderError(null)
          }}
          onChange={setDraft}
          onSave={() => void saveProfile()}
          themeStyle={themeStyle}
        />
      </div>
      {removal.dialog}
    </TtsRemovalContext.Provider>
  )
}

function ProviderDialog({
  open,
  draft,
  error,
  saving,
  onOpenChange,
  onChooseKind,
  loading,
  onBack,
  onChange,
  onSave,
  themeStyle,
}: {
  open: boolean
  draft: ProfileDraft | null
  error: string | null
  saving: boolean
  onOpenChange: (open: boolean) => void
  onChooseKind: (kind: TtsProviderKindDto) => void
  loading: boolean
  onBack: () => void
  onChange: (draft: ProfileDraft) => void
  onSave: () => void
  themeStyle?: CSSProperties
}) {
  const { t } = useTranslation()
  const choosingType = draft === null
  const editing = Boolean(draft?.id)
  const { title, description } = useProviderDialogCopy(draft)

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <FlowDialogContent
        aria-describedby={undefined}
        style={themeStyle}
        className="sm:max-w-2xl"
      >
        <FlowDialogHeader
          title={title}
          description={description}
          onBack={!choosingType && !editing ? onBack : undefined}
          backLabel={t("common.back")}
          closeLabel={t("common.close")}
          showCloseButton
        />

        <div className="min-h-0">
          {choosingType ? (
            <div className="grid h-full content-start gap-3 overflow-y-auto px-6 py-5">
              {TTS_PROVIDER_KINDS.map((kind) => (
                <FlowDialogChoice
                  key={kind}
                  monogram={ttsProviderMeta(kind).monogram}
                  title={
                    kind === "openAiCompatible"
                      ? t("settings.speech.addOpenAi")
                      : providerKindLabel(kind, t)
                  }
                  onClick={() => onChooseKind(kind)}
                />
              ))}
              {error ? <StatusNotice tone="error">{error}</StatusNotice> : null}
            </div>
          ) : loading ? (
            <div className="px-6 py-5">
              {error ? (
                <StatusNotice tone="error">{error}</StatusNotice>
              ) : (
                <Loader2 className="size-5 animate-spin" role="status" />
              )}
            </div>
          ) : (
            <ProfileEditor
              draft={draft}
              themeStyle={themeStyle}
              error={error}
              saving={saving}
              onChange={onChange}
              onSave={onSave}
            />
          )}
        </div>
      </FlowDialogContent>
    </Dialog>
  )
}

function ProfileEditor({
  draft,
  themeStyle,
  error,
  saving,
  onChange,
  onSave,
}: {
  draft: ProfileDraft
  themeStyle?: CSSProperties
  error: string | null
  saving: boolean
  onChange: (draft: ProfileDraft) => void
  onSave: () => void
}) {
  const { t } = useTranslation()
  const { fieldErrors, validationProps } = useFormValidation(draft)
  const [previewId, setPreviewId] = useState(draft.models[0]?.id ?? "")
  const [credentialError, setCredentialError] = useState<string | null>(null)
  const credentialInputRef = useRef<HTMLInputElement>(null)
  const previewModel =
    draft.models.find((model) => model.id === previewId) ?? draft.models[0]
  const update = (patch: Partial<ProfileDraft>) =>
    onChange({ ...draft, ...patch })
  useEffect(() => {
    setCredentialError(null)
  }, [draft.id, draft.kind])
  const endpointSuggestions = useMemo(
    () =>
      ttsEndpointSuggestions(draft.kind).map((item) => ({
        value: item.url,
        label: item.labelKey
          ? t(item.labelKey)
          : (item.fallbackLabel ?? item.url),
      })),
    [draft.kind, t],
  )
  const handleCredentialRequired = useCallback(() => {
    setCredentialError(t("ttsProviders.credentialRequired"))
    credentialInputRef.current?.scrollIntoView?.({ block: "nearest" })
    credentialInputRef.current?.focus()
  }, [t])

  return (
    <form
      className="flex h-full min-h-0 flex-col"
      {...validationProps}
      onSubmit={(event) => {
        event.preventDefault()
        onSave()
      }}
    >
      <FormScrollArea
        data-slot="tts-provider-form-content"
        className="flex-1 px-6 py-5"
      >
        {error ? (
          <div className="mb-4">
            <StatusNotice tone="error">{error}</StatusNotice>
          </div>
        ) : null}
        <FieldGroup className="gap-6">
          <FieldGroup className="gap-4">
            <FieldGroup className="grid grid-cols-2 gap-4">
              <FormTextField
                id="tts-profile-name"
                label={t("settings.speech.name")}
                value={draft.name}
                required
                fullWidth
                error={Boolean(fieldErrors["tts-profile-name"])}
                helperText={fieldErrors["tts-profile-name"]}
                onChange={(event) => update({ name: event.target.value })}
              />
              <FormSuggestionField
                id="tts-profile-endpoint"
                label={t("settings.speech.endpoint")}
                type="url"
                value={draft.endpoint}
                required
                fullWidth
                error={Boolean(fieldErrors["tts-profile-endpoint"])}
                helperText={fieldErrors["tts-profile-endpoint"]}
                placeholder={ttsDefaultEndpoint(draft.kind) || undefined}
                suggestions={endpointSuggestions}
                suggestionsLabel={t("ttsProviders.endpointSuggestions")}
                themeStyle={themeStyle}
                onValueChange={(endpoint) => update({ endpoint })}
              />
            </FieldGroup>

            <FormPasswordField
              id="tts-profile-credential"
              inputRef={credentialInputRef}
              label={t("settings.speech.credential")}
              error={Boolean(credentialError)}
              helperText={credentialError ?? undefined}
              placeholder={
                draft.kind === "volcengine"
                  ? t("ttsProviders.volcengineCredentialHint")
                  : draft.kind === "openAiCompatible"
                    ? t("settings.speech.credentialOptional")
                    : undefined
              }
              fullWidth
              autoComplete="new-password"
              value={draft.credential}
              onChange={(event) => {
                setCredentialError(null)
                update({
                  credential: event.target.value,
                  clearCredential: !event.target.value.trim(),
                })
              }}
            />
          </FieldGroup>
          <TtsProviderModels
            draft={draft}
            previewModel={previewModel}
            fieldErrors={fieldErrors}
            themeStyle={themeStyle}
            onCredentialRequired={handleCredentialRequired}
            onChange={onChange}
          />
        </FieldGroup>
      </FormScrollArea>
      <DialogFooter className="shrink-0 flex-row items-center justify-between border-t border-border px-6 py-4 sm:justify-between">
        <div className="flex items-center gap-4">
          <TtsTestModelSelect
            draft={draft}
            model={previewModel}
            onChange={setPreviewId}
          />
        </div>
        <SaveButton saving={saving} />
      </DialogFooter>
    </form>
  )
}

function configuredVoiceId(
  config: TtsConfigDto | null,
  engine: TtsConfigDto["defaultEngine"] | undefined,
  firstVoiceId: string | undefined,
) {
  const voice = config?.voiceByLanguage[DEFAULT_VOICE_LANGUAGE]
  if (engine?.kind !== "provider")
    return voice?.engine === "system" ? voice.voiceId : ""
  if (voice?.engine === "provider" && voice.profileId === engine.profileId)
    return voice.voiceId
  return firstVoiceId ?? ""
}

function DefaultEngineSettings({
  config,
  saving,
  selectedDefaultVoiceId,
  systemVoices,
  providerVoices,
  previewLanguage,
  selectEngine,
  selectVoice,
  preview,
  previewVoiceId,
  stopPreview,
}: {
  config: TtsConfigDto
  saving: boolean
  selectedDefaultVoiceId: string
  systemVoices: ReturnType<typeof useSystemSpeechVoices>
  providerVoices: ReturnType<typeof useProviderTtsVoices>
  previewLanguage: string
  selectEngine: (id?: string) => Promise<void>
  preview: (id?: string) => Promise<void>
  previewVoiceId: string | null
  stopPreview: () => void
  selectVoice: (id: string) => Promise<void>
}) {
  const { t } = useTranslation()
  const selectedProfile = config.profiles.find(
    (profile) =>
      config.defaultEngine.kind === "provider" &&
      profile.id === config.defaultEngine.profileId,
  )
  return (
    <>
      <FormSelect
        value={
          config.defaultEngine.kind === "provider"
            ? config.defaultEngine.profileId
            : "system"
        }
        disabled={saving}
        onValueChange={(value) =>
          void selectEngine(value === "system" ? undefined : value)
        }
        id="tts-default-engine"
        label={t("settings.speech.defaultEngine")}
        labelMode="external"
      >
        <FormSelectItem value="system">
          {t("settings.speech.systemTitle")}
        </FormSelectItem>
        {config.profiles.map((profile) => (
          <FormSelectItem key={profile.id} value={profile.id}>
            {`${profile.name}/${profile.model}`}
          </FormSelectItem>
        ))}
      </FormSelect>
      <VoiceSelect
        value={selectedDefaultVoiceId || AUTOMATIC_VOICE_VALUE}
        disabled={saving}
        onValueChange={(value) =>
          void selectVoice(value === AUTOMATIC_VOICE_VALUE ? "" : value)
        }
        id="tts-default-voice"
        label={t("reader.tts.voice")}
        labelMode="external"
        previewVoiceId={
          previewVoiceId === "" ? AUTOMATIC_VOICE_VALUE : previewVoiceId
        }
        onPreview={(id) => void preview(id === AUTOMATIC_VOICE_VALUE ? "" : id)}
        onStopPreview={stopPreview}
        options={
          config.defaultEngine.kind === "system"
            ? [
                {
                  value: AUTOMATIC_VOICE_VALUE,
                  label: t("settings.speech.automaticVoice"),
                },
                ...systemVoices.map((voice) => ({
                  value: systemVoiceId(voice),
                  label: ttsVoiceLabel(
                    voice.name,
                    undefined,
                    voice.lang,
                    previewLanguage,
                  ),
                })),
              ]
            : providerVoices.map((voice) => ({
                value: voice.id,
                label: ttsVoiceLabel(
                  voice.id,
                  selectedProfile?.voiceNames,
                  voice.language,
                  previewLanguage,
                ),
              }))
        }
      />
    </>
  )
}

function useProviderDialogCopy(draft: ProfileDraft | null) {
  const { t } = useTranslation()
  const title = !draft
    ? t("settings.speech.addProvider")
    : draft.id
      ? t("settings.speech.editProvider")
      : draft.kind === "openAiCompatible"
        ? t("settings.speech.addOpenAi")
        : t("qwenTts.add", { name: providerKindLabel(draft.kind, t) })
  return { title, description: undefined }
}
