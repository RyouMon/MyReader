import { Stack } from "expo-router"
import { useTranslation } from "react-i18next"

import { useStackScreenOptions } from "@/src/navigation/hooks/use-stack-screen-options"

export const unstable_settings = { anchor: "index" }

export default function SettingsStackLayout() {
  const screenOptions = useStackScreenOptions()
  const { t } = useTranslation()

  return (
    <Stack screenOptions={screenOptions}>
      <Stack.Screen name="index" />
      <Stack.Screen
        name="library/[libraryId]"
        options={{
          title: t("settings.libraryDetail"),
        }}
      />
      <Stack.Screen
        name="tts"
        options={{
          title: t("ttsSettings.defaults"),
        }}
      />
      <Stack.Screen
        name="libraries"
        options={{ title: t("settings.resources.libraries") }}
      />
      <Stack.Screen
        name="(sources)/data-sources"
        options={{ title: t("settings.resources.dataSources") }}
      />
      <Stack.Screen
        name="tts-providers"
        options={{ title: t("ttsSettings.providers") }}
      />
      <Stack.Screen name="llm-providers" options={{ title: t("llm.title") }} />
      <Stack.Screen
        name="about"
        options={{ title: t("settings.about.title") }}
      />
    </Stack>
  )
}
