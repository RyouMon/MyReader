import { appUpdateMessage, appUpdateErrorMessage } from "@my-reader/i18n/mobile"
import { router } from "expo-router"
import { useTranslation } from "react-i18next"
import { Platform } from "react-native"
import { Button, ListRow, SectionCard, SectionLabel } from "@/src/components"
import { FormFieldSwitch } from "@/src/components/ui/form-field-switch"
import { useThemePalette } from "@/src/design/tokens"
import { Text, View } from "@/tw"
import { useAppUpdate } from "./use-app-update"

export function AppUpdateSection() {
  return Platform.OS === "android" ? <AndroidAppUpdateSection /> : null
}

function AndroidAppUpdateSection() {
  const { t } = useTranslation()
  const palette = useThemePalette()
  const { data, error, busy, check, download, install, setPreferences } =
    useAppUpdate()
  const status = data?.status ?? "idle"
  const installerAction = status === "downloaded" ? install : download
  const onInstallerPress = busy ? undefined : installerAction
  const { statusText, errorText } = useUpdateText(data)

  return (
    <View className="gap-3">
      <SectionLabel>{t("appUpdates.title")}</SectionLabel>
      <UpdatePreferences
        data={data}
        busy={busy}
        setPreferences={setPreferences}
      />
      <SectionCard>
        <ListRow
          title={
            data
              ? t("appUpdates.currentVersion", { version: data.currentVersion })
              : t("appUpdates.check")
          }
          icon={{
            ios: "arrow.triangle.2.circlepath",
            android: "system-update",
          }}
          detail={statusText}
          isLast={!data?.version}
          accessory={
            <View className="gap-1">
              <Button
                title={t("appUpdates.check")}
                variant="ghost"
                size="sm"
                disabled={busy}
                onPress={() => check()}
              />
              {data?.version ? (
                <Button
                  title={t(
                    status === "downloaded"
                      ? "appUpdates.install"
                      : "appUpdates.download",
                  )}
                  variant="ghost"
                  size="sm"
                  disabled={busy}
                  onPress={onInstallerPress}
                />
              ) : null}
            </View>
          }
        />
        {data?.version ? (
          <ListRow
            title={t("appUpdates.notes")}
            icon={{ ios: "doc.text", android: "description" }}
            value={data.version}
            isLast
            onPress={() => router.push("/update-notes")}
          />
        ) : null}
      </SectionCard>
      {data?.error || error ? (
        <Text
          accessibilityRole="alert"
          className="px-4 text-base"
          style={{ color: palette.danger }}
        >
          {data?.error
            ? errorText
            : error instanceof Error
              ? error.message
              : error}
        </Text>
      ) : null}
      {status === "downloaded" ? (
        <Text className="px-4 text-base" style={{ color: palette.textMuted }}>
          {t("appUpdates.androidInstallHint")}
        </Text>
      ) : null}
    </View>
  )
}

function UpdatePreferences({
  data,
  busy,
  setPreferences,
}: Pick<ReturnType<typeof useAppUpdate>, "data" | "busy" | "setPreferences">) {
  const { t } = useTranslation()
  return (
    <SectionCard>
      <ListRow
        title={t("appUpdates.autoCheck")}
        detail={t("appUpdates.autoCheckDetail")}
        icon={{ ios: "clock.arrow.circlepath", android: "autorenew" }}
        accessory={
          <FormFieldSwitch
            accessibilityLabel={t("appUpdates.autoCheck")}
            disabled={busy || !data}
            value={data?.autoCheck ?? true}
            onValueChange={(value) =>
              setPreferences(value, data?.autoDownload ?? false)
            }
          />
        }
      />
      <ListRow
        title={t("appUpdates.autoDownload")}
        detail={t("appUpdates.autoDownloadDetail")}
        icon={{ ios: "arrow.down.circle", android: "file-download" }}
        isLast
        accessory={
          <FormFieldSwitch
            accessibilityLabel={t("appUpdates.autoDownload")}
            disabled={busy || !data}
            value={data?.autoDownload ?? false}
            onValueChange={(value) =>
              setPreferences(data?.autoCheck ?? true, value)
            }
          />
        }
      />
    </SectionCard>
  )
}

function useUpdateText(data: ReturnType<typeof useAppUpdate>["data"]) {
  const { t } = useTranslation()
  const progress = data?.totalBytes
    ? Math.floor(((data.downloadedBytes ?? 0) / data.totalBytes) * 100)
    : 0
  return {
    progress,
    statusText: t(appUpdateMessage(data?.status ?? "idle"), {
      version: data?.version ?? "",
      progress,
    }),
    errorText: t(appUpdateErrorMessage(data?.error)),
  }
}
