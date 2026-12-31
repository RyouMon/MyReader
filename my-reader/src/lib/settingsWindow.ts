import { isTauri } from "@tauri-apps/api/core"
import { WebviewWindow } from "@tauri-apps/api/webviewWindow"

export const OPEN_TTS_PROVIDERS_EVENT = "myreader://open-tts-providers"
export const APP_MENU_ACTION_DOM_EVENT = "myreader:menu-action"

async function emitMainWindowSettingsEvent(
  section: "ttsProviders" | "llm",
): Promise<void> {
  if (!isTauri()) {
    window.location.assign(`/settings?section=${section}`)
    return
  }
  const main = await WebviewWindow.getByLabel("main")
  if (!main) throw new Error("MAIN_WINDOW_NOT_FOUND")
  if (section === "ttsProviders") {
    await main.emitTo("main", OPEN_TTS_PROVIDERS_EVENT)
  } else {
    await main.emitTo("main", OPEN_TTS_PROVIDERS_EVENT, { section })
  }
  await main.show()
  await main.unminimize()
  await main.setFocus()
}

export async function openTtsProviderSettings(): Promise<void> {
  await emitMainWindowSettingsEvent("ttsProviders")
}

export async function openLlmSettings(): Promise<void> {
  await emitMainWindowSettingsEvent("llm")
}
