import { tts as readiumTts } from "@my-reader/readium"
import {
  isVoiceArchetype,
  VOICE_ARCHETYPES,
} from "@my-reader/tools/narration-plan"
import { ttsSupportsInstructions } from "@my-reader/tools/tts-providers"
import { ttsVoiceLabel } from "@my-reader/tools/tts-voice-names"
import { useQuery } from "@tanstack/react-query"
import type { TFunction } from "i18next"
import { useEffect, useMemo, useState } from "react"
import { useTranslation } from "react-i18next"
import { Linking } from "react-native"
import { Button } from "@/src/components"
import { TtsPreviewButton } from "@/src/components/tts-preview-controls"
import {
  type ReaderChromePalette,
  readerFormColors,
} from "@/src/design/reader-chrome-palette"
import { useThemePalette } from "@/src/design/tokens"
import { archetypeLabel } from "@/src/domain/tts/archetype-labels"
import { useTtsPreview } from "@/src/domain/tts/use-tts-preview"
import { errorMessage } from "@/src/i18n/error-message"
import type {
  BookCharacter,
  NarrationVoice,
} from "@/src/services/core/narration"
import { listTtsVoices, type MobileTtsConfig } from "@/src/services/core/tts"
import { Text, View } from "@/tw"
import { ReaderSheetFooter, ReaderSheetPage } from "./ReaderSheetPage"
import { ProviderTextField, ReaderTtsMenuRow } from "./ReaderTtsSettingsFields"

function resolveMobileEffectiveVoice(
  draft: BookCharacter,
  config: MobileTtsConfig,
  readingVoice: NarrationVoice,
): NarrationVoice {
  if (draft.voice) return draft.voice
  if (draft.id !== "narrator" && draft.archetype) {
    const bound = config.archetypeVoices?.find(
      (item) => item.archetype === draft.archetype,
    )
    if (bound) {
      return {
        engine: bound.engine,
        profileId: bound.profileId,
        voiceId: bound.voiceId,
      }
    }
  }
  return readingVoice
}

