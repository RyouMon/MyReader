import { narrationCharacterSummary } from "@my-reader/tools/llm-providers"
import type { TFunction } from "i18next"
import { ChevronRight } from "lucide-react"
import {
  type CSSProperties,
  type ReactNode,
  useCallback,
  useEffect,
  useState,
} from "react"
import { useTranslation } from "react-i18next"
import { FormSwitch } from "@/components/common/FormSwitch"
import {
  READER_SETTINGS_CONTENT_CLASS,
  ReaderSidePanelScrollArea,
} from "@/components/reader/shared/ReaderSidePanelChrome"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { FieldError } from "@/components/ui/field"
import { useBookNarration } from "@/hooks/reader/use-book-narration"
import type { ReadingPlanController } from "@/hooks/reader/use-reading-plan"
import { errorMessage } from "@/lib/error-presentation"
import type { CharacterIntroduction } from "@/lib/readium/characterIntroductions"
import { api } from "@/lib/tauri-api"
import type { TtsConfigDto, TtsVoiceRefDto } from "@/lib/tauri-specta"
import { NarrationCharacterList } from "./NarrationCharacterList"
import { NarrationReadingPlan } from "./NarrationReadingPlan"

export type NarrationSubview = { title: string; onBack: () => void }

export type NarrationBook = {
  libraryId: string
  bookId: number
  title: string
  authors: string[]
  language: string
}

const CONSENTED_LLM_STORAGE_KEY = "myreader-narration-consented-llm"

function hasConsentedLlm(profileId: string): boolean {
  try {
    const raw = window.localStorage.getItem(CONSENTED_LLM_STORAGE_KEY)
    const ids = raw ? (JSON.parse(raw) as unknown) : []
    return Array.isArray(ids) && ids.includes(profileId)
  } catch {
    return false
  }
}

function rememberConsentedLlm(profileId: string) {
  try {
    const raw = window.localStorage.getItem(CONSENTED_LLM_STORAGE_KEY)
    const parsed = raw ? (JSON.parse(raw) as unknown) : []
    const ids = Array.isArray(parsed)
      ? parsed.filter((id): id is string => typeof id === "string")
      : []
    if (!ids.includes(profileId)) {
      window.localStorage.setItem(
        CONSENTED_LLM_STORAGE_KEY,
        JSON.stringify([...ids, profileId]),
      )
    }
  } catch {
    // Ignore storage quota or private-mode failures.
  }
}

function formatCastLabel(
  characters: readonly { id: string; voice?: unknown; archetype?: unknown }[],
  t: TFunction,
): string {
  const summary = narrationCharacterSummary(characters)
  if (summary.count === 0) return t("narration.noCharactersSummary")
  if (summary.unvoicedCount > 0) {
    return t("narration.characterSummaryUnvoiced", {
      count: summary.count,
      unvoiced: summary.unvoicedCount,
    })
  }
  return t("narration.characterSummary", { count: summary.count })
}

