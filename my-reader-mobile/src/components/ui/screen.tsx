import { useRef, useState, type ReactNode } from "react"
import {
  KeyboardAvoidingView,
  Platform,
  View as NativeView,
} from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"

import { useThemePalette } from "@/src/design/tokens"
import { ScrollView, View } from "@/tw"
import { useDismissSuggestions } from "./suggestions-overlay"

const FLOATING_TAB_CLEARANCE = Platform.OS === "ios" ? 88 : 48

export function Screen({
  children,
  contentContainerClassName,
  maxWidth,
  scrollEnabled = true,
}: {
  children: ReactNode
  /** Appended to default horizontal/top padding and bottom inset for scroll content. */
  contentContainerClassName?: string
  /** Optional max width for centered form layouts on wide tablet viewports. */
  maxWidth?: number | null
  scrollEnabled?: boolean
}) {
  const palette = useThemePalette()
  const insets = useSafeAreaInsets()
  const dismissSuggestions = useDismissSuggestions()
  const frame = useRef<NativeView>(null)
  const [keyboardOffset, setKeyboardOffset] = useState(0)
  const containerClasses = ["px-4 pt-4", contentContainerClassName]
    .filter(Boolean)
    .join(" ")
  const paddingBottom = Math.max(40, insets.bottom + FLOATING_TAB_CLEARANCE)

  const content = (
    <ScrollView
      className="flex-1"
      contentInsetAdjustmentBehavior="automatic"
      automaticallyAdjustKeyboardInsets
      keyboardDismissMode="on-drag"
      keyboardShouldPersistTaps="handled"
      onScrollBeginDrag={dismissSuggestions}
      contentContainerClassName={containerClasses}
      scrollEnabled={scrollEnabled}
      style={{ backgroundColor: palette.background }}
    >
      <View
        className={maxWidth != null ? "w-full self-center gap-5" : "gap-5"}
        style={
          maxWidth != null ? { maxWidth, paddingBottom } : { paddingBottom }
        }
      >
        {children}
      </View>
    </ScrollView>
  )

  if (Platform.OS !== "android") return content

  return (
    <NativeView
      ref={frame}
      style={{ flex: 1 }}
      onLayout={() => {
        // Form sheets and stack headers place the scroll area below the window origin.
        frame.current?.measureInWindow((_x, y) => setKeyboardOffset(y))
      }}
    >
      <KeyboardAvoidingView
        behavior="height"
        keyboardVerticalOffset={keyboardOffset}
        style={{ flex: 1 }}
      >
        {content}
      </KeyboardAvoidingView>
    </NativeView>
  )
}
