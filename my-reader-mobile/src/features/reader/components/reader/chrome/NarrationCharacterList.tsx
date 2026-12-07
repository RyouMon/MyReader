import {
  autoAssignCharacterVoices,
  narrationCharacterColor,
  type AutoCastVoiceCandidate,
} from "@my-reader/tools/narration-plan"
import { characterVoiceLabel } from "@my-reader/tools/tts-voice-names"
import { useQueries, useQuery } from "@tanstack/react-query"
import { tts as readiumTts } from "@my-reader/readium"
import { listTtsVoices, type MobileTtsConfig } from "@/src/services/core/tts"
import { useEffect, useState, type ReactNode } from "react"
import { useTranslation } from "react-i18next"
import { Button } from "@/src/components"
import { NativeSelectMenu } from "@/src/components/ui/native-select-menu"
import { showAlertWithStatusBarRestore } from "@/src/constants/alert-with-status-bar"
import type { ReaderChromePalette } from "@/src/design/reader-chrome-palette"
import type {
  BookCharacter,
  NarrationVoice,
} from "@/src/services/core/narration"
import { View } from "@/tw"
import { ReaderChoiceRow } from "./ReaderChoiceRow"
import { ReaderSheetPage } from "./ReaderSheetPage"
import { ReaderListManagementBar } from "./ReaderListSelectionControls"
import type { CharacterImportMode } from "./NarrationCharacterImport"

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

export function NarrationCharacterList({
  characters,
  config,
  readingVoice,
  palette,
  busy,
  hasPublication,
  errorNode,
  onEdit,
  onImport,
  onDelete,
  onAutoAssign,
}: {
  config: MobileTtsConfig
  readingVoice?: NarrationVoice
  characters: BookCharacter[]
  palette: ReaderChromePalette
  busy: boolean
  hasPublication: boolean
  errorNode: ReactNode
  onEdit: (character: BookCharacter) => void
  onImport: (mode: CharacterImportMode) => void
  onDelete: (characters: BookCharacter[]) => void
  onAutoAssign?: (characters: BookCharacter[]) => void
}) {
  const { t, i18n } = useTranslation()
  const profileIds = [
    ...new Set(
      characters.flatMap(({ voice }) =>
        voice?.engine === "provider" && voice.profileId
          ? [voice.profileId]
          : [],
      ),
    ),
  ]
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
    enabled: characters.some(
      (character) => character.voice?.engine === "system",
    ),
  })
  const [managing, setManaging] = useState(false)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [autoCasting, setAutoCasting] = useState(false)
  useEffect(() => {
    setManaging(false)
    setSelected(new Set())
  }, [characters])
  const hasUnvoiced = characters.some(
    (character) => character.id !== "narrator" && !character.voice,
  )
  const listBusy = busy || autoCasting
  const handleAutoCast = async () => {
    if (!onAutoAssign) return
    setAutoCasting(true)
    try {
      const candidates = await loadMobileAutoCastCandidates(
        config,
        readingVoice,
      )
      const narrator = characters.find((c) => c.id === "narrator")
      const { characters: updated, assignedCount } = autoAssignCharacterVoices(
        characters,
        candidates,
        {
          narratorVoiceKey: mobileVoiceKey(narrator?.voice ?? readingVoice),
          getVoiceKey: mobileVoiceKey,
        },
      )
      if (assignedCount > 0) onAutoAssign(updated)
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
                {
                  id: "story",
                  title: t("narration.extractFromStory"),
                  attributes: { disabled: !hasPublication },
                },
                { id: "encyclopedia", title: t("narration.import") },
                { id: "prompt", title: t("narration.organize") },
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
      {hasUnvoiced && onAutoAssign && !managing ? (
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
      <View>
        {characters.map((character) => (
          <ReaderChoiceRow
            key={character.id}
            leading={
              <View
                className="h-2.5 w-2.5 rounded-full"
                style={{
                  backgroundColor: narrationCharacterColor(character.id),
                }}
              />
            }
            title={
              character.id === "narrator"
                ? t("narration.narrator")
                : character.name
            }
            detail={characterVoiceLabel(
              character.voice,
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
            )}
            selected={managing ? selected.has(character.id) : undefined}
            disabled={listBusy || (managing && character.id === "narrator")}
            palette={palette}
            onPress={() =>
              managing ? select(character.id) : onEdit(character)
            }
          />
        ))}
      </View>
    </ReaderSheetPage>
  )
}
