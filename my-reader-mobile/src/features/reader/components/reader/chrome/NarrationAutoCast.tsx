import { tts as readiumTts } from "@my-reader/readium"
import {
  buildCastTargetTree,
  type CastNodeCheckState,
  type CastTreeNode,
  type CastTreeProviderInput,
  castNodeCheckState,
  collectSelectedCastTargets,
  defaultCastTreeSelection,
  toggleCastTreeNode,
} from "@my-reader/tools/narration-plan"
import { ttsVoiceLabel } from "@my-reader/tools/tts-voice-names"
import { useQueries, useQuery } from "@tanstack/react-query"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { Button } from "@/src/components"
import { StreamingStatusLine } from "@/src/components/streaming-status-line"
import { PlatformIcon } from "@/src/components/ui/platform-icon"
import {
  type ReaderChromePalette,
  readerFormColors,
} from "@/src/design/reader-chrome-palette"
import { useThemePalette } from "@/src/design/tokens"
import type { useBookNarration } from "@/src/domain/llm/use-book-narration"
import {
  archetypeAgeGroupLabel,
  archetypeLabel,
} from "@/src/domain/tts/archetype-labels"
import { errorMessage } from "@/src/i18n/error-message"
import type { NarrationVoice } from "@/src/services/core/narration"
import {
  listTtsVoices,
  type MobileTtsConfig,
  type TtsVoice,
} from "@/src/services/core/tts"
import { Pressable, Text, View } from "@/tw"
import type { NarrationBook } from "./BookNarrationSettings"
import { ReaderSheetFooter, ReaderSheetPage } from "./ReaderSheetPage"

type Narration = ReturnType<typeof useBookNarration>

function fallbackVoices(ids: readonly string[] | undefined): TtsVoice[] {
  return (ids ?? []).map((id) => ({ id, language: "mul" }))
}

function buildMobileCastProviders(
  config: MobileTtsConfig,
  voicesByProfile: Record<string, readonly TtsVoice[]>,
  locale?: string,
): CastTreeProviderInput<NarrationVoice>[] {
  if (config.providers.length > 0) {
    return config.providers.map((provider) => ({
      id: provider.id,
      name: provider.name,
      models: provider.models.map((model) => {
        const profile = config.profiles.find((item) => item.id === model.id)
        const loaded = voicesByProfile[model.id] ?? []
        const raw =
          loaded.length > 0
            ? loaded
            : fallbackVoices(profile?.voices ?? model.voices)
        const names =
          profile?.voiceNames ?? model.voiceNames ?? provider.voiceNames
        return {
          id: model.id,
          name: model.model,
          voices: raw.map((voice) => ({
            id: voice.id,
            label: ttsVoiceLabel(voice.id, names, voice.language, locale),
            gender: voice.gender,
            voice: {
              engine: "provider",
              profileId: model.id,
              voiceId: voice.id,
            },
          })),
        }
      }),
    }))
  }
  return config.profiles.map((profile) => {
    const loaded = voicesByProfile[profile.id] ?? []
    const raw = loaded.length > 0 ? loaded : fallbackVoices(profile.voices)
    return {
      id: profile.id,
      name: profile.name,
      models: [
        {
          id: profile.id,
          name: profile.model ?? profile.name,
          voices: raw.map((voice) => ({
            id: voice.id,
            label: ttsVoiceLabel(
              voice.id,
              profile.voiceNames,
              voice.language,
              locale,
            ),
            gender: voice.gender,
            voice: {
              engine: "provider",
              profileId: profile.id,
              voiceId: voice.id,
            },
          })),
        },
      ],
    }
  })
}

