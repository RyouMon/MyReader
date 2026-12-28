import { useCallback, useEffect, useRef } from "react"

const INTERACTIVE_TARGETS =
  'input, textarea, select, [contenteditable], [role="slider"], [role="spinbutton"], [role="textbox"], [role="combobox"], [role="menu"], [role="listbox"], [role="tablist"], [role="radiogroup"], [role="dialog"], [role="alertdialog"]'

const OVERLAY_ROLES = new Set(["menu", "listbox", "dialog", "alertdialog"])

function isInteractiveTarget(target: EventTarget | null): boolean {
  if (!target || typeof (target as Element).closest !== "function") return false
  const interactive = (target as Element).closest(INTERACTIVE_TARGETS)
  if (!interactive) return false

  const role = interactive.getAttribute("role")
  if (
    role &&
    OVERLAY_ROLES.has(role) &&
    (interactive.getAttribute("data-state") === "closed" ||
      interactive.getAttribute("aria-hidden") === "true")
  ) {
    return false
  }
  return true
}

const KEY_FORWARD_MAP: Record<
  string,
  (isRtl: boolean, shift: boolean) => boolean
> = {
  " ": (_isRtl, shift) => !shift,
  ArrowRight: (isRtl) => !isRtl,
  ArrowLeft: (isRtl) => isRtl,
  ArrowDown: () => true,
  PageDown: () => true,
  ArrowUp: () => false,
  PageUp: () => false,
}

function isFocusableActivationTarget(target: EventTarget | null): boolean {
  if (!target || typeof (target as Element).closest !== "function") return false
  return Boolean(
    (target as Element).closest('button, a[href], [role="button"], summary'),
  )
}

function isBlockedPageTurnKeyEvent(event: KeyboardEvent): boolean {
  const isSpaceKey = event.key === " "
  return Boolean(
    event.defaultPrevented ||
      event.isComposing ||
      event.ctrlKey ||
      event.metaKey ||
      event.altKey ||
      (event.shiftKey && !isSpaceKey),
  )
}

export function useReaderKeyboardPageTurn(
  enabled: boolean,
  isRtl: boolean,
  onPrevious: () => void,
  onNext: () => void,
): (event: KeyboardEvent) => void {
  const stateRef = useRef({ enabled, isRtl, onPrevious, onNext })
  useEffect(() => {
    stateRef.current = { enabled, isRtl, onPrevious, onNext }
  }, [enabled, isRtl, onNext, onPrevious])

  const onKeyDown = useCallback((event: KeyboardEvent) => {
    const { enabled, isRtl, onPrevious, onNext } = stateRef.current
    if (!enabled || isBlockedPageTurnKeyEvent(event)) return
    const resolver = KEY_FORWARD_MAP[event.key]
    if (!resolver) return
    if (isInteractiveTarget(event.target)) return
    if (event.key === " " && isFocusableActivationTarget(event.target)) return

    event.preventDefault()
    // Prevent the browser's default scroll even when a held key is ignored.
    if (event.repeat) return
    if (resolver(isRtl, event.shiftKey)) onNext()
    else onPrevious()
  }, [])

  useEffect(() => {
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [onKeyDown])

  return onKeyDown
}
