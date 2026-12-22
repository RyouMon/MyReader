import { tts as readiumTts } from "@my-reader/readium"
import {
  isVoiceArchetype,
  narrationCharacterColor,
} from "@my-reader/tools/narration-plan"
import { characterVoiceLabel } from "@my-reader/tools/tts-voice-names"
import { useQueries, useQuery } from "@tanstack/react-query"
import { type ReactNode, useEffect, useState } from "react"
import { useTranslation } from "react-i18next"
import { Button } from "@/src/components"
import { NativeSelectMenu } from "@/src/components/ui/native-select-menu"
import { showAlertWithStatusBarRestore } from "@/src/constants/alert-with-status-bar"
import type { ReaderChromePalette } from "@/src/design/reader-chrome-palette"
import { archetypeLabel } from "@/src/domain/tts/archetype-labels"
import type {
  BookCharacter,
  NarrationVoice,
} from "@/src/services/core/narration"
import { listTtsVoices, type MobileTtsConfig } from "@/src/services/core/tts"
import { View } from "@/tw"
import type { CharacterImportMode } from "./NarrationCharacterImport"
import { ReaderChoiceRow } from "./ReaderChoiceRow"
import { ReaderListManagementBar } from "./ReaderListSelectionControls"
import { ReaderSheetPage } from "./ReaderSheetPage"

function collectMobileVoiceInfo(
  characters: readonly BookCharacter[],
  config: MobileTtsConfig,
) {
  const voices = [
    ...characters.map((c) => c.voice),
    ...(config.archetypeVoices ?? []).map((item) => ({
      engine: item.engine,
      profileId: item.profileId,
      voiceId: item.voiceId,
    })),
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

export function useMobileVoiceFormatter(
  characters: readonly BookCharacter[],
  config: MobileTtsConfig,
) {
  const { t, i18n } = useTranslation()
  const { profileIds, hasSystem } = collectMobileVoiceInfo(characters, config)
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

  const describeCharacterVoice = (character: BookCharacter) => {
    if (character.voice) return formatVoice(character.voice)
    if (character.id !== "narrator" && isVoiceArchetype(character.archetype)) {
      const slot = archetypeLabel(character.archetype, t)
      const bound = config.archetypeVoices?.find(
        (item) => item.archetype === character.archetype,
      )
      return bound
        ? `${t("narration.archetype")} · ${slot} (${formatVoice({
            engine: bound.engine,
            profileId: bound.profileId,
            voiceId: bound.voiceId,
          })})`
        : `${t("narration.archetype")} · ${slot}`
    }
    return formatVoice(undefined)
  }

  return { formatVoice, describeCharacterVoice }
}

export function NarrationCharacterList({
  characters,
  palette,
  busy,
  hasPublication,
  errorNode,
  describeCharacterVoice,
  onEdit,
  onImport,
  onDelete,
  onOpenAutoCast,
}: {
  characters: BookCharacter[]
  palette: ReaderChromePalette
  busy: boolean
  hasPublication: boolean
  errorNode: ReactNode
  describeCharacterVoice: (character: BookCharacter) => string
  onEdit: (character: BookCharacter) => void
  onImport: (mode: CharacterImportMode) => void
  onDelete: (characters: BookCharacter[]) => void
  onOpenAutoCast?: () => void
}) {
  const { t } = useTranslation()
  const [managing, setManaging] = useState(false)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  useEffect(() => {
    setManaging(false)
    setSelected(new Set())
  }, [characters])

  const hasCastableCharacters =
    Boolean(onOpenAutoCast) &&
    characters.some(
      (character) => character.id !== "narrator" && !character.voice,
    )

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
          mutationDisabled={busy}
          deletionDisabled={busy || selectedCharacters.length === 0}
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
              disabled={busy}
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
                  disabled={busy}
                  onPress={open}
                />
              )}
            </NativeSelectMenu>
          }
        />
      }
    >
      {errorNode}
      {hasCastableCharacters && !managing ? (
        <View className="mb-2 items-start">
          <Button
            title={t("narration.autoAssignVoices")}
            variant="ghost"
            icon={{ ios: "wand.and.stars", android: "auto-fix-high" }}
            disabled={busy}
            colors={{
              textColor: palette.accentText,
              underlayColor: palette.segmentActive,
            }}
            onPress={onOpenAutoCast}
          />
        </View>
      ) : null}
      <View>
        {characters.map((character) => {
          const isNarrator = character.id === "narrator"
          return (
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
              title={isNarrator ? t("narration.narrator") : character.name}
              detail={describeCharacterVoice(character)}
              selected={managing ? selected.has(character.id) : undefined}
              disabled={busy || (managing && isNarrator)}
              palette={palette}
              onPress={() =>
                managing ? select(character.id) : onEdit(character)
              }
            />
          )
        })}
      </View>
    </ReaderSheetPage>
  )
}