function TreeCheckboxIndicator({
  state,
  palette,
}: {
  state: CastNodeCheckState
  palette: ReaderChromePalette
}) {
  const filled = state !== "unchecked"
  return (
    <View
      className="h-5 w-5 items-center justify-center rounded border"
      style={{
        backgroundColor: filled ? palette.accent : "transparent",
        borderColor: filled ? palette.accent : palette.border,
      }}
    >
      {state === "checked" ? (
        <PlatformIcon
          name={{ ios: "checkmark", android: "check" }}
          size={13}
          color={palette.bg}
        />
      ) : state === "indeterminate" ? (
        <PlatformIcon
          name={{ ios: "minus", android: "remove" }}
          size={13}
          color={palette.bg}
        />
      ) : null}
    </View>
  )
}

function MobileCastTreeRow({
  node,
  depth,
  checked,
  expanded,
  disabled,
  palette,
  onToggleCheck,
  onToggleExpand,
}: {
  node: CastTreeNode<NarrationVoice>
  depth: number
  checked: ReadonlySet<string>
  expanded: ReadonlySet<string>
  disabled: boolean
  palette: ReaderChromePalette
  onToggleCheck: (node: CastTreeNode<NarrationVoice>) => void
  onToggleExpand: (id: string) => void
}) {
  const hasChildren = Boolean(node.children?.length)
  const isOpen = expanded.has(node.id)
  const state = castNodeCheckState(node, checked)
  return (
    <View>
      <View
        className="min-h-11 flex-row items-center gap-2 py-1 pr-2"
        style={{ paddingLeft: depth * 18 + 4 }}
      >
        {hasChildren ? (
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: isOpen, disabled }}
            disabled={disabled}
            onPress={() => onToggleExpand(node.id)}
            className="h-8 w-8 items-center justify-center rounded-lg"
          >
            <PlatformIcon
              name={
                isOpen
                  ? { ios: "chevron.down", android: "keyboard-arrow-down" }
                  : { ios: "chevron.right", android: "keyboard-arrow-right" }
              }
              size={16}
              color={palette.textMuted}
            />
          </Pressable>
        ) : (
          <View className="h-8 w-8" />
        )}
        <Pressable
          accessibilityRole="checkbox"
          accessibilityLabel={node.label}
          accessibilityState={{
            checked: state === "indeterminate" ? "mixed" : state === "checked",
            disabled,
          }}
          disabled={disabled}
          onPress={() => onToggleCheck(node)}
          className="min-h-10 min-w-0 flex-1 flex-row items-center gap-2.5 rounded-lg px-1.5 py-1.5"
        >
          <TreeCheckboxIndicator state={state} palette={palette} />
          <View className="min-w-0 flex-1">
            <Text
              numberOfLines={1}
              className="text-base"
              style={{ color: palette.text }}
            >
              {node.label}
            </Text>
            {node.detail ? (
              <Text
                numberOfLines={1}
                className="text-xs"
                style={{ color: palette.textMuted }}
              >
                {node.detail}
              </Text>
            ) : null}
          </View>
        </Pressable>
      </View>
      {hasChildren && isOpen
        ? node.children!.map((child) => (
            <MobileCastTreeRow
              key={child.id}
              node={child}
              depth={depth + 1}
              checked={checked}
              expanded={expanded}
              disabled={disabled}
              palette={palette}
              onToggleCheck={onToggleCheck}
              onToggleExpand={onToggleExpand}
            />
          ))
        : null}
    </View>
  )
}

