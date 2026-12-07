import { type Href, router, useNavigation } from "expo-router"
import { useCallback, useEffect, useRef } from "react"

/** Dismisses the enclosing root modal back to its presenter, falling back to `fallbackHref`. */
export function useDismissModal(fallbackHref: Href) {
  const navigation = useNavigation()
  const navigationRef = useRef(navigation)

  useEffect(() => {
    navigationRef.current = navigation
  }, [navigation])

  return useCallback(() => {
    const parent = navigationRef.current?.getParent?.()
    if (parent?.canGoBack?.()) {
      parent.goBack()
      return
    }
    router.dismissTo(fallbackHref)
  }, [fallbackHref])
}
