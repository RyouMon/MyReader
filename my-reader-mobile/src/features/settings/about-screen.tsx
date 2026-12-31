import Constants from "expo-constants"
import { useTranslation } from "react-i18next"

import { ListRow, Screen, SectionCard, SectionLabel } from "@/src/components"
import { AppUpdateSection } from "@/src/features/app-updates/app-update-section"
import { View } from "@/tw"

export default function AboutScreen() {
  const { t } = useTranslation()
  const version = Constants.expoConfig?.version ?? "—"

  return (
    <Screen>
      <View className="gap-3">
        <SectionLabel>{t("settings.about.title")}</SectionLabel>
        <SectionCard>
          <ListRow
            testID="about-version-row"
            title={t("settings.about.versionLabel")}
            icon={{ ios: "info.circle", android: "info-outline" }}
            value={version === "—" ? version : `v${version}`}
          />
          <ListRow
            testID="about-license-row"
            title={t("settings.about.license")}
            icon={{ ios: "doc.text", android: "description" }}
            value={t("settings.about.licenseValue")}
            isLast
          />
        </SectionCard>
      </View>
      <AppUpdateSection />
    </Screen>
  )
}