function EnableNarrationDialog({
  pendingLlm,
  themeStyle,
  onClose,
  onConfirm,
}: {
  pendingLlm: { id: string; label?: string } | null
  themeStyle?: CSSProperties
  onClose: () => void
  onConfirm: (id: string) => void
}) {
  const { t } = useTranslation()
  return (
    <Dialog
      open={Boolean(pendingLlm)}
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
    >
      <DialogContent style={themeStyle}>
        <DialogHeader>
          <DialogTitle>{t("narration.enabled")}</DialogTitle>
          <DialogDescription>
            {pendingLlm?.label
              ? t("narration.enableNoticeWithModel", {
                  model: pendingLlm.label,
                })
              : t("narration.enableNotice")}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {t("llm.cancel")}
          </Button>
          <Button
            onClick={() => {
              if (pendingLlm) onConfirm(pendingLlm.id)
            }}
          >
            {t("narration.enableConfirm")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

async function checkNarrationLlm(): Promise<
  | { status: "missing" }
  | { status: "consented" }
  | { status: "confirm"; id: string; label?: string }
> {
  const llmConfig = await api.getLlmConfig()
  const defaultId = llmConfig.defaultProfileId
  if (!defaultId) return { status: "missing" }
  if (hasConsentedLlm(defaultId)) return { status: "consented" }
  const activeProfile = llmConfig.profiles.find(
    (profile) => profile.id === defaultId,
  )
  return {
    status: "confirm",
    id: defaultId,
    label: activeProfile
      ? `${activeProfile.name}/${activeProfile.model}`
      : undefined,
  }
}

function NarrationEnabledLinks({
  scopeName,
  castLabel,
  hasPlan,
  onOpenCharacters,
  onOpenPlan,
}: {
  scopeName?: string | null
  castLabel?: string
  hasPlan: boolean
  onOpenCharacters: () => void
  onOpenPlan: () => void
}) {
  const { t } = useTranslation()
  return (
    <>
      {scopeName ? (
        <p className="text-sm text-muted-foreground">
          {t("narration.series", { name: scopeName })}
        </p>
      ) : null}
      <Button
        variant="ghost"
        aria-label={t("narration.edit")}
        className="w-full justify-between text-reader-chrome-fg"
        onClick={onOpenCharacters}
      >
        <span className="truncate">{t("narration.edit")}</span>
        <span className="flex shrink-0 items-center gap-1.5 text-xs text-reader-chrome-muted">
          {castLabel ? <span>{castLabel}</span> : null}
          <ChevronRight className="size-4" aria-hidden />
        </span>
      </Button>
      {hasPlan ? (
        <Button
          variant="ghost"
          className="w-full justify-between text-reader-chrome-fg"
          onClick={onOpenPlan}
        >
          {t("narration.plan.title")}
          <ChevronRight
            className="size-4 text-reader-chrome-muted"
            aria-hidden
          />
        </Button>
      ) : null}
    </>
  )
}

export function BookNarrationSettings({
  book,
  config,
  readingVoice,
  themeStyle,
  onSubviewChange,
  onConfigureLlm,
  findIntroductions,
  children,
  readingPlan,
}: {
  book: NarrationBook
  findIntroductions?: () => Promise<CharacterIntroduction[]>
  config: TtsConfigDto
  readingVoice: TtsVoiceRefDto
  themeStyle?: CSSProperties
  onSubviewChange?: (view: NarrationSubview | null) => void
  onConfigureLlm?: () => void
  children?: ReactNode
  readingPlan?: ReadingPlanController
}) {
  const { t } = useTranslation()
  const {
    query,
    save,
    autoCast,
    autoCastProgress,
    cancelAutoCast,
    previewMerge,
    merge,
  } = useBookNarration(book.libraryId, book.bookId)
  const [pendingLlm, setPendingLlm] = useState<{
    id: string
    label?: string
  } | null>(null)
  const [enableError, setEnableError] = useState<string | null>(null)
  const [llmMissing, setLlmMissing] = useState(false)
  const [charactersOpen, setCharactersOpen] = useState(false)
  const [planOpen, setPlanOpen] = useState(false)
  const closePlan = useCallback(() => setPlanOpen(false), [])
  const closeCharacters = useCallback(() => setCharactersOpen(false), [])
  useEffect(() => {
    if (!llmMissing) return
    let active = true
    const refresh = () => {
      void api
        .getLlmConfig()
        .then((llmConfig) => {
          if (!active || !llmConfig.defaultProfileId) return
          setLlmMissing(false)
          setEnableError(null)
        })
        .catch(() => undefined)
    }
    window.addEventListener("focus", refresh)
    return () => {
      active = false
      window.removeEventListener("focus", refresh)
    }
  }, [llmMissing])
  const settings = query.data
  const planVisible = !!settings?.enabled && planOpen && !!readingPlan
  const error = [save.error, previewMerge.error, merge.error, query.error].find(
    Boolean,
  )
  const castLabel = settings
    ? formatCastLabel(settings.characters, t)
    : undefined
  const handleToggleEnabled = (enabled: boolean) => {
    if (!settings) return
    setEnableError(null)
    setLlmMissing(false)
    if (!enabled) {
      save.mutate({ ...settings, enabled })
      return
    }
    void checkNarrationLlm()
      .then((result) => {
        if (result.status === "missing") {
          setLlmMissing(true)
          setEnableError(t("narration.llmRequired"))
        } else if (result.status === "consented") {
          save.mutate({ ...settings, enabled: true })
        } else {
          setPendingLlm({ id: result.id, label: result.label })
        }
      })
      .catch((value) => setEnableError(errorMessage(value)))
  }
  if (planVisible && readingPlan)
    return (
      <NarrationReadingPlan
        plan={readingPlan}
        characters={settings?.characters}
        themeStyle={themeStyle}
        onClose={closePlan}
        onSubviewChange={onSubviewChange}
      />
    )
  if (settings?.enabled && charactersOpen)
    return (
      <NarrationCharacterList
        book={book}
        config={config}
        readingVoice={readingVoice}
        themeStyle={themeStyle}
        settings={settings}
        save={save}
        autoCast={autoCast}
        autoCastProgress={autoCastProgress}
        cancelAutoCast={cancelAutoCast}
        findIntroductions={findIntroductions}
        previewMerge={previewMerge}
        merge={merge}
        error={error ? errorMessage(error) : undefined}
        onSubviewChange={onSubviewChange}
        onClose={closeCharacters}
      />
    )
  return (
    <ReaderSidePanelScrollArea className={READER_SETTINGS_CONTENT_CLASS}>
      <section className="flex flex-col gap-3" style={themeStyle}>
        {settings ? (
          <FormSwitch
            align="between"
            label={t("narration.enabled")}
            id="narration-enabled"
            checked={settings.enabled}
            disabled={save.isPending}
            onCheckedChange={handleToggleEnabled}
          />
        ) : null}
        {enableError ? <FieldError>{enableError}</FieldError> : null}
        {llmMissing && onConfigureLlm ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="self-start"
            onClick={onConfigureLlm}
          >
            {t("narration.configureLlm")}
          </Button>
        ) : null}
        {error ? <FieldError>{errorMessage(error)}</FieldError> : null}
        <EnableNarrationDialog
          pendingLlm={pendingLlm}
          themeStyle={themeStyle}
          onClose={() => setPendingLlm(null)}
          onConfirm={(id) => {
            rememberConsentedLlm(id)
            setPendingLlm(null)
            if (settings) save.mutate({ ...settings, enabled: true })
          }}
        />
        {settings?.enabled ? (
          <NarrationEnabledLinks
            scopeName={settings.scopeName}
            castLabel={castLabel}
            hasPlan={Boolean(readingPlan)}
            onOpenCharacters={() => setCharactersOpen(true)}
            onOpenPlan={() => setPlanOpen(true)}
          />
        ) : null}
      </section>
      {children}
    </ReaderSidePanelScrollArea>
  )
}
