import {
  autoAssignCharacterVoices,
  classifyBookCharacters,
  countBookCharacterMentions,
  narrationCharacterColor,
  pickSupportingVoices,
  type AutoCastVoiceCandidate,
} from "@my-reader/tools/narration-plan"
import { characterVoiceLabel } from "@my-reader/tools/tts-voice-names"
import { useSystemTtsVoices } from "@/hooks/useSystemTtsVoices"
import { useQueries } from "@tanstack/react-query"
import { api } from "@/lib/tauri-api"
import { useEffect, useMemo, useState, type CSSProperties } from "react"
import { useTranslation } from "react-i18next"
import type { TFunction } from "i18next"
import { BookOpen, Globe, PenLine, Plus, Users, Wand2 } from "lucide-react"
import { CollapsibleSection } from "@/components/common/CollapsibleSection"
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
  SupportingVoicesDto,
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
type SupportingSlot = "male" | "female"
type CharacterView =
  | { kind: "list" }
  | { kind: "edit"; character: BookCharacterDto }
  | { kind: "supporting"; slot: SupportingSlot }
  | { kind: "import"; mode: CharacterImportMode }
  | { kind: "merge"; plan: NarrationMergePlanDto }

function characterViewTitle(view: CharacterView, t: TFunction): string {
  switch (view.kind) {
    case "list":
      return t("narration.characters")
    case "merge":
      return t("narration.merge")
    case "supporting":
      return t(
        view.slot === "male"
          ? "narration.supportingMale"
          : "narration.supportingFemale",
      )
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

function SupportingVoicesSection({
  supportingVoices,
  disabled,
  formatVoice,
  onSelect,
}: {
  supportingVoices?: SupportingVoicesDto | null
  disabled: boolean
  formatVoice: (voice: TtsVoiceRefDto | null | undefined) => string
  onSelect: (slot: SupportingSlot) => void
}) {
  const { t } = useTranslation()
  const slots: { slot: SupportingSlot; label: string }[] = [
    { slot: "male", label: t("narration.supportingMale") },
    { slot: "female", label: t("narration.supportingFemale") },
  ]
  return (
    <div className="mt-4 border-t border-border/60 pt-3">
      <div className="mb-1 flex items-center gap-1.5 px-2 text-xs font-medium text-reader-chrome-muted">
        <Users className="size-3.5 shrink-0" aria-hidden="true" />
        <span>{t("narration.supportingVoices")}</span>
      </div>
      <ul className="space-y-0.5">
        {slots.map(({ slot, label }) => (
          <li key={slot}>
            <button
              type="button"
              disabled={disabled}
              className="reader-chrome-toc-item flex w-full min-w-0 flex-col rounded-md px-2 py-2 text-start transition-colors disabled:opacity-50"
              onClick={() => onSelect(slot)}
            >
              <span className="truncate text-sm font-medium leading-5">
                {label}
              </span>
              <span className="mt-0.5 truncate text-xs leading-4 text-reader-chrome-muted">
                {formatVoice(supportingVoices?.[slot])}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}

function CollapsedCharacterGroup({
  title,
  characters,
  mentions,
  open,
  disabled,
  describeVoice,
  onOpenChange,
  onSelect,
}: {
  title: string
  characters: readonly BookCharacterDto[]
  mentions: ReadonlyMap<string, number> | null
  open: boolean
  disabled: boolean
  describeVoice: (character: BookCharacterDto) => string
  onOpenChange: (open: boolean) => void
  onSelect: (character: BookCharacterDto) => void
}) {
  const { t } = useTranslation()
  if (characters.length === 0) return null
  return (
    <div className="mt-3 border-t border-border/60 pt-2">
      <CollapsibleSection title={title} open={open} onOpenChange={onOpenChange}>
        <ul className="space-y-0.5">
          {characters.map((character) => {
            const count = mentions?.get(character.id) ?? 0
            return (
              <li key={character.id}>
                <button
                  type="button"
                  disabled={disabled}
                  className="reader-chrome-toc-item flex w-full min-w-0 flex-col rounded-md px-2 py-2 text-start transition-colors disabled:opacity-50"
                  onClick={() => onSelect(character)}
                >
                  <span className="flex min-w-0 items-center justify-between gap-2">
                    <span className="flex min-w-0 flex-1 items-center gap-2 text-sm font-medium leading-5">
                      <span
                        aria-hidden="true"
                        className="block size-2 shrink-0 rounded-full"
                        style={{
                          backgroundColor: narrationCharacterColor(
                            character.id,
                          ),
                        }}
                      />
                      <span className="truncate">{character.name}</span>
                    </span>
                    {mentions ? (
                      <span className="shrink-0 text-xs tabular-nums text-reader-chrome-muted">
                        {count > 0
                          ? t("narration.mentionsCount", { count })
                          : t("narration.notInBook")}
                      </span>
                    ) : null}
                  </span>
                  <span className="mt-0.5 truncate text-xs leading-4 text-reader-chrome-muted">
                    {describeVoice(character)}
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
      </CollapsibleSection>
    </div>
  )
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

function computeDesktopAutoCast(
  settings: BookNarrationSettingsDto,
  classified: ReturnType<typeof classifyBookCharacters<BookCharacterDto>>,
  mentions: ReadonlyMap<string, number> | null,
  candidates: readonly AutoCastVoiceCandidate<TtsVoiceRefDto>[],
  readingVoice: TtsVoiceRefDto,
): {
  characters: BookCharacterDto[]
  supportingVoices: SupportingVoicesDto | null | undefined
  changed: boolean
} {
  const narratorVoiceKey = voiceRefKey(
    classified.narrator?.voice ?? readingVoice,
  )
  const eligibleIds = mentions
    ? new Set(classified.main.map((c) => c.id))
    : undefined
  const { characters, assignedCount } = autoAssignCharacterVoices(
    settings.characters,
    candidates,
    {
      narratorVoiceKey,
      getVoiceKey: voiceRefKey,
      eligibleIds,
    },
  )
  const hasSecondaryRoles =
    classified.minor.length > 0 || classified.absent.length > 0
  if (!hasSecondaryRoles) {
    return {
      characters,
      supportingVoices: settings.supportingVoices,
      changed: assignedCount > 0,
    }
  }
  const usedVoiceKeys = new Set(
    characters
      .map((c) => voiceRefKey(c.voice))
      .filter((key): key is string => Boolean(key)),
  )
  const supporting = pickSupportingVoices(candidates, {
    narratorVoiceKey,
    usedVoiceKeys,
    existing: settings.supportingVoices,
  })
  return {
    characters,
    supportingVoices: { male: supporting.male, female: supporting.female },
    changed: assignedCount > 0 || supporting.changed,
  }
}

function DesktopSecondarySections({
  showSupporting,
  showSecondary,
  supportingVoices,
  classified,
  mentions,
  minorOpen,
  absentOpen,
  listBusy,
  formatVoice,
  describeCharacterVoice,
  onMinorOpenChange,
  onAbsentOpenChange,
  onViewChange,
}: {
  showSupporting: boolean
  showSecondary: boolean
  supportingVoices?: SupportingVoicesDto | null
  classified: ReturnType<typeof classifyBookCharacters<BookCharacterDto>>
  mentions: ReadonlyMap<string, number> | null
  minorOpen: boolean
  absentOpen: boolean
  listBusy: boolean
  formatVoice: (voice: TtsVoiceRefDto | null | undefined) => string
  describeCharacterVoice: (character: BookCharacterDto) => string
  onMinorOpenChange: (open: boolean) => void
  onAbsentOpenChange: (open: boolean) => void
  onViewChange: (view: CharacterView) => void
}) {
  const { t } = useTranslation()
  return (
    <>
      {showSupporting ? (
        <SupportingVoicesSection
          supportingVoices={supportingVoices}
          disabled={listBusy}
          formatVoice={formatVoice}
          onSelect={(slot) => onViewChange({ kind: "supporting", slot })}
        />
      ) : null}
      {showSecondary ? (
        <>
          <CollapsedCharacterGroup
            title={t("narration.minorCharacters", {
              count: classified.minor.length,
            })}
            characters={classified.minor}
            mentions={mentions}
            open={minorOpen}
            disabled={listBusy}
            describeVoice={describeCharacterVoice}
            onOpenChange={onMinorOpenChange}
            onSelect={(character) => onViewChange({ kind: "edit", character })}
          />
          <CollapsedCharacterGroup
            title={t("narration.absentCharacters", {
              count: classified.absent.length,
            })}
            characters={classified.absent}
            mentions={mentions}
            open={absentOpen}
            disabled={listBusy}
            describeVoice={describeCharacterVoice}
            onOpenChange={onAbsentOpenChange}
            onSelect={(character) => onViewChange({ kind: "edit", character })}
          />
        </>
      ) : null}
    </>
  )
}

function buildDesktopCharacterRow(
  character: BookCharacterDto,
  mentions: ReadonlyMap<string, number> | null,
  description: string,
  t: TFunction,
) {
  const isNarrator = character.id === "narrator"
  const count = mentions?.get(character.id) ?? 0
  const trailing =
    mentions && !isNarrator
      ? count > 0
        ? t("narration.mentionsCount", { count })
        : t("narration.notInBook")
      : undefined
  return {
    id: character.id,
    leading: (
      <span
        aria-hidden="true"
        className="block size-2 rounded-full"
        style={{ backgroundColor: narrationCharacterColor(character.id) }}
      />
    ),
    title: isNarrator ? t("narration.narrator") : character.name,
    trailing,
    description,
    selectable: !isNarrator,
  }
}

function desktopVoiceProfileIds(settings: BookNarrationSettingsDto): string[] {
  const voices = [
    ...settings.characters.map((c) => c.voice),
    settings.supportingVoices?.male,
    settings.supportingVoices?.female,
  ]
  return [
    ...new Set(
      voices.flatMap((voice) =>
        voice?.engine === "provider" ? [voice.profileId] : [],
      ),
    ),
  ]
}

function shouldOfferDesktopAutoCast(
  classified: ReturnType<typeof classifyBookCharacters<BookCharacterDto>>,
  supportingVoices: SupportingVoicesDto | null | undefined,
  hasVoices: boolean,
): boolean {
  if (!hasVoices) return false
  if (classified.main.some((character) => !character.voice)) return true
  const hasSecondary =
    classified.minor.length > 0 || classified.absent.length > 0
  return hasSecondary && (!supportingVoices?.male || !supportingVoices?.female)
}

function visibleDesktopCharacters(
  classified: ReturnType<typeof classifyBookCharacters<BookCharacterDto>>,
  showAll: boolean,
): BookCharacterDto[] {
  const primary = [
    ...(classified.narrator ? [classified.narrator] : []),
    ...classified.main,
  ]
  return showAll
    ? [...primary, ...classified.minor, ...classified.absent]
    : primary
}

function NarrationCharacterListView({
  settings,
  config,
  readingVoice,
  themeStyle,
  storyCorpus,
  error,
  save,
  previewMerge,
  onCommit,
  onViewChange,
}: {
  settings: BookNarrationSettingsDto
  config: TtsConfigDto
  readingVoice: TtsVoiceRefDto
  themeStyle?: CSSProperties
  storyCorpus?: string
  error?: string
  save: Narration["save"]
  previewMerge: Narration["previewMerge"]
  onCommit: (
    characters: BookCharacterDto[],
    supportingVoices?: SupportingVoicesDto | null,
  ) => void
  onViewChange: (view: CharacterView) => void
}) {
  const { t, i18n } = useTranslation()
  const systemVoices = useSystemTtsVoices()
  const profileIds = desktopVoiceProfileIds(settings)
  const voiceQueries = useQueries({
    queries: profileIds.map((id) => ({
      queryKey: ["narration-voices", id],
      queryFn: () => api.listTtsVoices(id),
    })),
  })
  const providerVoices = Object.fromEntries(
    profileIds.map((id, index) => [id, voiceQueries[index]?.data ?? []]),
  )
  const [autoCasting, setAutoCasting] = useState(false)
  const [selectionMode, setSelectionMode] = useState(false)
  const [minorOpen, setMinorOpen] = useState(false)
  const [absentOpen, setAbsentOpen] = useState(false)

  const mentions = useMemo(
    () =>
      storyCorpus
        ? countBookCharacterMentions(settings.characters, storyCorpus)
        : null,
    [settings.characters, storyCorpus],
  )
  const classified = useMemo(
    () => classifyBookCharacters(settings.characters, mentions),
    [settings.characters, mentions],
  )
  const hasSupportingPool = Boolean(
    settings.supportingVoices?.male || settings.supportingVoices?.female,
  )
  const hasSecondaryRoles =
    classified.minor.length > 0 || classified.absent.length > 0
  const canAutoCast = shouldOfferDesktopAutoCast(
    classified,
    settings.supportingVoices,
    config.profiles.length > 0 || systemVoices.length > 0,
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

  const describeCharacterVoice = (character: BookCharacterDto) =>
    !character.voice && character.id !== "narrator" && hasSupportingPool
      ? t("narration.supportingPool")
      : formatVoice(character.voice)

  const handleAutoCast = async () => {
    setAutoCasting(true)
    try {
      const candidates = await loadAutoCastCandidates(
        config,
        readingVoice,
        systemVoices,
      )
      const result = computeDesktopAutoCast(
        settings,
        classified,
        mentions,
        candidates,
        readingVoice,
      )
      if (result.changed) onCommit(result.characters, result.supportingVoices)
    } finally {
      setAutoCasting(false)
    }
  }

  const needsMerge = settings.mergeSources.length > 0
  const listBusy =
    save.isPending || previewMerge.isPending || autoCasting || needsMerge
  const listCharacters = visibleDesktopCharacters(
    classified,
    selectionMode || !mentions,
  )
  const showSecondary = !selectionMode && !needsMerge
  const showSupporting =
    showSecondary &&
    (hasSecondaryRoles || hasSupportingPool || settings.characters.length > 5)

  return (
    <ReaderItemList
      themeStyle={themeStyle}
      hasHiddenSelectableRows={!selectionMode && hasSecondaryRoles}
      onSelectionModeChange={setSelectionMode}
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
      rows={listCharacters.map((character) =>
        buildDesktopCharacterRow(
          character,
          mentions,
          describeCharacterVoice(character),
          t,
        ),
      )}
      afterRows={
        <DesktopSecondarySections
          showSupporting={showSupporting}
          showSecondary={showSecondary}
          supportingVoices={settings.supportingVoices}
          classified={classified}
          mentions={mentions}
          minorOpen={minorOpen}
          absentOpen={absentOpen}
          listBusy={listBusy}
          formatVoice={formatVoice}
          describeCharacterVoice={describeCharacterVoice}
          onMinorOpenChange={setMinorOpen}
          onAbsentOpenChange={setAbsentOpen}
          onViewChange={onViewChange}
        />
      }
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
  previewMerge,
  merge,
  error,
  onSubviewChange,
  onClose,
  findIntroductions,
  storyCorpus,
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
  storyCorpus?: string
}) {
  const { t } = useTranslation()
  const [view, setView] = useState<CharacterView>({ kind: "list" })
  const title = characterViewTitle(view, t)
  const isList = view.kind === "list"
  useEffect(() => {
    onSubviewChange?.({
      title,
      onBack: isList ? onClose : () => setView({ kind: "list" }),
    })
  }, [title, isList, onClose, onSubviewChange])
  useEffect(() => () => onSubviewChange?.(null), [onSubviewChange])

  const commit = (
    characters: BookCharacterDto[],
    supportingVoices:
      | SupportingVoicesDto
      | null
      | undefined = settings.supportingVoices,
  ) =>
    save.mutate(
      { ...settings, characters, supportingVoices },
      { onSuccess: () => setView({ kind: "list" }) },
    )

  if (view.kind === "list") {
    return (
      <NarrationCharacterListView
        settings={settings}
        config={config}
        readingVoice={readingVoice}
        themeStyle={themeStyle}
        storyCorpus={storyCorpus}
        error={error}
        save={save}
        previewMerge={previewMerge}
        onCommit={commit}
        onViewChange={setView}
      />
    )
  }

  if (view.kind === "supporting") {
    const slotVoice = settings.supportingVoices?.[view.slot] ?? null
    return (
      <CharacterEditor
        key={`supporting-${view.slot}`}
        voiceOnly
        character={{
          id: `supporting:${view.slot}`,
          name: characterViewTitle(view, t),
          nicknames: [],
          description: "",
          voice: slotVoice,
          instructions: "",
          source: null,
        }}
        config={config}
        readingVoice={readingVoice}
        themeStyle={themeStyle}
        saving={save.isPending}
        error={error}
        onCancel={() => setView({ kind: "list" })}
        onSave={(value) =>
          commit(settings.characters, {
            male: settings.supportingVoices?.male ?? null,
            female: settings.supportingVoices?.female ?? null,
            [view.slot]: value.voice,
          })
        }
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
            storyCorpus={storyCorpus}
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
