import { narrationCharacterColor } from "@my-reader/tools/narration-plan"
import { characterVoiceLabel } from "@my-reader/tools/tts-voice-names"
import { useQueries } from "@tanstack/react-query"
import type { TFunction } from "i18next"
import { BookOpen, Globe, PenLine, Plus, Wand2 } from "lucide-react"
import { type CSSProperties, useEffect, useRef, useState } from "react"
import { useTranslation } from "react-i18next"
import { ReaderItemList } from "@/components/reader/shared/ReaderItemList"
import {
  READER_SETTINGS_CONTENT_CLASS,
  ReaderSidePanelScrollArea,
} from "@/components/reader/shared/ReaderSidePanelChrome"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { FieldError } from "@/components/ui/field"
import type { useBookNarration } from "@/hooks/reader/use-book-narration"
import { useSystemTtsVoices } from "@/hooks/useSystemTtsVoices"
import type { CharacterIntroduction } from "@/lib/readium/characterIntroductions"
import { api } from "@/lib/tauri-api"
import type {
  BookCharacterDto,
  BookNarrationSettingsDto,
  NarrationMergePlanDto,
  TtsConfigDto,
  TtsVoiceRefDto,
} from "@/lib/tauri-specta"
import { archetypeLabel } from "@/lib/tts/archetypeLabels"
import type { NarrationBook, NarrationSubview } from "./BookNarrationSettings"
import { CharacterEditor } from "./CharacterEditor"
import {
  type CharacterImportMode,
  CharacterImportPanel,
} from "./CharacterImportPanel"
import { NarrationAutoCastPanel } from "./NarrationAutoCastPanel"
import { NarrationMergeEditor } from "./NarrationMergeEditor"

type Narration = ReturnType<typeof useBookNarration>
type CharacterView =
  | { kind: "list" }
  | { kind: "autocast" }
  | { kind: "edit"; character: BookCharacterDto }
  | { kind: "import"; mode: CharacterImportMode }
  | { kind: "merge"; plan: NarrationMergePlanDto }

function characterViewTitle(view: CharacterView, t: TFunction): string {
  switch (view.kind) {
    case "list":
      return t("narration.characters")
    case "autocast":
      return t("narration.autoAssignVoices")
    case "merge":
      return t("narration.merge")
    case "edit":
      return view.character.id === "narrator"
        ? t("narration.narrator")
        : view.character.name || t("narration.add")
    case "import":
      return {
        book: t("narration.fromBook"),
        encyclopedia: t("narration.import"),
      }[view.mode]
  }
}

function CharacterAddMenu({
  disabled,
  themeStyle,
  onSelectManual,
  onSelectImport,
}: {
  disabled: boolean
  themeStyle?: CSSProperties
  onSelectManual: () => void
  onSelectImport: (mode: CharacterImportMode) => void
}) {
  const { t } = useTranslation()
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="sm" disabled={disabled}>
          <Plus />
          {t("narration.add")}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent side="top" align="end" style={themeStyle}>
        <DropdownMenuItem onSelect={onSelectManual}>
          <PenLine />
          {t("narration.manualAdd")}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => onSelectImport("book")}>
          <BookOpen />
          {t("narration.fromBook")}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => onSelectImport("encyclopedia")}>
          <Globe />
          {t("narration.import")}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function CharacterMergeNotice({
  pending,
  onAutoMerge,
  onManualMerge,
}: {
  pending: boolean
  onAutoMerge: () => void
  onManualMerge: () => void
}) {
  const { t } = useTranslation()
  return (
    <div className="mb-3 flex flex-col gap-3">
      <p className="text-sm font-medium">{t("narration.merge")}</p>
      <Button disabled={pending} onClick={onAutoMerge}>
        {t("narration.autoMerge")}
      </Button>
      <Button variant="outline" disabled={pending} onClick={onManualMerge}>
        {t("narration.manualMerge")}
      </Button>
    </div>
  )
}

function desktopVoiceProfileIds(
  settings: BookNarrationSettingsDto,
  config: TtsConfigDto,
): string[] {
  const voices = [
    ...settings.characters.map((c) => c.voice),
    ...Object.values(config.archetypeVoices ?? {}),
  ]
  return [
    ...new Set(
      voices.flatMap((voice) =>
        voice?.engine === "provider" ? [voice.profileId] : [],
      ),
    ),
  ]
}