export function NarrationCharacterEditor({
  character,
  config,
  palette,
  saving,
  onSave,
  onCancel,
  readingVoice,
  language,
  error,
}: {
  character: BookCharacter
  config: MobileTtsConfig
  palette: ReaderChromePalette
  saving: boolean
  onSave: (value: BookCharacter) => void
  onCancel: () => void
  readingVoice: NarrationVoice
  language: string
  error?: string
}) {
  const { t } = useTranslation()
  const theme = useThemePalette()
  const [draft, setDraft] = useState(character)
  const [nicknames, setNicknames] = useState(character.nicknames.join(", "))
  const [previewError, setPreviewError] = useState<unknown>(null)
  const effectiveVoice = resolveMobileEffectiveVoice(
    draft,
    config,
    readingVoice,
  )
  const activeProfile =
    effectiveVoice.engine === "provider"
      ? config.profiles.find(
          (profile) => profile.id === effectiveVoice.profileId,
        )
      : undefined
  const supportsInstructions =
    effectiveVoice.engine === "provider" &&
    ttsSupportsInstructions(activeProfile)
  const previewConfig = useMemo(
    () => ({
      ...config,
      defaultEngine:
        effectiveVoice.engine === "provider" && effectiveVoice.profileId
          ? ({ kind: "provider", profileId: effectiveVoice.profileId } as const)
          : ({ kind: "system" } as const),
    }),
    [config, effectiveVoice.engine, effectiveVoice.profileId],
  )
  const preview = useTtsPreview({
    config: previewConfig,
    language,
    text: t("settings.tts.previewText"),
    voiceId: effectiveVoice.voiceId || undefined,
    instructions: draft.instructions,
    onError: setPreviewError,
  })
  const stopPreview = preview.stop
  useEffect(() => {
    setPreviewError(null)
    return stopPreview
  }, [
    effectiveVoice.engine,
    effectiveVoice.profileId,
    effectiveVoice.voiceId,
    draft.instructions,
    stopPreview,
  ])
  const colors = readerFormColors(palette)
  const valid = Boolean(
    draft.name.trim() && (!draft.voice || draft.voice.voiceId.trim()),
  )
  return (
    <ReaderSheetPage
      footer={
        <ReaderSheetFooter palette={palette}>
          <TtsPreviewButton
            iconOnly
            state={preview.state}
            canPreview={
              !saving &&
              preview.canPreview &&
              (!draft.voice || Boolean(draft.voice.voiceId.trim()))
            }
            onStart={() => void preview.start()}
            onStop={stopPreview}
            colors={colors}
            variant="ghost"
          />
          <View className="ml-auto flex-row items-center gap-2">
            <Button
              title={t("llm.cancel")}
              variant="ghost"
              colors={{
                textColor: palette.accentText,
                underlayColor: palette.segmentActive,
              }}
              onPress={() => {
                stopPreview()
                onCancel()
              }}
            />
            <Button
              title={t("llm.save")}
              icon={{ ios: "checkmark", android: "check" }}
              disabled={!valid || saving}
              loading={saving}
              colors={{
                backgroundColor: palette.accent,
                borderColor: palette.accent,
                textColor: palette.bg,
                underlayColor: palette.segmentActive,
              }}
              onPress={() => {
                stopPreview()
                onSave({
                  ...draft,
                  nicknames: nicknames
                    .split(/[,，\n]/u)
                    .map((value) => value.trim())
                    .filter(Boolean),
                })
              }}
            />
          </View>
        </ReaderSheetFooter>
      }
    >
      {error ? (
        <Text accessibilityRole="alert" style={{ color: theme.danger }}>
          {error}
        </Text>
      ) : null}
      {draft.id !== "narrator" ? (
        <>
          <ProviderTextField
            required
            testID="narration-name"
            label={t("narration.name")}
            palette={palette}
            value={draft.name}
            onChangeText={(name) => setDraft({ ...draft, name })}
          />
          <ProviderTextField
            testID="narration-nicknames"
            label={t("narration.nicknames")}
            palette={palette}
            value={nicknames}
            onChangeText={setNicknames}
          />
          <ProviderTextField
            testID="narration-description"
            multiline
            label={t("narration.description")}
            palette={palette}
            value={draft.description}
            onChangeText={(description) => setDraft({ ...draft, description })}
          />
        </>
      ) : null}
      <CharacterVoiceFields
        preview={preview}
        draft={draft}
        setDraft={setDraft}
        config={config}
        palette={palette}
      />
      {draft.voice?.engine !== "system" ? (
        <>
          <ProviderTextField
            testID="narration-instructions"
            multiline
            label={t("narration.instructions")}
            palette={palette}
            value={draft.instructions}
            onChangeText={(instructions) =>
              setDraft({ ...draft, instructions })
            }
          />
          {!supportsInstructions ? (
            <Text className="text-xs" style={{ color: palette.textMuted }}>
              {t("narration.instructionsUnsupported")}
            </Text>
          ) : null}
        </>
      ) : (
        <Text className="text-xs" style={{ color: palette.textMuted }}>
          {t("narration.instructionsUnsupported")}
        </Text>
      )}
      {draft.source ? (
        <Text
          accessibilityRole="link"
          style={{ color: palette.accentText }}
          onPress={() => void Linking.openURL(draft.source!.url)}
        >
          {draft.source.title}
        </Text>
      ) : null}

      {previewError ? (
        <Text accessibilityRole="alert" style={{ color: theme.danger }}>
          {errorMessage(previewError)}
        </Text>
      ) : null}
    </ReaderSheetPage>
  )
}

function applyMobileProviderChoice(
  draft: BookCharacter,
  value: string,
): BookCharacter {
  if (value === "default") {
    return { ...draft, archetype: undefined, voice: undefined }
  }
  if (value === "archetype") {
    return {
      ...draft,
      archetype: draft.archetype ?? "adultMale",
      voice: undefined,
    }
  }
  if (value === "system") {
    return {
      ...draft,
      archetype: undefined,
      voice: { engine: "system", voiceId: "" },
    }
  }
  return {
    ...draft,
    archetype: undefined,
    voice: { engine: "provider", profileId: value, voiceId: "" },
  }
}

function mobileProviderDisplay(
  provider: string | undefined,
  selectedModel: MobileTtsConfig["profiles"][number] | undefined,
  usingArchetype: boolean,
  hasVoice: boolean,
  t: TFunction,
): string {
  if (provider) {
    return selectedModel
      ? `${selectedModel.name}/${selectedModel.model}`
      : provider
  }
  if (usingArchetype) return t("narration.archetype")
  return t(hasVoice ? "narration.system" : "narration.defaultModel")
}

function buildMobileProviderActions(
  draft: BookCharacter,
  provider: string | undefined,
  usingArchetype: boolean,
  config: MobileTtsConfig,
  t: TFunction,
) {
  return [
    {
      id: "default",
      title: t("narration.defaultModel"),
      state:
        !draft.voice && !usingArchetype ? ("on" as const) : ("off" as const),
    },
    ...(draft.id !== "narrator"
      ? [
          {
            id: "archetype",
            title: t("narration.archetype"),
            state: usingArchetype ? ("on" as const) : ("off" as const),
          },
        ]
      : []),
    {
      id: "system",
      title: t("narration.system"),
      state:
        draft.voice?.engine === "system" ? ("on" as const) : ("off" as const),
    },
    ...config.profiles.map((profile) => ({
      id: profile.id,
      title: `${profile.name}/${profile.model}`,
      state: profile.id === provider ? ("on" as const) : ("off" as const),
    })),
  ]
}