export function NarrationAutoCast({
  book,
  config,
  palette,
  autoCast,
  autoCastProgress,
  cancelAutoCast,
  formatVoice,
  onDone,
  onCancel,
}: {
  book: NarrationBook
  config: MobileTtsConfig
  palette: ReaderChromePalette
  autoCast: Narration["autoCast"]
  autoCastProgress: string
  cancelAutoCast: () => void
  formatVoice: (voice?: NarrationVoice) => string
  onDone: () => void
  onCancel: () => void
}) {
  const { t, i18n } = useTranslation()
  const theme = useThemePalette()
  const locale = i18n?.resolvedLanguage || i18n?.language
  const voiceQueries = useQueries({
    queries: config.profiles.map((profile) => ({
      queryKey: ["narration-voices", profile.id],
      queryFn: () => listTtsVoices(profile.id),
    })),
  })
  const voicesByProfile = Object.fromEntries(
    config.profiles.map((profile, index) => [
      profile.id,
      voiceQueries[index]?.data ?? [],
    ]),
  )
  const systemVoices = useQuery({
    queryKey: ["narration-voices", "system"],
    queryFn: () => readiumTts.getSystemVoices(),
  })

  const tree = buildCastTargetTree<NarrationVoice>({
    archetypeLabel: t("narration.archetype"),
    ageGroupLabel: (group) => archetypeAgeGroupLabel(group, t),
    archetypeSlotLabel: (slot) => archetypeLabel(slot, t),
    archetypeSlotDetail: (slot) => {
      const bound = config.archetypeVoices?.find(
        (item) => item.archetype === slot,
      )
      return bound
        ? formatVoice({
            engine: bound.engine,
            profileId: bound.profileId,
            voiceId: bound.voiceId,
          })
        : undefined
    },
    providers: buildMobileCastProviders(config, voicesByProfile, locale),
    systemLabel: t("narration.system"),
    systemVoices: (systemVoices.data ?? []).map((voice) => ({
      id: voice.id,
      label: ttsVoiceLabel(voice.name, undefined, voice.language, locale),
      voice: { engine: "system", voiceId: voice.id },
    })),
  })

  const [checked, setChecked] = useState<Set<string>>(() =>
    defaultCastTreeSelection(),
  )
  const [expanded, setExpanded] = useState<Set<string>>(
    () => new Set(["group:archetypes"]),
  )
  const selectedTargets = collectSelectedCastTargets(tree, checked)
  const busy = autoCast.isPending

  const toggleExpand = (id: string) =>
    setExpanded((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

  return (
    <ReaderSheetPage
      footer={
        <ReaderSheetFooter
          palette={palette}
          status={
            busy ? (
              <StreamingStatusLine
                label={t("narration.autoCasting")}
                text={autoCastProgress}
                colors={readerFormColors(palette)}
              />
            ) : null
          }
        >
          <View className="flex-1" />
          <Button
            title={t("llm.cancel")}
            variant="ghost"
            colors={{
              textColor: palette.accentText,
              underlayColor: palette.segmentActive,
            }}
            onPress={busy ? cancelAutoCast : onCancel}
          />
          <Button
            title={t("narration.autoCastStart")}
            icon={{ ios: "wand.and.stars", android: "auto-fix-high" }}
            loading={busy}
            disabled={busy || selectedTargets.length === 0}
            colors={{
              backgroundColor: palette.accent,
              borderColor: palette.accent,
              textColor: palette.bg,
              underlayColor: palette.segmentActive,
            }}
            onPress={() =>
              autoCast.mutate(
                {
                  bookId: book.bookId,
                  language: book.language,
                  targets: selectedTargets,
                },
                { onSuccess: () => onDone() },
              )
            }
          />
        </ReaderSheetFooter>
      }
    >
      {autoCast.error ? (
        <Text
          selectable
          accessibilityRole="alert"
          style={{ color: theme.danger }}
        >
          {errorMessage(autoCast.error)}
        </Text>
      ) : null}
      <Text className="mb-2 text-xs" style={{ color: palette.textMuted }}>
        {t("narration.autoCastHint")}
      </Text>
      <View>
        {tree.map((node) => (
          <MobileCastTreeRow
            key={node.id}
            node={node}
            depth={0}
            checked={checked}
            expanded={expanded}
            disabled={busy}
            palette={palette}
            onToggleCheck={(target) =>
              setChecked((current) => toggleCastTreeNode(target, current))
            }
            onToggleExpand={toggleExpand}
          />
        ))}
      </View>
    </ReaderSheetPage>
  )
}
