import {
  isVoiceArchetype,
  VOICE_ARCHETYPES,
} from "@my-reader/tools/narration-plan"
import { ttsSupportsInstructions } from "@my-reader/tools/tts-providers"
import { ttsVoiceLabel } from "@my-reader/tools/tts-voice-names"
import { useQuery } from "@tanstack/react-query"
import { type CSSProperties, useState } from "react"
import { useTranslation } from "react-i18next"
import { FormSelect, FormSelectItem } from "@/components/common/FormSelect"
import { FormTextField } from "@/components/common/FormTextField"
import { SaveButton } from "@/components/common/SaveButton"
import { TtsPreviewButton } from "@/components/common/TtsPreviewButton"
import { VoiceSelect } from "@/components/common/VoiceSelect"
import {
  READER_SETTINGS_CONTENT_CLASS,
  ReaderSidePanelFooter,
  ReaderSidePanelScrollArea,
} from "@/components/reader/shared/ReaderSidePanelChrome"
import { Button } from "@/components/ui/button"
import { Field, FieldError, FieldGroup } from "@/components/ui/field"
import { useSystemTtsVoices } from "@/hooks/useSystemTtsVoices"
import { useTtsPreviewPlayer } from "@/hooks/useTtsPreviewPlayer"
import { errorMessage } from "@/lib/error-presentation"
import { api } from "@/lib/tauri-api"
import type {
  BookCharacterDto,
  TtsConfigDto,
  TtsVoiceRefDto,
} from "@/lib/tauri-specta"
import { archetypeLabel } from "@/lib/tts/archetypeLabels"

function voiceSupportsInstructions(
  voice: TtsVoiceRefDto,
  config: TtsConfigDto,
): boolean {
  if (voice.engine !== "provider") return false
  const profile = config.profiles.find((item) => item.id === voice.profileId)
  return ttsSupportsInstructions(profile)
}

function applyProviderChoice(
  draft: BookCharacterDto,
  value: string,
): BookCharacterDto {
  if (value === "default") {
    return { ...draft, archetype: null, voice: null }
  }
  if (value === "archetype") {
    return {
      ...draft,
      archetype: draft.archetype ?? "adultMale",
      voice: null,
    }
  }
  if (value === "system") {
    return {
      ...draft,
      archetype: null,
      voice: { engine: "system", voiceId: "" },
    }
  }
  return {
    ...draft,
    archetype: null,
    voice: { engine: "provider", profileId: value, voiceId: "" },
  }
}

function providerSelectValue(draft: BookCharacterDto): string {
  if (draft.voice?.engine === "provider") return draft.voice.profileId
  if (draft.voice?.engine === "system") return "system"
  if (draft.id !== "narrator" && draft.archetype) return "archetype"
  return "default"
}

function resolveEffectiveVoice(
  draft: BookCharacterDto,
  config: TtsConfigDto,
  readingVoice: TtsVoiceRefDto,
): TtsVoiceRefDto {
  if (draft.voice) return draft.voice
  if (draft.id !== "narrator" && draft.archetype) {
    const bound = config.archetypeVoices?.[draft.archetype]
    if (bound) return bound
  }
  return readingVoice
}

function isPreviewDisabled(
  saving: boolean,
  voiceSelected: boolean,
  effectiveVoice: TtsVoiceRefDto,
): boolean {
  if (saving || !voiceSelected) return true
  return effectiveVoice.engine === "provider" && !effectiveVoice.voiceId.trim()
}

