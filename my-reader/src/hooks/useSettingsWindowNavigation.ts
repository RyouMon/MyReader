import { useNavigate } from "@tanstack/react-router"
import { isTauri } from "@tauri-apps/api/core"
import { listen } from "@tauri-apps/api/event"
import { useEffect } from "react"
import {
  APP_MENU_ACTION_DOM_EVENT,
  OPEN_TTS_PROVIDERS_EVENT,
} from "@/lib/settingsWindow"

export function useSettingsWindowNavigation() {
  const navigate = useNavigate()
  useEffect(() => {
    if (!isTauri()) return
    const sub = listen<{ section?: "ttsProviders" | "llm" }>(
      OPEN_TTS_PROVIDERS_EVENT,
      (event) => {
        const section = event?.payload?.section ?? "ttsProviders"
        void navigate({ to: "/settings", search: { section } })
      },
    )
    return () => {
      void sub.then((unlisten) => unlisten())
    }
  }, [navigate])
}

export function useAppMenuActionNavigation() {
  const navigate = useNavigate()
  useEffect(() => {
    if (!isTauri()) return
    const menuSub = listen<string>("app-menu-action", (event) => {
      const action = event?.payload
      if (!action) return
      if (action === "settings") {
        void navigate({ to: "/settings" })
        return
      }
      window.dispatchEvent(
        new CustomEvent(APP_MENU_ACTION_DOM_EVENT, { detail: action }),
      )
    })
    return () => {
      void menuSub.then((unlisten) => unlisten())
    }
  }, [navigate])
}
