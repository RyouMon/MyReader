import { Host, Icon as NativeIcon } from "@expo/ui"
import MaterialIcons from "@expo/vector-icons/MaterialIcons"
import { useHeaderHeight } from "expo-router/react-navigation"
import { SymbolView } from "expo-symbols"
import { type ReactNode } from "react"
import {
  type ImageSourcePropType,
  Platform,
  useWindowDimensions,
} from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"

import { useThemePalette } from "@/src/design/tokens"
import { Text, View } from "@/tw"

type EmptyStateIconBase = {
  tone?: "onedrive" | "webdav"
}

export type EmptyStateIcon =
  | (EmptyStateIconBase & {
      ios: string
      android: string | ImageSourcePropType
      iconSet?: "material"
      render?: never
    })
  | (EmptyStateIconBase & {
      render: (props: { size: number; color: string }) => ReactNode
      ios?: never
      android?: never
      iconSet?: never
    })

export type EmptyStateLayout = "screen" | "container"

export type EmptyStateColors = {
  icon: string
  title: string
  detail: string
}

const DEFAULT_ICON: EmptyStateIcon = {
  ios: "book.closed.fill",
  android: "menu-book",
}

const TAB_BAR_ESTIMATE = Platform.OS === "ios" ? 84 : 64
const SCREEN_PAD = 56 // pt-4 (16) + pb-10 (40)

function resolveEmptyStateIconColor(
  colors: EmptyStateColors | undefined,
  tone: EmptyStateIcon["tone"],
  palette: ReturnType<typeof useThemePalette>,
): string {
  if (colors?.icon) return colors.icon
  if (tone === "onedrive") return palette.brandOnedrive
  if (tone === "webdav") return palette.dataSourceWebdav
  return palette.border
}

function EmptyStateGraphic({
  icon,
  size,
  color,
}: {
  icon: EmptyStateIcon
  size: number
  color: string
}) {
  if (typeof icon.render === "function") {
    return <>{icon.render({ size, color })}</>
  }
  if (icon.iconSet === "material") {
    return (
      <MaterialIcons name={icon.android as never} size={size} color={color} />
    )
  }
  if (Platform.OS === "ios") {
    return <SymbolView name={icon.ios as never} size={size} tintColor={color} />
  }
  if (typeof icon.android === "string") {
    return (
      <MaterialIcons name={icon.android as never} size={size} color={color} />
    )
  }
  return (
    <Host matchContents pointerEvents="none">
      <NativeIcon name={icon.android} size={size} color={color} />
    </Host>
  )
}

export function EmptyState({
  title,
  detail,
  action,
  icon = DEFAULT_ICON,
  layout = "screen",
  colors,
  titleClassName = "text-lg",
}: {
  title: string
  detail: string
  action?: ReactNode
  icon?: EmptyStateIcon
  layout?: EmptyStateLayout
  colors?: EmptyStateColors
  titleClassName?: string
}) {
  const palette = useThemePalette()
  const { height: windowHeight } = useWindowDimensions()
  const insets = useSafeAreaInsets()
  const headerHeight = useHeaderHeight()
  const isCompactLandscape = windowHeight < 480
  const iconSize = isCompactLandscape ? 56 : 80
  const containerGap = isCompactLandscape ? 16 : 24

  const availableHeight =
    windowHeight - insets.top - insets.bottom - headerHeight - TAB_BAR_ESTIMATE
  const minHeight =
    layout === "container"
      ? 0
      : Math.max(availableHeight - SCREEN_PAD, isCompactLandscape ? 0 : 260)
  const iconColor = resolveEmptyStateIconColor(colors, icon.tone, palette)

  return (
    <View
      className="flex-1 items-center justify-center px-6"
      style={{ minHeight, gap: containerGap }}
    >
      <EmptyStateGraphic icon={icon} size={iconSize} color={iconColor} />

      <View className="items-center" style={{ gap: 8 }}>
        <Text
          className={`text-center ${titleClassName}`}
          style={{ color: colors?.title ?? palette.text, fontWeight: "600" }}
        >
          {title}
        </Text>
        <Text
          selectable
          className="text-center text-base"
          style={{ color: colors?.detail ?? palette.textMuted, maxWidth: 280 }}
        >
          {detail}
        </Text>
      </View>

      {action ? (
        <View
          className="w-full flex-row justify-center"
          style={{ maxWidth: 280 }}
        >
          {action}
        </View>
      ) : null}
    </View>
  )
}