function useDesktopVoiceFormatter(
  settings: BookNarrationSettingsDto,
  config: TtsConfigDto,
) {
  const { t, i18n } = useTranslation()
  const systemVoices = useSystemTtsVoices()
  const profileIds = desktopVoiceProfileIds(settings, config)
  const voiceQueries = useQueries({
    queries: profileIds.map((id) => ({
      queryKey: ["narration-voices", id],
      queryFn: () => api.listTtsVoices(id),
    })),
  })
  const providerVoices = Object.fromEntries(
    profileIds.map((id, index) => [id, voiceQueries[index]?.data ?? []]),
  )

  const formatVoice = (voice: TtsVoiceRefDto | null | undefined) =>
    characterVoiceLabel(
      voice ?? null,
      config.profiles,
      {
        defaultModel: t("narration.defaultModel"),
        system: t("narration.system"),
      },
      {
        providerVoices,
        locale: i18n?.resolvedLanguage || i18n?.language,
        systemVoices: systemVoices.map((item) => ({
          id: item.voiceURI,
          name: item.name,
          language: item.lang,
        })),
      },
    )

  const describeCharacterVoice = (character: BookCharacterDto) => {
    if (character.voice) return formatVoice(character.voice)
    if (character.id !== "narrator" && character.archetype) {
      const slot = archetypeLabel(character.archetype, t)
      const bound = config.archetypeVoices?.[character.archetype]
      return bound
        ? `${t("narration.archetype")} · ${slot} (${formatVoice(bound)})`
        : `${t("narration.archetype")} · ${slot}`
    }
    return formatVoice(null)
  }

  return { formatVoice, describeCharacterVoice }
}

function NarrationCharacterListView({
  settings,
  themeStyle,
  error,
  save,
  previewMerge,
  describeCharacterVoice,
  onViewChange,
}: {
  settings: BookNarrationSettingsDto
  themeStyle?: CSSProperties
  error?: string
  save: Narration["save"]
  previewMerge: Narration["previewMerge"]
  describeCharacterVoice: (character: BookCharacterDto) => string
  onViewChange: (view: CharacterView) => void
}) {
  const { t } = useTranslation()
  const needsMerge = settings.mergeSources.length > 0
  const listBusy = save.isPending || previewMerge.isPending || needsMerge
  const hasCastableCharacters = settings.characters.some(
    (character) => character.id !== "narrator" && !character.voice,
  )

  return (
    <ReaderItemList
      themeStyle={themeStyle}
      footerActions={
        <div className="flex items-center gap-1">
          {hasCastableCharacters && !needsMerge ? (
            <Button
              variant="ghost"
              size="sm"
              disabled={listBusy}
              onClick={() => onViewChange({ kind: "autocast" })}
            >
              <Wand2 />
              {t("narration.autoAssignVoices")}
            </Button>
          ) : null}
          <CharacterAddMenu
            disabled={listBusy}
            themeStyle={themeStyle}
            onSelectManual={() =>
              onViewChange({
                kind: "edit",
                character: {
                  id: "",
                  name: "",
                  nicknames: [],
                  description: "",
                  archetype: null,
                  voice: null,
                  instructions: "",
                  source: null,
                },
              })
            }
            onSelectImport={(mode) => onViewChange({ kind: "import", mode })}
          />
        </div>
      }
      rows={settings.characters.map((character) => {
        const isNarrator = character.id === "narrator"
        return {
          id: character.id,
          leading: (
            <span
              aria-hidden="true"
              className="block size-2 rounded-full"
              style={{
                backgroundColor: narrationCharacterColor(character.id),
              }}
            />
          ),
          title: isNarrator ? t("narration.narrator") : character.name,
          description: describeCharacterVoice(character),
          selectable: !isNarrator,
        }
      })}
      mutating={listBusy}
      labels={{
        select: t("narration.select"),
        deselect: t("narration.deselect"),
        selected: (count) => t("narration.selected", { count }),
        deleteSelected: t("narration.deleteSelected"),
      }}
      onOpen={(id) => {
        const character = settings.characters.find((entry) => entry.id === id)
        if (character) onViewChange({ kind: "edit", character })
      }}
      onDelete={async (ids) => {
        await save.mutateAsync({
          ...settings,
          characters: settings.characters.filter(
            (character) =>
              character.id === "narrator" || !ids.includes(character.id),
          ),
        })
      }}
    >
      {error ? <FieldError>{error}</FieldError> : null}
      {needsMerge ? (
        <CharacterMergeNotice
          pending={previewMerge.isPending}
          onAutoMerge={() =>
            previewMerge.mutate(true, {
              onSuccess: (plan) => onViewChange({ kind: "merge", plan }),
            })
          }
          onManualMerge={() =>
            previewMerge.mutate(false, {
              onSuccess: (plan) => onViewChange({ kind: "merge", plan }),
            })
          }
        />
      ) : null}
    </ReaderItemList>
  )
}

