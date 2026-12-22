import {
  buildCastTargetTree,
  type CastTreeNode,
  type CastTreeProviderInput,
  castNodeCheckState,
  collectSelectedCastTargets,
  defaultCastTreeSelection,
  toggleCastTreeNode,
} from "@my-reader/tools/narration-plan"
import { ttsVoiceLabel } from "@my-reader/tools/tts-voice-names"
import { useQueries } from "@tanstack/react-query"
import { ChevronDown, ChevronRight, Loader2, Wand2 } from "lucide-react"
import { type CSSProperties, useState } from "react"
import { useTranslation } from "react-i18next"
import { StreamingStatusLine } from "@/components/common/StreamingStatusLine"
import {
  READER_SETTINGS_CONTENT_CLASS,
  ReaderSidePanelFooter,
  ReaderSidePanelScrollArea,
} from "@/components/reader/shared/ReaderSidePanelChrome"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { FieldError } from "@/components/ui/field"
import type { useBookNarration } from "@/hooks/reader/use-book-narration"
import { useSystemTtsVoices } from "@/hooks/useSystemTtsVoices"
import { errorMessage } from "@/lib/error-presentation"
import { api } from "@/lib/tauri-api"
import type {
  TtsConfigDto,
  TtsVoiceDto,
  TtsVoiceRefDto,
} from "@/lib/tauri-specta"
import {
  archetypeAgeGroupLabel,
  archetypeLabel,
} from "@/lib/tts/archetypeLabels"
import type { NarrationBook } from "./BookNarrationSettings"

type Narration = ReturnType<typeof useBookNarration>

function fallbackVoiceDtos(ids: readonly string[] | undefined): TtsVoiceDto[] {
  return (ids ?? []).map((id) => ({
    id,
    name: null,
    language: "mul",
    gender: null,
  }))
}

function buildDesktopCastProviders(
  config: TtsConfigDto,
  voicesByProfile: Record<string, readonly TtsVoiceDto[]>,
  locale?: string,
): CastTreeProviderInput<TtsVoiceRefDto>[] {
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
            : fallbackVoiceDtos(profile?.options.voices ?? model.voices)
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
              engine: "provider" as const,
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
    const raw =
      loaded.length > 0 ? loaded : fallbackVoiceDtos(profile.options.voices)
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
              engine: "provider" as const,
              profileId: profile.id,
              voiceId: voice.id,
            },
          })),
        },
      ],
    }
  })
}

function CastTreeRow({
  node,
  depth,
  checked,
  expanded,
  disabled,
  onToggleCheck,
  onToggleExpand,
}: {
  node: CastTreeNode<TtsVoiceRefDto>
  depth: number
  checked: ReadonlySet<string>
  expanded: ReadonlySet<string>
  disabled: boolean
  onToggleCheck: (node: CastTreeNode<TtsVoiceRefDto>) => void
  onToggleExpand: (id: string) => void
}) {
  const hasChildren = Boolean(node.children?.length)
  const isOpen = expanded.has(node.id)
  const state = castNodeCheckState(node, checked)
  return (
    <li>
      <div
        className="flex min-h-8 items-center gap-1.5 rounded-md px-1.5 py-1 hover:bg-[var(--reader-chrome-toc-row-hover)]"
        style={{ paddingInlineStart: `${depth * 16 + 4}px` }}
      >
        {hasChildren ? (
          <button
            type="button"
            aria-label={node.label}
            aria-expanded={isOpen}
            disabled={disabled}
            className="grid size-5 shrink-0 place-items-center rounded text-reader-chrome-muted hover:text-reader-chrome-fg disabled:opacity-50"
            onClick={() => onToggleExpand(node.id)}
          >
            {isOpen ? (
              <ChevronDown className="size-3.5" aria-hidden />
            ) : (
              <ChevronRight className="size-3.5" aria-hidden />
            )}
          </button>
        ) : (
          <span className="size-5 shrink-0" aria-hidden />
        )}
        <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-sm">
          <Checkbox
            aria-label={node.label}
            checked={
              state === "indeterminate" ? "indeterminate" : state === "checked"
            }
            disabled={disabled}
            onCheckedChange={() => onToggleCheck(node)}
          />
          <span className="truncate">{node.label}</span>
          {node.detail ? (
            <span className="truncate text-xs text-reader-chrome-muted">
              {node.detail}
            </span>
          ) : null}
        </label>
      </div>
      {hasChildren && isOpen ? (
        <ul className="space-y-0.5">
          {node.children!.map((child) => (
            <CastTreeRow
              key={child.id}
              node={child}
              depth={depth + 1}
              checked={checked}
              expanded={expanded}
              disabled={disabled}
              onToggleCheck={onToggleCheck}
              onToggleExpand={onToggleExpand}
            />
          ))}
        </ul>
      ) : null}
    </li>
  )
}

