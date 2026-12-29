import type { EventCallback, UnlistenFn } from "@tauri-apps/api/event"

export { events } from "./tauri-specta"

export function subscribe<T>(
  source: { listen: (handler: EventCallback<T>) => Promise<UnlistenFn> },
  onPayload: (payload: T) => void,
): UnlistenFn {
  let active = true
  let unlisten: UnlistenFn | undefined
  void source
    .listen(({ payload }) => {
      if (active) onPayload(payload)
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
