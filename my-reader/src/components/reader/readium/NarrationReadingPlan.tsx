import { StreamingStatusLine } from "@/components/common/StreamingStatusLine"
import { useEffect, useState, type CSSProperties } from "react"
import { useTranslation } from "react-i18next"
import { Check } from "lucide-react"
import { narrationCharacterColor } from "@my-reader/tools/narration-plan"
import type { ReadingPlanController } from "@/hooks/reader/use-reading-plan"
import { ReaderItemList } from "@/components/reader/shared/ReaderItemList"
import { FormSwitch } from "@/components/common/FormSwitch"
import { FieldError } from "@/components/ui/field"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import type { BookCharacterDto } from "@/lib/tauri-specta"
import type { NarrationSubview } from "./BookNarrationSettings"

function SpeakerBadge({
  characterId,
  label,
}: {
  characterId: string
  label: string
}) {
  const color = narrationCharacterColor(characterId)
  return (
    <span
      className="inline-flex items-center gap-1.5 rounded border px-1.5 py-0.5 text-xs text-reader-chrome-fg"
      style={{ background: `${color}1f`, borderColor: `${color}55` }}
    >
      <span
        aria-hidden
        className="size-2 shrink-0 rounded-full"
        style={{ backgroundColor: color }}
      />
      <span>{label}</span>
    </span>
  )
}

function SpeakerPickerAction({
  entryId,
  characterId,
  label,
  characters,
  disabled,
  themeStyle,
  onSelect,
}: {
  entryId: string
  characterId: string
  label: string
  characters: BookCharacterDto[]
  disabled: boolean
  themeStyle?: CSSProperties
  onSelect: (entryId: string, characterId: string) => void
}) {
  const { t } = useTranslation()
  const color = narrationCharacterColor(characterId)
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={t("narration.plan.changeSpeaker")}
          disabled={disabled}
          className="inline-flex cursor-pointer items-center gap-1.5 rounded border px-1.5 py-0.5 text-xs text-reader-chrome-fg transition-opacity hover:opacity-80 disabled:opacity-50"
          style={{ background: `${color}1f`, borderColor: `${color}55` }}
        >
          <span
            aria-hidden
            className="size-2 shrink-0 rounded-full"
            style={{ backgroundColor: color }}
          />
          <span>{label}</span>
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" style={themeStyle}>
        {characters.map((character) => (
          <DropdownMenuItem
            key={character.id}
            onSelect={() => onSelect(entryId, character.id)}
          >
            <span
              aria-hidden
              className="size-2 shrink-0 rounded-full"
              style={{ backgroundColor: narrationCharacterColor(character.id) }}
            />
            <span className="flex-1 truncate">
              {character.id === "narrator"
                ? t("narration.narrator")
                : character.name}
            </span>
            {character.id === characterId ? (
              <Check className="size-3.5" />
            ) : null}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export function NarrationReadingPlan({
  plan,
  characters,
  onClose,
  onSubviewChange,
  themeStyle,
}: {
  plan: ReadingPlanController
  characters?: BookCharacterDto[]
  onClose: () => void
  onSubviewChange?: (view: NarrationSubview | null) => void
  themeStyle?: CSSProperties
}) {
  const { t } = useTranslation()
  const { locateCurrent, currentIndex: sourceIndex } = plan
  const [currentIndex, setCurrentIndex] = useState(-1)
  useEffect(() => {
    setCurrentIndex(locateCurrent?.() ?? sourceIndex)
  }, [locateCurrent, sourceIndex])
  useEffect(() => {
    onSubviewChange?.({ title: t("narration.plan.title"), onBack: onClose })
    return () => onSubviewChange?.(null)
  }, [t, onClose, onSubviewChange])
  const canReassign = Boolean(characters?.length && plan.reassign)
  return (
    <ReaderItemList
      themeStyle={themeStyle}
      virtualized
      initialIndex={currentIndex}
      rows={plan.entries.map((entry, index) => {
        const label =
          entry.characterId === "narrator"
            ? t("narration.narrator")
            : entry.characterName
        return {
          active: index === currentIndex,
          id: entry.id,
          title: entry.speech.text,
          description: entry.speech.instructions,
          trailing: canReassign ? undefined : (
            <SpeakerBadge characterId={entry.characterId} label={label} />
          ),
          action: canReassign ? (
            <SpeakerPickerAction
              entryId={entry.id}
              characterId={entry.characterId}
              label={label}
              characters={characters!}
              disabled={plan.busy}
              themeStyle={themeStyle}
              onSelect={(id, characterId) =>
                void plan.reassign?.(id, characterId).catch(() => undefined)
              }
            />
          ) : undefined,
        }
      })}
      labels={{
        select: t("narration.plan.select"),
        deselect: t("common.cancel"),
        selected: (count) => t("narration.selected", { count }),
        deleteSelected: t("narration.plan.clearSelected"),
      }}
      onOpen={plan.play}
      jumpAction={{ label: t("narration.plan.jump"), onSelect: plan.jump }}
      onDelete={plan.clear}
      footerStatus={
        plan.analyzing ? (
          <StreamingStatusLine
            text={plan.progress}
            label={t("narration.plan.analyzing")}
          />
        ) : null
      }
      footerActions={
        plan.analyzing ? (
          <Button variant="ghost" onClick={plan.cancel}>
            {t("common.cancel")}
          </Button>
        ) : (
          <Button
            variant="ghost"
            disabled={plan.busy}
            onClick={() => void plan.analyze()}
          >
            {t("narration.plan.analyze")}
          </Button>
        )
      }
    >
      <div className="mb-4 flex flex-col gap-3">
        <FormSwitch
          id="narration-plan-marks"
          label={t("narration.plan.showMarks")}
          align="between"
          checked={plan.shown}
          onCheckedChange={plan.setShown}
        />
        {plan.error ? <FieldError>{plan.error}</FieldError> : null}
        {!plan.analyzing && !plan.entries.length ? (
          <p className="text-sm text-reader-chrome-muted">
            {t("narration.plan.empty")}
          </p>
        ) : null}
      </div>
    </ReaderItemList>
  )
}