function CharacterIdentityFields({
  draft,
  nicknames,
  onChangeDraft,
  onChangeNicknames,
}: {
  draft: BookCharacterDto
  nicknames: string
  onChangeDraft: (draft: BookCharacterDto) => void
  onChangeNicknames: (value: string) => void
}) {
  const { t } = useTranslation()
  return (
    <>
      <FormTextField
        id="character-name"
        value={draft.name}
        onChange={(event) =>
          onChangeDraft({ ...draft, name: event.target.value })
        }
        required
        label={t("narration.name")}
      />
      <FormTextField
        id="character-nicknames"
        value={nicknames}
        onChange={(event) => onChangeNicknames(event.target.value)}
        label={t("narration.nicknames")}
      />
      <FormTextField
        id="character-description"
        value={draft.description}
        onChange={(event) =>
          onChangeDraft({ ...draft, description: event.target.value })
        }
        label={t("narration.description")}
      />
    </>
  )
}

function CharacterInstructionsField({
  draft,
  supportsInstructions,
  onChangeDraft,
}: {
  draft: BookCharacterDto
  supportsInstructions: boolean
  onChangeDraft: (draft: BookCharacterDto) => void
}) {
  const { t } = useTranslation()
  return (
    <>
      <FormTextField
        id="character-instructions"
        value={draft.instructions}
        disabled={draft.voice?.engine === "system"}
        onChange={(event) =>
          onChangeDraft({ ...draft, instructions: event.target.value })
        }
        label={t("narration.instructions")}
      />
      {!supportsInstructions ? (
        <p className="text-xs text-reader-chrome-muted">
          {t("narration.instructionsUnsupported")}
        </p>
      ) : null}
    </>
  )
}