export function NarrationAutoCastPanel({
  book,
  config,
  themeStyle,
  autoCast,
  autoCastProgress,
  cancelAutoCast,
  formatVoice,
  onDone,
  onCancel,
}: {
  book: NarrationBook
  config: TtsConfigDto
  themeStyle?: CSSProperties
  autoCast: Narration["autoCast"]
  autoCastProgress: string
  cancelAutoCast: () => void
  formatVoice: (voice: TtsVoiceRefDto | null | undefined) => string
  onDone: () => void
  onCancel: () => void
}) {
  const { t, i18n } = useTranslation()
  const locale = i18n?.resolvedLanguage || i18n?.language
  const systemVoices = useSystemTtsVoices()
  const voiceQueries = useQueries({
    queries: config.profiles.map((profile) => ({
      queryKey: ["narration-voices", profile.id],
      queryFn: () => api.listTtsVoices(profile.id),
    })),
  })
  const voicesByProfile = Object.fromEntries(
    config.profiles.map((profile, index) => [
      profile.id,
      voiceQueries[index]?.data ?? [],
    ]),
  )

  const tree = buildCastTargetTree<TtsVoiceRefDto>({
    archetypeLabel: t("narration.archetype"),
    ageGroupLabel: (group) => archetypeAgeGroupLabel(group, t),
    archetypeSlotLabel: (slot) => archetypeLabel(slot, t),
    archetypeSlotDetail: (slot) => {
      const bound = config.archetypeVoices?.[slot]
      return bound ? formatVoice(bound) : undefined
    },
    providers: buildDesktopCastProviders(config, voicesByProfile, locale),
    systemLabel: t("narration.system"),
    systemVoices: systemVoices.map((voice) => ({
      id: voice.voiceURI || voice.name,
      label: ttsVoiceLabel(voice.name, undefined, voice.lang, locale),
      voice: {
        engine: "system",
        voiceId: voice.voiceURI || voice.name,
      },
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
    <div className="flex min-h-0 flex-1 flex-col" style={themeStyle}>
      <ReaderSidePanelScrollArea className={READER_SETTINGS_CONTENT_CLASS}>
        <div className="flex flex-col gap-3">
          <p className="text-xs leading-5 text-reader-chrome-muted">
            {t("narration.autoCastHint")}
          </p>
          {autoCast.error ? (
            <FieldError>{errorMessage(autoCast.error)}</FieldError>
          ) : null}
          <ul className="space-y-0.5">
            {tree.map((node) => (
              <CastTreeRow
                key={node.id}
                node={node}
                depth={0}
                checked={checked}
                expanded={expanded}
                disabled={busy}
                onToggleCheck={(target) =>
                  setChecked((current) => toggleCastTreeNode(target, current))
                }
                onToggleExpand={toggleExpand}
              />
            ))}
          </ul>
          {busy ? (
            <StreamingStatusLine
              text={autoCastProgress}
              label={t("narration.autoCasting")}
            />
          ) : null}
        </div>
      </ReaderSidePanelScrollArea>
      <ReaderSidePanelFooter>
        <div className="ml-auto flex items-center gap-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={busy ? cancelAutoCast : onCancel}
          >
            {t("common.cancel")}
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={busy || selectedTargets.length === 0}
            onClick={() =>
              autoCast.mutate(
                {
                  bookId: book.bookId,
                  language: book.language,
                  targets: selectedTargets,
                },
                { onSuccess: () => onDone() },
              )
            }
          >
            {busy ? <Loader2 className="animate-spin" /> : <Wand2 />}
            {t("narration.autoCastStart")}
          </Button>
        </div>
      </ReaderSidePanelFooter>
    </div>
  )
}
