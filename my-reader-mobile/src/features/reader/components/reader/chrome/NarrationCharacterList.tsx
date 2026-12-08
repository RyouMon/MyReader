import {
  autoAssignCharacterVoices,
  classifyBookCharacters,
  countBookCharacterMentions,
  narrationCharacterColor,
  pickSupportingVoices,
  type AutoCastVoiceCandidate,
} from "@my-reader/tools/narration-plan"
import { characterVoiceLabel } from "@my-reader/tools/tts-voice-names"
import { useQueries, useQuery } from "@tanstack/react-query"
import { tts as readiumTts } from "@my-reader/readium"
import { listTtsVoices, type MobileTtsConfig } from "@/src/services/core/tts"
import { useEffect, useMemo, useState, type ReactNode } from "react"
import { useTranslation } from "react-i18next"
import { Button } from "@/src/components"
import { NativeSelectMenu } from "@/src/components/ui/native-select-menu"
import { PlatformIcon } from "@/src/components/ui/platform-icon"
import { StatusBadge } from "@/src/components/ui/status-badge"
import { showAlertWithStatusBarRestore } from "@/src/constants/alert-with-status-bar"
import {
  readerFormColors,
  type ReaderChromePalette,
} from "@/src/design/reader-chrome-palette"
import type {
  BookCharacter,
  NarrationVoice,
  SupportingVoices,
} from "@/src/services/core/narration"
import { Pressable, Text, View } from "@/tw"
import { ReaderChoiceRow } from "./ReaderChoiceRow"
import { ReaderSheetPage } from "./ReaderSheetPage"
import { ReaderListManagementBar } from "./ReaderListSelectionControls"
import type { CharacterImportMode } from "./NarrationCharacterImport"

type SupportingSlot = "male" | "female"

function mobileVoiceKey(voice?: NarrationVoice | null): string | null {
  if (!voice) return null
  return voice.engine === "provider"
    ? `provider:${voice.profileId ?? ""}:${voice.voiceId}`
    : `system:${voice.voiceId}`
}

