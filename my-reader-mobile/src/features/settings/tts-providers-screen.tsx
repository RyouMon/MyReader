import { ttsProviderMeta } from "@my-reader/tools/tts-providers"
import { router, Stack, useFocusEffect } from "expo-router"
import { useCallback, useState } from "react"
import { useTranslation } from "react-i18next"
import { ActivityIndicator } from "react-native"
import {
  EmptyState,
  ListRow,
  PrimaryButton,
  Screen,
  SectionCard,
} from "@/src/components"
import { ttsProviderRowIcon } from "@/src/components/ui/provider-icons"
import { showErrorAlert } from "@/src/constants/alert-with-status-bar"
import { useThemePalette } from "@/src/design/tokens"
import { errorMessage } from "@/src/i18n/error-message"
import { useScreenHeader } from "@/src/navigation/hooks/use-screen-header"
import { createAddAction } from "@/src/navigation/toolbar-action-helpers"
import { getTtsConfig, type MobileTtsConfig } from "@/src/services/core/tts"

export default function TtsProvidersScreen({
  modal = false,
}: {
  modal?: boolean
} = {}) {
  const { t } = useTranslation()
  const palette = useThemePalette()
  const [config, setConfig] = useState<MobileTtsConfig | null>(null)
  const addLabel = t("settings.tts.addProvider")
  const handleAdd = useCallback(
    () => router.push("/settings/tts-provider-type"),
    [],
  )
  const hasProviders = (config?.providers.length ?? 0) > 0
  const { options, toolbar } = useScreenHeader({
    title: t("ttsSettings.providers"),
    ...(modal ? { close: { target: "/settings/tts-providers" } } : {}),
    right: hasProviders
      ? [
          createAddAction({
            label: addLabel,
            onPress: handleAdd,
            color: palette.primary,
          }),
        ]
      : [],
  })
  useFocusEffect(
    useCallback(() => {
      let active = true
      void getTtsConfig()
        .then((config) => {
          if (active) setConfig(config)
        })
        .catch((error: unknown) => {
          if (active)
            showErrorAlert(t("settings.tts.loadFailed"), errorMessage(error))
        })
      return () => {
        active = false
      }
    }, [t]),
  )
  return (
    <>
      <Stack.Screen options={options} />
      {toolbar}
      <Screen>
        {config ? (
          <TtsProviderList
            profiles={config.providers}
            addLabel={addLabel}
            onAdd={handleAdd}
          />
        ) : (
          <ActivityIndicator color={palette.primary} />
        )}
      </Screen>
    </>
  )
}

function TtsProviderList({
  profiles,
  addLabel,
  onAdd,
}: {
  profiles: MobileTtsConfig["providers"]
  addLabel: string
  onAdd: () => void
}) {
  const { t } = useTranslation()
  if (profiles.length === 0) {
    return (
      <EmptyState
        title={t("settings.tts.noProviders")}
        detail={t("settings.tts.noProvidersDetail")}
        icon={{ ios: "headphones", android: "headphones" }}
        action={<PrimaryButton title={addLabel} onPress={onAdd} />}
      />
    )
  }
  return (
    <SectionCard>
      {profiles.map((profile, index) => (
        <ListRow
          key={profile.id}
          icon={ttsProviderRowIcon(profile.kind)}
          title={profile.name}
          detail={`${
            profile.kind === "openAiCompatible"
              ? t("settings.tts.providerKinds.openAiCompatible")
              : profile.kind === "volcengine"
                ? t("ttsProviders.volcengine")
                : ttsProviderMeta(profile.kind).defaultName
          } · ${profile.endpoint}`}
          isLast={index === profiles.length - 1}
          onPress={() =>
            router.push({
              pathname: "/settings/tts-provider/[providerId]",
              params: { providerId: profile.id },
            })
          }
        />
      ))}
    </SectionCard>
  )
}
