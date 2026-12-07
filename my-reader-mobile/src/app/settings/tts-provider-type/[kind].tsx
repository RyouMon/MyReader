import { isTtsProviderKind } from "@my-reader/tools/tts-providers"
import { Redirect, useLocalSearchParams } from "expo-router"

import TtsProviderProfileScreen from "@/src/features/settings/tts-provider-profile-screen"

export default function AddTtsProviderRoute() {
  const { kind } = useLocalSearchParams<{ kind?: string }>()
  if (!kind || !isTtsProviderKind(kind)) {
    return <Redirect href="/settings/tts-provider-type" />
  }
  return <TtsProviderProfileScreen />
}
