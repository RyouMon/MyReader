import { narrationCharacterSummary } from "@my-reader/tools/llm-providers"
import { useState, type ReactNode } from "react"
import type { TFunction } from "i18next"
import { useTranslation } from "react-i18next"
import { Button, FormSwitch } from "@/src/components"
import { showAlertWithStatusBarRestore } from "@/src/constants/alert-with-status-bar"
import {
  readerFormColors,
  type ReaderChromePalette,
} from "@/src/design/reader-chrome-palette"
import { useThemePalette } from "@/src/design/tokens"
import type { useBookNarration } from "@/src/domain/llm/use-book-narration"
import { getLlmConfig } from "@/src/services/core/llm"
import type { BookNarrationSettings } from "@/src/services/core/narration"
import { errorMessage } from "@/src/i18n/error-message"
import { useAppStore } from "@/src/store/app-store"
import { Text } from "@/tw"
import { ReaderChoiceRow } from "./ReaderChoiceRow"
import { ReaderSheetPage } from "./ReaderSheetPage"

function formatCastDetail(
  settings: BookNarrationSettings,
  t: TFunction,
): string | undefined {
  const parts: string[] = []
  if (settings.scopeName) {
    parts.push(t("narration.series", { name: settings.scopeName }))
  }
  const summary = narrationCharacterSummary(settings.characters)
  if (summary.count === 0) {
    parts.push(t("narration.noCharactersSummary"))
  } else if (summary.unvoicedCount > 0) {
    parts.push(
      t("narration.characterSummaryUnvoiced", {
        count: summary.count,
        unvoiced: summary.unvoicedCount,
      }),
    )
  } else {
    parts.push(t("narration.characterSummary", { count: summary.count }))
  }
  return parts.length > 0 ? parts.join(" · ") : undefined
}

export function NarrationSettingsEntry({
  settings,
  palette,
  save,
  onChange,
  onConfigureLlm,
  onEdit,
  errorNode,
  children,
}: {
  settings: BookNarrationSettings
  palette: ReaderChromePalette
  save: ReturnType<typeof useBookNarration>["save"]
  onChange?: () => void
  onConfigureLlm?: () => void
  onEdit: () => void
  errorNode: ReactNode
  children?: ReactNode
}) {
  const { t } = useTranslation()
  const theme = useThemePalette()
  const [enableError, setEnableError] = useState<string | null>(null)
  const [llmMissing, setLlmMissing] = useState(false)
  const editDetail = settings.enabled
    ? formatCastDetail(settings, t)
    : undefined

  return (
    <ReaderSheetPage>
      <FormSwitch
        label={t("narration.enabled")}
        align="between"
        colors={readerFormColors(palette)}
        value={settings.enabled}
        disabled={save.isPending}
        onValueChange={(enabled) => {
          setEnableError(null)
          setLlmMissing(false)
          if (!enabled) {
            save.mutate({ ...settings, enabled }, { onSuccess: onChange })
            return
          }
          void getLlmConfig()
            .then((llm) => {
              const defaultId = llm.defaultProfileId
              if (!defaultId) {
                setLlmMissing(true)
                setEnableError(t("narration.llmRequired"))
                return
              }
              const store = useAppStore.getState()
              const consented =
                store.settings.narrationConsentedLlmIds?.includes(defaultId)
              if (consented) {
                save.mutate(
                  { ...settings, enabled: true },
                  { onSuccess: onChange },
                )
                return
              }
              const activeProfile = llm.profiles.find(
                (profile) => profile.id === defaultId,
              )
              const notice = activeProfile
                ? t("narration.enableNoticeWithModel", {
                    model: `${activeProfile.name}/${activeProfile.model}`,
                  })
                : t("narration.enableNotice")
              showAlertWithStatusBarRestore(t("narration.enabled"), notice, [
                { text: t("llm.cancel"), style: "cancel" },
                {
                  text: t("narration.enableConfirm"),
                  onPress: () => {
                    store.rememberNarrationConsentedLlm(defaultId)
                    save.mutate(
                      { ...settings, enabled: true },
                      { onSuccess: onChange },
                    )
                  },
                },
              ])
            })
            .catch((value) => setEnableError(errorMessage(value)))
        }}
      />
      {enableError ? (
        <Text accessibilityRole="alert" style={{ color: theme.danger }}>
          {enableError}
        </Text>
      ) : (
        errorNode
      )}
      {llmMissing && onConfigureLlm ? (
        <Button
          title={t("narration.configureLlm")}
          variant="ghost"
          onPress={onConfigureLlm}
        />
      ) : null}
      {settings.enabled ? (
        <ReaderChoiceRow
          title={t("narration.edit")}
          detail={editDetail}
          palette={palette}
          onPress={onEdit}
        />
      ) : null}
      {children}
    </ReaderSheetPage>
  )
}