export function CharacterEditor({
  character,
  config,
  readingVoice,
  themeStyle,
  saving,
  error,
  onSave,
  onCancel,
}: {
  character: BookCharacterDto
  config: TtsConfigDto
  readingVoice: TtsVoiceRefDto
  themeStyle?: CSSProperties
  saving: boolean
  error?: string
  onSave: (value: BookCharacterDto) => void
  onCancel: () => void
}) {
  const { t, i18n } = useTranslation()
  const locale = i18n?.resolvedLanguage
  const [draft, setDraft] = useState(character)
  const [nicknames, setNicknames] = useState(character.nicknames.join(", "))
  const systemVoices = useSystemTtsVoices()
  const [previewError, setPreviewError] = useState<string | null>(null)
  const effectiveVoice = resolveEffectiveVoice(draft, config, readingVoice)
  const { preview, previewing, previewVoiceId, stopPreview } =
    useTtsPreviewPlayer({
      config,
      engineId:
        effectiveVoice.engine === "provider"
          ? effectiveVoice.profileId
          : "system",
      voiceId: effectiveVoice.voiceId,
      instructions: draft.instructions,
      systemVoices,
      onError: setPreviewError,
    })
  const provider =
    draft.voice?.engine === "provider" ? draft.voice.profileId : null
  const supportsInstructions = voiceSupportsInstructions(effectiveVoice, config)
  const voices = useQuery({
    queryKey: ["tts-voices", provider],
    queryFn: () => api.listTtsVoices(provider!),
    enabled: Boolean(provider),
  })
  const voiceSelected = !draft.voice || Boolean(draft.voice.voiceId.trim())
  const valid = Boolean(draft.name.trim() && voiceSelected)
  return (
    <form
      className="flex min-h-0 flex-1 flex-col"
      style={themeStyle}
      onSubmit={(event) => {
        event.preventDefault()
        if (valid) {
          stopPreview()
          onSave({
            ...draft,
            nicknames: nicknames
              .split(/[,，\n]/u)
              .map((value) => value.trim())
              .filter(Boolean),
          })
        }
      }}
    >
      <ReaderSidePanelScrollArea className={READER_SETTINGS_CONTENT_CLASS}>
        <div className="flex flex-col gap-3">
          {error ? <FieldError>{error}</FieldError> : null}
          <FieldGroup>
            {draft.id !== "narrator" ? (
              <CharacterIdentityFields
                draft={draft}
                nicknames={nicknames}
                onChangeDraft={setDraft}
                onChangeNicknames={setNicknames}
              />
            ) : null}
            <Field>
              <FormSelect
                themeStyle={themeStyle}
                value={providerSelectValue(draft)}
                onValueChange={(value) =>
                  setDraft(applyProviderChoice(draft, value))
                }
                id="character-provider"
                label={t("narration.provider")}
                className="w-full"
              >
                <FormSelectItem value="default">
                  {t("narration.defaultModel")}
                </FormSelectItem>
                {draft.id !== "narrator" ? (
                  <FormSelectItem value="archetype">
                    {t("narration.archetype")}
                  </FormSelectItem>
                ) : null}
                <FormSelectItem value="system">
                  {t("narration.system")}
                </FormSelectItem>
                {config.profiles.map((profile) => (
                  <FormSelectItem key={profile.id} value={profile.id}>
                    {`${profile.name}/${profile.model}`}
                  </FormSelectItem>
                ))}
              </FormSelect>
            </Field>
            {!draft.voice && draft.id !== "narrator" && draft.archetype ? (
              <Field>
                <FormSelect
                  themeStyle={themeStyle}
                  value={draft.archetype}
                  onValueChange={(value) => {
                    if (isVoiceArchetype(value)) {
                      setDraft({ ...draft, archetype: value, voice: null })
                    }
                  }}
                  id="character-archetype"
                  label={t("narration.archetype")}
                  className="w-full"
                >
                  {VOICE_ARCHETYPES.map((slot) => (
                    <FormSelectItem key={slot} value={slot}>
                      {archetypeLabel(slot, t)}
                    </FormSelectItem>
                  ))}
                </FormSelect>
              </Field>
            ) : null}
            {draft.voice ? (
              <Field>
                <VoiceSelect
                  themeStyle={themeStyle}
                  value={draft.voice.voiceId}
                  required
                  onValueChange={(voiceId) =>
                    setDraft({
                      ...draft,
                      voice: {
                        ...draft.voice!,
                        voiceId,
                      },
                    })
                  }
                  id="character-voice"
                  label={t("narration.voice")}
                  className="w-full"
                  previewVoiceId={previewVoiceId}
                  onPreview={(id) => void preview(id)}
                  onStopPreview={stopPreview}
                  options={
                    provider
                      ? (voices.data ?? []).map((voice) => ({
                          value: voice.id,
                          label: ttsVoiceLabel(
                            voice.id,
                            config.profiles.find(
                              (profile) => profile.id === provider,
                            )?.voiceNames,
                            voice.language,
                            locale,
                          ),
                        }))
                      : systemVoices.map((voice) => ({
                          value: voice.voiceURI,
                          label: ttsVoiceLabel(
                            voice.name,
                            undefined,
                            voice.lang,
                            locale,
                          ),
                        }))
                  }
                />
              </Field>
            ) : null}
            {voices.error ? (
              <FieldError>{errorMessage(voices.error)}</FieldError>
            ) : null}
            <CharacterInstructionsField
              draft={draft}
              supportsInstructions={supportsInstructions}
              onChangeDraft={setDraft}
            />
          </FieldGroup>
          {draft.source ? (
            <a
              className="text-xs text-primary underline"
              href={draft.source.url}
              target="_blank"
              rel="noreferrer"
            >
              {draft.source.title}
            </a>
          ) : null}
          {previewError ? <FieldError>{previewError}</FieldError> : null}
        </div>
      </ReaderSidePanelScrollArea>
      <ReaderSidePanelFooter>
        <TtsPreviewButton
          previewing={previewing}
          disabled={isPreviewDisabled(saving, voiceSelected, effectiveVoice)}
          onClick={() => (previewing ? stopPreview() : void preview())}
        />
        <div className="ml-auto flex items-center gap-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              stopPreview()
              onCancel()
            }}
          >
            {t("llm.cancel")}
          </Button>
          <SaveButton disabled={!valid} saving={saving} />
        </div>
      </ReaderSidePanelFooter>
    </form>
  )
}
