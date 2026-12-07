import {
  autoAssignCharacterVoices,
  narrationCharacterColor,
  type AutoCastVoiceCandidate,
} from "@my-reader/tools/narration-plan"
import { characterVoiceLabel } from "@my-reader/tools/tts-voice-names"
import { useSystemTtsVoices } from "@/hooks/useSystemTtsVoices"
import { useQueries } from "@tanstack/react-query"
import { api } from "@/lib/tauri-api"
import { useEffect, useState, type CSSProperties } from "react"
import { useTranslation } from "react-i18next"
import type { TFunction } from "i18next"
import {
  BookOpen,
  FileText,
  Globe,
  PenLine,
  Plus,
  Sparkles,
  Wand2,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { FieldError } from "@/components/ui/field"
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from "@/components/ui/dropdown-menu"
import { ReaderItemList } from "@/components/reader/shared/ReaderItemList"
import {
  READER_SETTINGS_CONTENT_CLASS,
  ReaderSidePanelScrollArea,
} from "@/components/reader/shared/ReaderSidePanelChrome"
import type { useBookNarration } from "@/hooks/reader/use-book-narration"
import type {
  BookCharacterDto,
  BookNarrationSettingsDto,
  NarrationMergePlanDto,
  TtsConfigDto,
  TtsVoiceRefDto,
} from "@/lib/tauri-specta"
import type { CharacterIntroduction } from "@/lib/readium/characterIntroductions"
import type { NarrationBook, NarrationSubview } from "./BookNarrationSettings"
import { CharacterEditor } from "./CharacterEditor"
import {
  CharacterImportPanel,
  type CharacterImportMode,
} from "./CharacterImportPanel"
import { NarrationMergeEditor } from "./NarrationMergeEditor"

type Narration = ReturnType<typeof useBookNarration>
type CharacterView =
  | { kind: "list" }
  | { kind: "edit"; character: BookCharacterDto }
  | { kind: "import"; mode: CharacterImportMode }
  | { kind: "merge"; plan: NarrationMergePlanDto }

function characterViewTitle(view: CharacterView, t: TFunction): string {
  switch (view.kind) {
    case "list":
      return t("narration.characters")
    case "merge":
      return t("narration.merge")
    case "edit":
      return view.character.id === "narrator"
        ? t("narration.narrator")
        : view.character.name || t("narration.add")
    case "import":
      return {
        book: t("narration.fromBook"),
        story: t("narration.extractFromStory"),
        encyclopedia: t("narration.import"),
        prompt: t("narration.organize"),
      }[view.mode]
  }
}

function voiceRefKey(voice: TtsVoiceRefDto | null | undefined): string | null {
  if (!voice) return null
  return voice.engine === "provider"
    ? `provider:${voice.profileId}:${voice.voiceId}`
    : `system:${voice.voiceId}`
}

async function loadAutoCastCandidates(
  config: TtsConfigDto,
  readingVoice: TtsVoiceRefDto,
  systemVoices: readonly SpeechSynthesisVoice[],
): Promise<AutoCastVoiceCandidate<TtsVoiceRefDto>[]> {
  const preferredId =
    readingVoice.engine === "provider"
      ? readingVoice.profileId
      : config.defaultEngine.kind === "provider"
        ? config.defaultEngine.profileId
        : null
  const orderedProfiles = preferredId
    ? [
        ...config.profiles.filter((profile) => profile.id === preferredId),
        ...config.profiles.filter((profile) => profile.id !== preferredId),
      ]
    : config.profiles

  const lists = await Promise.all(
    orderedProfiles.map(async (profile) => {
      try {
        const listed = await api.listTtsVoices(profile.id)
        return listed.map((voice) => ({
          key: `provider:${profile.id}:${voice.id}`,
          voice: {
            engine: "provider" as const,
            profileId: profile.id,
            voiceId: voice.id,
          },
          name: profile.voiceNames?.[voice.id] ?? voice.name ?? voice.id,
          gender: voice.gender,
        }))
      } catch {
        return []
      }
    }),
  )
  const providerCandidates = lists.flat()
  if (providerCandidates.length > 0) return providerCandidates
  return systemVoices.map((voice) => ({
    key: `system:${voice.voiceURI}`,
    voice: { engine: "system" as const, voiceId: voice.voiceURI },
    name: voice.name,
  }))
}

export function NarrationCharacterList({
  book,
  config,
  readingVoice,
  themeStyle,
  settings,
  save,
  previewMerge,
  merge,
  error,
  onSubviewChange,
  onClose,
  findIntroductions,
  findStoryPassages,
}: {
  book: NarrationBook
  config: TtsConfigDto
  readingVoice: TtsVoiceRefDto
  themeStyle?: CSSProperties
  settings: BookNarrationSettingsDto
  save: Narration["save"]
  previewMerge: Narration["previewMerge"]
  merge: Narration["merge"]
  error?: string
  onSubviewChange?: (view: NarrationSubview | null) => void
  onClose: () => void
  findIntroductions?: () => Promise<CharacterIntroduction[]>
  findStoryPassages?: () => Promise<CharacterIntroduction[]>
}) {
  const { t, i18n } = useTranslation()
  const systemVoices = useSystemTtsVoices()
  const profileIds = [
    ...new Set(
      settings.characters.flatMap(({ voice }) =>
        voice?.engine === "provider" ? [voice.profileId] : [],
      ),
    ),
  ]
  const voiceQueries = useQueries({
    queries: profileIds.map((id) => ({
      queryKey: ["narration-voices", id],
      queryFn: () => api.listTtsVoices(id),
    })),
  })
  const providerVoices = Object.fromEntries(
    profileIds.map((id, index) => [id, voiceQueries[index]?.data ?? []]),
  )
  const [view, setView] = useState<CharacterView>({ kind: "list" })
  const [autoCasting, setAutoCasting] = useState(false)
  const title = characterViewTitle(view, t)
  const isList = view.kind === "list"
  useEffect(() => {
    onSubviewChange?.({
      title,
      onBack: isList ? onClose : () => setView({ kind: "list" }),
    })
  }, [title, isList, onClose, onSubviewChange])
  useEffect(() => () => onSubviewChange?.(null), [onSubviewChange])

  const commit = (characters: BookCharacterDto[]) =>
    save.mutate(
      { ...settings, characters },
      { onSuccess: () => setView({ kind: "list" }) },
    )

  const hasUnvoicedCharacters = settings.characters.some(
    (character) => character.id !== "narrator" && !character.voice,
  )
  const canAutoCast =
    hasUnvoicedCharacters &&
    (config.profiles.length > 0 || systemVoices.length > 0)
  const handleAutoCast = async () => {
    setAutoCasting(true)
    try {
      const candidates = await loadAutoCastCandidates(
        config,
        readingVoice,
        systemVoices,
      )
      const narrator = settings.characters.find((c) => c.id === "narrator")
      const { characters, assignedCount } = autoAssignCharacterVoices(
        settings.characters,
        candidates,
        {
          narratorVoiceKey: voiceRefKey(narrator?.voice ?? readingVoice),
          getVoiceKey: voiceRefKey,
        },
      )
      if (assignedCount > 0) commit(characters)
    } finally {
      setAutoCasting(false)
    }
  }

  if (view.kind === "list") {
    const needsMerge = settings.mergeSources.length > 0
    const listBusy =
      save.isPending || previewMerge.isPending || autoCasting || needsMerge
    return (
      <ReaderItemList
        themeStyle={themeStyle}
        footerActions={
          <div className="flex items-center gap-1">
            {canAutoCast && !needsMerge ? (
              <Button
                variant="ghost"
                size="sm"
                disabled={listBusy}
                onClick={() => void handleAutoCast()}
              >
                <Wand2 />
                {t("narration.autoAssignVoices")}
              </Button>
            ) : null}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="sm" disabled={listBusy}>
                  <Plus />
                  {t("narration.add")}
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent side="top" align="end" style={themeStyle}>
                <DropdownMenuItem
                  onSelect={() =>
                    setView({
                      kind: "edit",
                      character: {
                        id: "",
                        name: "",
                        nicknames: [],
                        description: "",
                        voice: null,
                        instructions: "",
                        source: null,
                      },
                    })
                  }
                >
                  <PenLine />
                  {t("narration.manualAdd")}
                </DropdownMenuItem>
                <DropdownMenuItem
                  onSelect={() => setView({ kind: "import", mode: "book" })}
                >
                  <BookOpen />
                  {t("narration.fromBook")}
                </DropdownMenuItem>
                {findStoryPassages ? (
                  <DropdownMenuItem
                    onSelect={() => setView({ kind: "import", mode: "story" })}
                  >
                    <FileText />
                    {t("narration.extractFromStory")}
                  </DropdownMenuItem>
                ) : null}
                <DropdownMenuItem
                  onSelect={() =>
                    setView({ kind: "import", mode: "encyclopedia" })
                  }
                >
                  <Globe />
                  {t("narration.import")}
                </DropdownMenuItem>
                <DropdownMenuItem
                  onSelect={() => setView({ kind: "import", mode: "prompt" })}
                >
                  <Sparkles />
                  {t("narration.organize")}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        }
        rows={settings.characters.map((character) => ({
          id: character.id,
          leading: (
            <span
              aria-hidden="true"
              className="block size-2 rounded-full"
              style={{ backgroundColor: narrationCharacterColor(character.id) }}
            />
          ),
          title:
            character.id === "narrator"
              ? t("narration.narrator")
              : character.name,
          description: characterVoiceLabel(
            character.voice,
            config.profiles,
            {
              defaultModel: t("narration.defaultModel"),
              system: t("narration.system"),
            },
            {
              providerVoices,
              locale: i18n?.resolvedLanguage || i18n?.language,
              systemVoices: systemVoices.map((voice) => ({
                id: voice.voiceURI,
                name: voice.name,
                language: voice.lang,
              })),
            },
          ),
          selectable: character.id !== "narrator",
        }))}
        mutating={listBusy}
        labels={{
          select: t("narration.select"),
          deselect: t("narration.deselect"),
          selected: (count) => t("narration.selected", { count }),
          deleteSelected: t("narration.deleteSelected"),
        }}
        onOpen={(id) => {
          const character = settings.characters.find((entry) => entry.id === id)
          if (character) setView({ kind: "edit", character })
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
          <div className="mb-3 flex flex-col gap-3">
            <p className="text-sm font-medium">{t("narration.merge")}</p>
            <Button
              disabled={previewMerge.isPending}
              onClick={() =>
                previewMerge.mutate(true, {
                  onSuccess: (plan) => setView({ kind: "merge", plan }),
                })
              }
            >
              {t("narration.autoMerge")}
            </Button>
            <Button
              variant="outline"
              disabled={previewMerge.isPending}
              onClick={() =>
                previewMerge.mutate(false, {
                  onSuccess: (plan) => setView({ kind: "merge", plan }),
                })
              }
            >
              {t("narration.manualMerge")}
            </Button>
          </div>
        ) : null}
      </ReaderItemList>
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
            findStoryPassages={findStoryPassages}
            onSwitchMode={(mode) => setView({ kind: "import", mode })}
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
