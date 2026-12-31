import { Stack } from "expo-router"
import { useTranslation } from "react-i18next"

import AboutScreen from "@/src/features/settings/about-screen"
import { useScreenHeader } from "@/src/navigation/hooks/use-screen-header"

export default function AboutRoute() {
  const { t } = useTranslation()
  const { options, toolbar } = useScreenHeader({
    title: t("settings.about.title"),
    backTitle: t("back"),
  })

  return (
    <>
      <Stack.Screen options={options} />
      {toolbar}
      <AboutScreen />
    </>
  )
}