async function loadMobileAutoCastCandidates(
  config: MobileTtsConfig,
  readingVoice?: NarrationVoice,
): Promise<AutoCastVoiceCandidate<NarrationVoice>[]> {
  const preferredId =
    readingVoice?.engine === "provider"
      ? readingVoice.profileId
      : config.defaultEngine.kind === "provider"
        ? config.defaultEngine.profileId
        : undefined
  const orderedProfiles = preferredId
    ? [
        ...config.profiles.filter((profile) => profile.id === preferredId),
        ...config.profiles.filter((profile) => profile.id !== preferredId),
      ]
    : config.profiles
  const lists = await Promise.all(
    orderedProfiles.map(async (profile) => {
      try {
        const listed = await listTtsVoices(profile.id)
        return listed.map((voice) => ({
          key: `provider:${profile.id}:${voice.id}`,
          voice: {
            engine: "provider",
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
  const system = await readiumTts.getSystemVoices()
  return system.map((voice) => ({
    key: `system:${voice.id}`,
    voice: { engine: "system", voiceId: voice.id },
    name: voice.name,
  }))
}

function SupportingVoicesCard({
  supportingVoices,
  palette,
  disabled,
  formatVoice,
  onSelect,
}: {
  supportingVoices?: SupportingVoices
  palette: ReaderChromePalette
  disabled: boolean
  formatVoice: (voice?: NarrationVoice) => string
  onSelect: (slot: SupportingSlot) => void
}) {
  const { t } = useTranslation()
  const slots: { slot: SupportingSlot; title: string }[] = [
    { slot: "male", title: t("narration.supportingMale") },
    { slot: "female", title: t("narration.supportingFemale") },
  ]
  return (
    <View
      className="mt-3 pt-3"
      style={{ borderTopWidth: 1, borderTopColor: palette.border }}
    >
      <Text
        className="px-4 pb-1 text-xs font-medium"
        style={{ color: palette.textMuted }}
      >
        {t("narration.supportingVoices")}
      </Text>
      {slots.map(({ slot, title }) => (
        <ReaderChoiceRow
          key={slot}
          title={title}
          detail={formatVoice(supportingVoices?.[slot])}
          disabled={disabled}
          palette={palette}
          onPress={() => onSelect(slot)}
        />
      ))}
    </View>
  )
}

function CollapsibleCharacterTier({
  title,
  open,
  palette,
  onToggle,
  children,
}: {
  title: string
  open: boolean
  palette: ReaderChromePalette
  onToggle: () => void
  children: ReactNode
}) {
  return (
    <View
      className="mt-3 pt-2"
      style={{ borderTopWidth: 1, borderTopColor: palette.border }}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={title}
        className="min-h-11 flex-row items-center justify-between px-4 py-2"
        onPress={onToggle}
      >
        <Text
          className="text-sm font-medium"
          style={{ color: palette.textMuted }}
        >
          {title}
        </Text>
        <PlatformIcon
          name={
            open
              ? { ios: "chevron.up", android: "keyboard-arrow-up" }
              : { ios: "chevron.down", android: "keyboard-arrow-down" }
          }
          size={18}
          color={palette.textFaint}
        />
      </Pressable>
      {open ? <View>{children}</View> : null}
    </View>
  )
}

function computeMobileAutoCast(
  characters: BookCharacter[],
  classified: ReturnType<typeof classifyBookCharacters<BookCharacter>>,
  mentions: ReadonlyMap<string, number> | null,
  supportingVoices: SupportingVoices | undefined,
  candidates: readonly AutoCastVoiceCandidate<NarrationVoice>[],
  readingVoice?: NarrationVoice,
): {
  characters: BookCharacter[]
  supportingVoices?: SupportingVoices
  changed: boolean
} {
  const narratorVoiceKey = mobileVoiceKey(
    classified.narrator?.voice ?? readingVoice,
  )
  const eligibleIds = mentions
    ? new Set(classified.main.map((c) => c.id))
    : undefined
  const { characters: updated, assignedCount } = autoAssignCharacterVoices(
    characters,
    candidates,
    {
      narratorVoiceKey,
      getVoiceKey: mobileVoiceKey,
      eligibleIds,
    },
  )
  const hasSecondaryRoles =
    classified.minor.length > 0 || classified.absent.length > 0
  if (!hasSecondaryRoles) {
    return { characters: updated, supportingVoices, changed: assignedCount > 0 }
  }
  const usedVoiceKeys = new Set(
    updated
      .map((c) => mobileVoiceKey(c.voice))
      .filter((key): key is string => Boolean(key)),
  )
  const supporting = pickSupportingVoices(candidates, {
    narratorVoiceKey,
    usedVoiceKeys,
    existing: supportingVoices,
  })
  return {
    characters: updated,
    supportingVoices: {
      male: supporting.male ?? undefined,
      female: supporting.female ?? undefined,
    },
    changed: assignedCount > 0 || supporting.changed,
  }
}

function CharacterListRow({
  character,
  mentionCount,
  detail,
  managing,
  isSelected,
  listBusy,
  palette,
  onSelect,
  onEdit,
}: {
  character: BookCharacter
  mentionCount?: number
  detail: string
  managing: boolean
  isSelected: boolean
  listBusy: boolean
  palette: ReaderChromePalette
  onSelect: (id: string) => void
  onEdit: (character: BookCharacter) => void
}) {
  const { t } = useTranslation()
  const isNarrator = character.id === "narrator"
  const badge =
    !isNarrator && mentionCount !== undefined ? (
      <StatusBadge
        label={
          mentionCount > 0
            ? t("narration.mentionsCount", { count: mentionCount })
            : t("narration.notInBook")
        }
        emphasized={false}
        colors={readerFormColors(palette)}
      />
    ) : null
  return (
    <ReaderChoiceRow
      leading={
        <View
          className="h-2.5 w-2.5 rounded-full"
          style={{ backgroundColor: narrationCharacterColor(character.id) }}
        />
      }
      title={isNarrator ? t("narration.narrator") : character.name}
      badge={badge}
      detail={detail}
      selected={managing ? isSelected : undefined}
      disabled={listBusy || (managing && isNarrator)}
      palette={palette}
      onPress={() => (managing ? onSelect(character.id) : onEdit(character))}
    />
  )
}

function NarrationSecondarySections({
  classified,
  mentions,
  supportingVoices,
  showSupporting,
  palette,
  listBusy,
  minorOpen,
  absentOpen,
  onToggleMinor,
  onToggleAbsent,
  formatVoice,
  onEditSupporting,
  renderRow,
}: {
  classified: ReturnType<typeof classifyBookCharacters<BookCharacter>>
  mentions: ReadonlyMap<string, number> | null
  supportingVoices?: SupportingVoices
  showSupporting: boolean
  palette: ReaderChromePalette
  listBusy: boolean
  minorOpen: boolean
  absentOpen: boolean
  onToggleMinor: () => void
  onToggleAbsent: () => void
  formatVoice: (voice?: NarrationVoice) => string
  onEditSupporting?: (slot: SupportingSlot) => void
  renderRow: (character: BookCharacter) => ReactNode
}) {
  const { t } = useTranslation()
  return (
    <>
      {showSupporting && onEditSupporting ? (
        <SupportingVoicesCard
          supportingVoices={supportingVoices}
          palette={palette}
          disabled={listBusy}
          formatVoice={formatVoice}
          onSelect={onEditSupporting}
        />
      ) : null}
      {mentions && classified.minor.length > 0 ? (
        <CollapsibleCharacterTier
          title={t("narration.minorCharacters", {
            count: classified.minor.length,
          })}
          open={minorOpen}
          palette={palette}
          onToggle={onToggleMinor}
        >
          {classified.minor.map(renderRow)}
        </CollapsibleCharacterTier>
      ) : null}
      {mentions && classified.absent.length > 0 ? (
        <CollapsibleCharacterTier
          title={t("narration.absentCharacters", {
            count: classified.absent.length,
          })}
          open={absentOpen}
          palette={palette}
          onToggle={onToggleAbsent}
        >
          {classified.absent.map(renderRow)}
        </CollapsibleCharacterTier>
      ) : null}
    </>
  )
}

function collectMobileVoiceInfo(
  characters: readonly BookCharacter[],
  supportingVoices?: SupportingVoices,
) {
  const voices = [
    ...characters.map((c) => c.voice),
    supportingVoices?.male,
    supportingVoices?.female,
  ]
  const profileIds = [
    ...new Set(
      voices.flatMap((voice) =>
        voice?.engine === "provider" && voice.profileId
          ? [voice.profileId]
          : [],
      ),
    ),
  ]
  const hasSystem = voices.some((voice) => voice?.engine === "system")
  return { profileIds, hasSystem }
}

function shouldOfferMobileAutoCast(
  classified: ReturnType<typeof classifyBookCharacters<BookCharacter>>,
  supportingVoices: SupportingVoices | undefined,
  hasAutoAssign: boolean,
): boolean {
  if (!hasAutoAssign) return false
  if (classified.main.some((character) => !character.voice)) return true
  const hasSecondary =
    classified.minor.length > 0 || classified.absent.length > 0
  return hasSecondary && (!supportingVoices?.male || !supportingVoices?.female)
}

export function NarrationCharacterList({
  characters,
  supportingVoices,
  storyCorpus,
  config,
  readingVoice,
  palette,
  busy,
  hasPublication,
  errorNode,
  onEdit,
  onEditSupporting,
  onImport,
  onDelete,
  onAutoAssign,
}: {
  config: MobileTtsConfig
  readingVoice?: NarrationVoice
  characters: BookCharacter[]
  supportingVoices?: SupportingVoices
  storyCorpus?: string
  palette: ReaderChromePalette
  busy: boolean
  hasPublication: boolean
  errorNode: ReactNode
  onEdit: (character: BookCharacter) => void
  onEditSupporting?: (slot: SupportingSlot) => void
  onImport: (mode: CharacterImportMode) => void
  onDelete: (characters: BookCharacter[]) => void
  onAutoAssign?: (
    characters: BookCharacter[],
    supportingVoices?: SupportingVoices,
  ) => void
}) {
  const { t, i18n } = useTranslation()
  const { profileIds, hasSystem } = collectMobileVoiceInfo(
    characters,
    supportingVoices,
  )
  const voiceQueries = useQueries({
    queries: profileIds.map((id) => ({
      queryKey: ["narration-voices", id],
      queryFn: () => listTtsVoices(id),
    })),
  })
  const providerVoices = Object.fromEntries(
    profileIds.map((id, index) => [id, voiceQueries[index]?.data ?? []]),
  )
  const systemVoices = useQuery({
    queryKey: ["narration-voices", "system"],
    queryFn: () => readiumTts.getSystemVoices(),
    enabled: hasSystem,
  })
  const [managing, setManaging] = useState(false)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [autoCasting, setAutoCasting] = useState(false)
  const [minorOpen, setMinorOpen] = useState(false)
  const [absentOpen, setAbsentOpen] = useState(false)
  useEffect(() => {
    setManaging(false)
    setSelected(new Set())
  }, [characters])

  const mentions = useMemo(
    () =>
      storyCorpus ? countBookCharacterMentions(characters, storyCorpus) : null,
    [characters, storyCorpus],
  )
  const classified = useMemo(
    () => classifyBookCharacters(characters, mentions),
    [characters, mentions],
  )
  const hasSupportingPool = Boolean(
    supportingVoices?.male || supportingVoices?.female,
  )
  const hasSecondaryRoles =
    classified.minor.length > 0 || classified.absent.length > 0
  const canAutoCast = shouldOfferMobileAutoCast(
    classified,
    supportingVoices,
    Boolean(onAutoAssign),
  )
  const listBusy = busy || autoCasting

  const formatVoice = (voice?: NarrationVoice) =>
    characterVoiceLabel(
      voice,
      config.profiles,
      {
        defaultModel: t("narration.defaultModel"),
        system: t("narration.system"),
      },
      {
        systemVoices: systemVoices.data,
        providerVoices,
        locale: i18n?.resolvedLanguage || i18n?.language,
      },
    )

  const describeCharacterVoice = (character: BookCharacter) =>
    !character.voice && character.id !== "narrator" && hasSupportingPool
      ? t("narration.supportingPool")
      : formatVoice(character.voice)

  const handleAutoCast = async () => {
    if (!onAutoAssign) return
    setAutoCasting(true)
    try {
      const candidates = await loadMobileAutoCastCandidates(
        config,
        readingVoice,
      )
      const result = computeMobileAutoCast(
        characters,
        classified,
        mentions,
        supportingVoices,
        candidates,
        readingVoice,
      )
      if (result.changed)
        onAutoAssign(result.characters, result.supportingVoices)
    } finally {
      setAutoCasting(false)
    }
  }

  const removable = characters.filter(
    (character) => character.id !== "narrator",
  )
  const selectedCharacters = removable.filter((character) =>
    selected.has(character.id),
  )
  const select = (id: string) =>
    setSelected((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  const add = (mode: string) => {
    if (mode === "manual")
      onEdit({
        id: "",
        name: "",
        nicknames: [],
        description: "",
        instructions: "",
      })
    else onImport(mode as CharacterImportMode)
  }

  const renderCharacterRow = (character: BookCharacter) => (
    <CharacterListRow
      key={character.id}
      character={character}
      mentionCount={mentions?.get(character.id)}
      detail={describeCharacterVoice(character)}
      managing={managing}
      isSelected={selected.has(character.id)}
      listBusy={listBusy}
      palette={palette}
      onSelect={select}
      onEdit={onEdit}
    />
  )

  const primaryCharacters = [
    ...(classified.narrator ? [classified.narrator] : []),
    ...classified.main,
  ]
  const visibleRows =
    managing || !mentions
      ? [...primaryCharacters, ...classified.minor, ...classified.absent]
      : primaryCharacters
  const showSupporting =
    Boolean(onEditSupporting) &&
    (hasSecondaryRoles || hasSupportingPool || characters.length > 5)

  return (
    <ReaderSheetPage
      footer={
        <ReaderListManagementBar
          kind="characters"
          palette={palette}
          managing={managing}
          mutationDisabled={listBusy}
          deletionDisabled={listBusy || selectedCharacters.length === 0}
          selectedCount={selectedCharacters.length}
          totalCount={removable.length}
          toggleManagement={() => {
            setManaging(!managing)
            setSelected(new Set())
          }}
          toggleAll={() =>
            setSelected(
              selectedCharacters.length === removable.length
                ? new Set()
                : new Set(removable.map((character) => character.id)),
            )
          }
          deleteSelected={() =>
            showAlertWithStatusBarRestore(
              t("narration.deleteSelected"),
              t("narration.selected", { count: selectedCharacters.length }),
              [
                { text: t("common.cancel"), style: "cancel" },
                {
                  text: t("common.delete"),
                  style: "destructive",
                  onPress: () =>
                    onDelete(
                      characters.filter(
                        (character) =>
                          character.id === "narrator" ||
                          !selected.has(character.id),
                      ),
                    ),
                },
              ],
            )
          }
          trailingAction={
            <NativeSelectMenu
              label={t("narration.add")}
              disabled={listBusy}
              isAnchoredToRight
              actions={[
                { id: "manual", title: t("narration.manualAdd") },
                {
                  id: "book",
                  title: t("narration.fromBook"),
                  attributes: { disabled: !hasPublication },
                },
                { id: "encyclopedia", title: t("narration.import") },
              ]}
              onSelect={add}
            >
              {(open) => (
                <Button
                  title={t("narration.add")}
                  variant="ghost"
                  icon={{ ios: "plus", android: "add" }}
                  colors={{
                    textColor: palette.accentText,
                    underlayColor: palette.segmentActive,
                  }}
                  disabled={listBusy}
                  onPress={open}
                />
              )}
            </NativeSelectMenu>
          }
        />
      }
    >
      {errorNode}
      {canAutoCast && !managing ? (
        <View className="mb-2 items-start">
          <Button
            title={t("narration.autoAssignVoices")}
            variant="ghost"
            icon={{ ios: "wand.and.stars", android: "auto-fix-high" }}
            loading={autoCasting}
            disabled={listBusy}
            colors={{
              textColor: palette.accentText,
              underlayColor: palette.segmentActive,
            }}
            onPress={() => void handleAutoCast()}
          />
        </View>
      ) : null}
      <View>{visibleRows.map(renderCharacterRow)}</View>
      {!managing ? (
        <NarrationSecondarySections
          classified={classified}
          mentions={mentions}
          supportingVoices={supportingVoices}
          showSupporting={showSupporting}
          palette={palette}
          listBusy={listBusy}
          minorOpen={minorOpen}
          absentOpen={absentOpen}
          onToggleMinor={() => setMinorOpen((current) => !current)}
          onToggleAbsent={() => setAbsentOpen((current) => !current)}
          formatVoice={formatVoice}
          onEditSupporting={onEditSupporting}
          renderRow={renderCharacterRow}
        />
      ) : null}
    </ReaderSheetPage>
  )
}
