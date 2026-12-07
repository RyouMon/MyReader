import { router, Stack } from "expo-router"
import { useCallback } from "react"
import { useTranslation } from "react-i18next"
import { ActivityIndicator } from "react-native"
import {
  EmptyState,
  ListMenuRow,
  ListRow,
  PrimaryButton,
  Screen,
  SectionCard,
  SectionLabel,
} from "@/src/components"
import { PlatformIcon } from "@/src/components/ui/platform-icon"
import { useThemePalette } from "@/src/design/tokens"
import { useLlmSettings } from "@/src/domain/llm/use-llm-settings"
import { errorMessage } from "@/src/i18n/error-message"
import { useScreenHeader } from "@/src/navigation/hooks/use-screen-header"
import { createAddAction } from "@/src/navigation/toolbar-action-helpers"
import type { LlmProviderSettings } from "@/src/services/core/llm"
import { Text, View } from "@/tw"

export default function LlmSettingsScreen() {
  const { t } = useTranslation()
  const palette = useThemePalette()
  const { query, select, error } = useLlmSettings()
  const addLabel = t("llm.add")
  const handleAdd = useCallback(() => router.push("/settings/llm-provider"), [])
  const hasProviders = (query.data?.providers.length ?? 0) > 0
  const { options, toolbar } = useScreenHeader({
    title: t("llm.title"),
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
  return (
    <>
      <Stack.Screen options={options} />
      {toolbar}
      <Screen>
        {query.isPending ? <ActivityIndicator color={palette.primary} /> : null}
        {error ? (
          <Text
            selectable
            accessibilityRole="alert"
            className="px-4 text-sm"
            style={{ color: palette.danger }}
          >
            {errorMessage(error)}
          </Text>
        ) : null}
        {query.data ? (
          hasProviders ? (
            <LlmProviderSettingsList
              query={query}
              select={select}
              edit={(profile) =>
                router.push({
                  pathname: "/settings/llm-provider",
                  params: { providerId: profile.id },
                })
              }
            />
          ) : (
            <EmptyState
              title={t("settings.llm.noProviders")}
              detail={t("settings.llm.noProvidersDetail")}
              icon={{ ios: "cpu", android: "memory" }}
              action={<PrimaryButton title={addLabel} onPress={handleAdd} />}
            />
          )
        ) : null}
      </Screen>
    </>
  )
}

function LlmProviderSettingsList({
  query,
  select,
  edit,
}: {
  query: ReturnType<typeof useLlmSettings>["query"]
  select: ReturnType<typeof useLlmSettings>["select"]
  edit: (profile: LlmProviderSettings) => void
}) {
  const { t } = useTranslation()
  const palette = useThemePalette()
  const selected = query.data?.profiles.find(
    (profile) => profile.id === query.data?.defaultProfileId,
  )
  return (
    <>
      <SectionCard>
        <ListMenuRow
          testID="llm-default-model-row"
          title={t("llm.default")}
          detail={
            selected ? `${selected.name}/${selected.model}` : t("llm.none")
          }
          icon={{ ios: "sparkles", android: "auto-awesome" }}
          accessory={
            <PlatformIcon
              name={{
                ios: "chevron.up.chevron.down",
                android: "unfold-more",
              }}
              size={18}
              color={palette.textMuted}
            />
          }
          actions={[
            {
              id: "none",
              title: t("llm.none"),
              state: selected ? "off" : "on",
            },
            ...(query.data?.profiles.map((profile) => ({
              id: profile.id,
              title: `${profile.name}/${profile.model}`,
              state:
                profile.id === selected?.id
                  ? ("on" as const)
                  : ("off" as const),
            })) ?? []),
          ]}
          isAnchoredToRight
          onPressAction={({ nativeEvent }) => {
            const id = nativeEvent.event
            select.mutate(id === "none" ? undefined : id)
          }}
          isLast
        />
      </SectionCard>
      <View className="gap-3">
        <SectionLabel>{t("llm.title")}</SectionLabel>
        <SectionCard>
          {query.data?.providers.map((profile, index) => (
            <ListRow
              key={profile.id}
              icon={{ ios: "cpu", android: "memory" }}
              title={profile.name}
              detail={profile.models.map((model) => model.model).join(" · ")}
              onPress={() => edit(profile)}
              isLast={index === query.data!.providers.length - 1}
            />
          ))}
        </SectionCard>
      </View>
    </>
  )
}