export function NarrationCharacterList({
  book,
  config,
  readingVoice,
  themeStyle,
  settings,
  save,
  autoCast,
  autoCastProgress,
  cancelAutoCast,
  previewMerge,
  merge,
  error,
  onSubviewChange,
  onClose,
  findIntroductions,
}: {
  book: NarrationBook
  config: TtsConfigDto
  readingVoice: TtsVoiceRefDto
  themeStyle?: CSSProperties
  settings: BookNarrationSettingsDto
  save: Narration["save"]
  autoCast: Narration["autoCast"]
  autoCastProgress: string
  cancelAutoCast: () => void
  previewMerge: Narration["previewMerge"]
  merge: Narration["merge"]
  error?: string
  onSubviewChange?: (view: NarrationSubview | null) => void
  onClose: () => void
  findIntroductions?: () => Promise<CharacterIntroduction[]>
}) {
  const { t } = useTranslation()
  const [view, setView] = useState<CharacterView>({ kind: "list" })
  const { formatVoice, describeCharacterVoice } = useDesktopVoiceFormatter(
    settings,
    config,
  )
  const title = characterViewTitle(view, t)
  const isList = view.kind === "list"
  const isAutoCast = view.kind === "autocast"
  const cancelAutoCastRef = useRef(cancelAutoCast)
  cancelAutoCastRef.current = cancelAutoCast
  useEffect(() => {
    onSubviewChange?.({
      title,
      onBack: isList
        ? onClose
        : () => {
            if (isAutoCast) cancelAutoCastRef.current()
            setView({ kind: "list" })
          },
    })
  }, [title, isList, isAutoCast, onClose, onSubviewChange])
  useEffect(() => () => onSubviewChange?.(null), [onSubviewChange])

  const commit = (characters: BookCharacterDto[]) =>
    save.mutate(
      { ...settings, characters },
      { onSuccess: () => setView({ kind: "list" }) },
    )

  if (view.kind === "list") {
    return (
      <NarrationCharacterListView
        settings={settings}
        themeStyle={themeStyle}
        error={error}
        save={save}
        previewMerge={previewMerge}
        describeCharacterVoice={describeCharacterVoice}
        onViewChange={setView}
      />
    )
  }

  if (view.kind === "autocast") {
    return (
      <NarrationAutoCastPanel
        book={book}
        config={config}
        themeStyle={themeStyle}
        autoCast={autoCast}
        autoCastProgress={autoCastProgress}
        cancelAutoCast={cancelAutoCast}
        formatVoice={formatVoice}
        onDone={() => setView({ kind: "list" })}
        onCancel={() => setView({ kind: "list" })}
      />
    )
  }

  if (view.kind === "edit") {
    return (
      <CharacterEditor
        key={view.character.id || "new"}
        character={view.character}
        config={config}
        readingVoice={readingVoice}
        themeStyle={themeStyle}
        saving={save.isPending}
        error={error}
        onCancel={() => setView({ kind: "list" })}
        onSave={(value) =>
          commit(
            view.character.id
              ? settings.characters.map((entry) =>
                  entry.id === view.character.id ? value : entry,
                )
              : [...settings.characters, value],
          )
        }
      />
    )
  }

  return (
    <ReaderSidePanelScrollArea className={READER_SETTINGS_CONTENT_CLASS}>
      {error ? <FieldError>{error}</FieldError> : null}
      <div style={themeStyle}>
        {view.kind === "merge" ? (
          <NarrationMergeEditor
            themeStyle={themeStyle}
            settings={settings}
            plan={view.plan}
            onChange={(plan) => setView({ kind: "merge", plan })}
            onCancel={() => setView({ kind: "list" })}
            saving={merge.isPending}
            onSave={() =>
              merge.mutate(view.plan, {
                onSuccess: () => setView({ kind: "list" }),
              })
            }
          />
        ) : (
          <CharacterImportPanel
            key={view.mode}
            book={book}
            mode={view.mode}
            findIntroductions={findIntroductions}
            saving={save.isPending}
            onImport={(characters) =>
              commit([
                ...settings.characters.map((character) => {
                  const replacement = characters.find(
                    (candidate) => candidate.id === character.id,
                  )
                  return replacement
                    ? {
                        ...character,
                        name: replacement.name,
                        nicknames: replacement.nicknames,
                        description: replacement.description,
                        source: replacement.source,
                      }
                    : character
                }),
                ...characters.filter((candidate) => !candidate.id),
              ])
            }
          />
        )}
      </div>
    </ReaderSidePanelScrollArea>
  )
}