function CharacterConcreteVoiceMenu({
  preview,
  draft,
  provider,
  selectedModel,
  voices,
  locale,
  palette,
  setDraft,
}: {
  preview: ReturnType<typeof useTtsPreview>
  draft: BookCharacter
  provider: string | undefined
  selectedModel: MobileTtsConfig["profiles"][number] | undefined
  voices: readonly { id: string; name: string; language?: string }[] | undefined
  locale?: string
  palette: ReaderChromePalette
  setDraft: (value: BookCharacter) => void
}) {
  const { t } = useTranslation()
  if (!draft.voice) return null
  const voiceRef = draft.voice
  const selectedVoice = voices?.find((voice) => voice.id === voiceRef.voiceId)
  const voiceNames = provider ? selectedModel?.voiceNames : undefined
  return (
    <ReaderTtsMenuRow
      title={t("narration.voice")}
      preview={{
        previewVoiceId: preview.previewVoiceId,
        onPreview: (id) =>
          void preview.start(
            id,
            voices?.find((voice) => voice.id === id)?.language,
          ),
        onStopPreview: preview.stop,
      }}
      palette={palette}
      value={ttsVoiceLabel(
        provider ? voiceRef.voiceId : (selectedVoice?.name ?? voiceRef.voiceId),
        voiceNames,
        selectedVoice?.language,
        locale,
      )}
      actions={
        voices?.map((voice) => ({
          id: voice.id,
          title: ttsVoiceLabel(
            provider ? voice.id : voice.name,
            voiceNames,
            voice.language,
            locale,
          ),
          state: voice.id === voiceRef.voiceId ? "on" : "off",
        })) ?? []
      }
      onSelect={(voiceId) =>
        setDraft({
          ...draft,
          voice: { ...voiceRef, voiceId },
        })
      }
    />
  )
}

function CharacterVoiceFields({
  preview,
  draft,
  setDraft,
  config,
  palette,
}: {
  preview: ReturnType<typeof useTtsPreview>
  draft: BookCharacter
  setDraft: (value: BookCharacter) => void
  config: MobileTtsConfig
  palette: ReaderChromePalette
}) {
  const { t, i18n } = useTranslation()
  const locale = i18n?.resolvedLanguage
  const provider =
    draft.voice?.engine === "provider" ? draft.voice.profileId : undefined
  const selectedModel = config.profiles.find(
    (profile) => profile.id === provider,
  )
  const usingArchetype =
    !draft.voice && draft.id !== "narrator" && isVoiceArchetype(draft.archetype)
  const voices = useQuery({
    queryKey: ["narration-voices", provider ?? "system"],
    queryFn: async () =>
      provider
        ? (await listTtsVoices(provider)).map((voice) => ({
            ...voice,
            name: voice.id,
          }))
        : readiumTts.getSystemVoices(),
    enabled: Boolean(draft.voice),
  })
  const providerDisplay = mobileProviderDisplay(
    provider,
    selectedModel,
    usingArchetype,
    Boolean(draft.voice),
    t,
  )

  return (
    <>
      <ReaderTtsMenuRow
        title={t("narration.provider")}
        palette={palette}
        value={providerDisplay}
        actions={buildMobileProviderActions(
          draft,
          provider,
          usingArchetype,
          config,
          t,
        )}
        onSelect={(value) => setDraft(applyMobileProviderChoice(draft, value))}
      />
      {usingArchetype && isVoiceArchetype(draft.archetype) ? (
        <ReaderTtsMenuRow
          title={t("narration.archetype")}
          palette={palette}
          value={archetypeLabel(draft.archetype, t)}
          actions={VOICE_ARCHETYPES.map((slot) => ({
            id: slot,
            title: archetypeLabel(slot, t),
            state: draft.archetype === slot ? "on" : "off",
          }))}
          onSelect={(slot) => {
            if (isVoiceArchetype(slot)) {
              setDraft({ ...draft, archetype: slot, voice: undefined })
            }
          }}
        />
      ) : null}
      <CharacterConcreteVoiceMenu
        preview={preview}
        draft={draft}
        provider={provider}
        selectedModel={selectedModel}
        voices={voices.data}
        locale={locale}
        palette={palette}
        setDraft={setDraft}
      />
      {voices.error ? (
        <Text accessibilityRole="alert">{errorMessage(voices.error)}</Text>
      ) : null}
    </>
  )
}
