import { Stack } from "expo-router"

import { useStackScreenOptions } from "@/src/navigation/hooks/use-stack-screen-options"

export default function EditTtsProviderLayout() {
  const screenOptions = useStackScreenOptions()
  return <Stack screenOptions={screenOptions} />
}
