import { StyleSheet, View } from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"

import { Text } from "@/tw"

type InAppNotificationKind = "success" | "error" | "warning" | "info"

// WCAG AA (>= 5.3:1 vs #FAF5EF) floating semantic capsule fills in both light and dark modes.
const BACKGROUND: Record<InAppNotificationKind, string> = {
  success: "#255E42",
  error: "#9E382B",
  warning: "#7A5306",
  info: "#8C4715",
}

interface InAppNotificationProps {
  title?: string
  description?: string
  kind?: InAppNotificationKind
}

export function InAppNotification({
  title,
  description,
  kind = "info",
}: InAppNotificationProps) {
  const insets = useSafeAreaInsets()
  return (
    <View
      style={[
        styles.card,
        {
          backgroundColor: BACKGROUND[kind],
          marginTop: Math.max(insets.top, 8) + 8,
        },
      ]}
    >
      {!!title && <Text style={styles.title}>{title}</Text>}
      {!!description && (
        <Text selectable style={styles.description}>
          {description}
        </Text>
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  card: {
    alignSelf: "center",
    width: "92%",
    maxWidth: 460,
    borderRadius: 14,
    paddingHorizontal: 16,
    paddingVertical: 11,
    shadowColor: "#000",
    shadowOpacity: 0.18,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 4 },
    elevation: 6,
  },
  title: {
    fontSize: 14,
    fontWeight: "700",
    color: "#FAF5EF",
  },
  description: {
    fontSize: 13,
    marginTop: 2,
    color: "rgba(250, 245, 239, 0.9)",
  },
})
