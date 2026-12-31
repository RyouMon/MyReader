import type { EventCallback, UnlistenFn } from "@tauri-apps/api/event"
import { checkIpcNumbers } from "./tauri-numbers"

export { events } from "./tauri-specta"

export function subscribe<T>(
  source: { listen: (handler: EventCallback<T>) => Promise<UnlistenFn> },
  onPayload: (payload: T) => void,
): UnlistenFn {
  let active = true
  let unlisten: UnlistenFn | undefined
  void source
    .listen(({ payload }) => {
      if (!active) return
      try {
        checkIpcNumbers(payload)
      } catch (error) {
        console.error("Rejected invalid Tauri event payload.", error)
        return
      }
      onPayload(payload)
    })
    .then((stop) => {
      if (active) unlisten = stop
      else stop()
    })
    .catch((error) => {
      console.error("Failed to register Tauri event listener.", error)
    })

  return () => {
    // An event can arrive before Tauri has returned the unlisten callback.
    active = false
    unlisten?.()
  }
}
