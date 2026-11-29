import { ttsProviderMeta } from "@my-reader/tools/tts-providers"
import { Image, Platform, StyleSheet, Text, View } from "react-native"

import { useThemePalette } from "@/src/design/tokens"
import DROPBOX_GLYPH from "../../../assets/images/providers/dropbox-glyph-128.png"
import GOOGLE_DRIVE_LOGO from "../../../assets/images/providers/google-drive-2026.png"
import type { ListRowIcon } from "./list-row"
import { PlatformIcon } from "./platform-icon"

type ProviderIconProps = {
  size?: number
}

export function GoogleDriveIcon({ size = 24 }: ProviderIconProps) {
  return (
    <Image
      source={GOOGLE_DRIVE_LOGO}
      accessible={false}
      style={{ width: size, height: size }}
      resizeMode="contain"
    />
  )
}

export function DropboxIcon({ size = 24 }: ProviderIconProps) {
  return (
    <View
      style={{
        width: size,
        height: size,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <Image
        source={DROPBOX_GLYPH}
        accessible={false}
        style={{ width: size * 1.5, height: size * 1.5 }}
        resizeMode="contain"
      />
    </View>
  )
}

export function S3StorageIcon({ size = 24 }: ProviderIconProps) {
  const palette = useThemePalette()
  return (
    <PlatformIcon
      name={{ ios: "externaldrive.fill", android: "storage" }}
      size={size}
      color={palette.primary}
    />
  )
}

export function TtsProviderMonogramIcon({
  kind,
  size = 24,
}: ProviderIconProps & { kind: string }) {
  const palette = useThemePalette()
  const fontSize = Math.max(9, Math.round(size * 0.44))
  return (
    <View
      accessible={false}
      style={[
        styles.monogramBadge,
        {
          width: size,
          height: size,
          borderRadius: Math.max(5, Math.round(size * 0.24)),
          backgroundColor: palette.border,
        },
      ]}
    >
      <Text
        allowFontScaling={false}
        adjustsFontSizeToFit
        minimumFontScale={0.8}
        numberOfLines={1}
        style={[
          styles.monogramText,
          { fontSize, color: palette.text },
          Platform.OS === "android" && styles.androidText,
        ]}
      >
        {ttsProviderMeta(kind).monogram}
      </Text>
    </View>
  )
}

export function ttsProviderRowIcon(kind: string): ListRowIcon {
  return {
    render: ({ size }) => <TtsProviderMonogramIcon kind={kind} size={size} />,
  }
}

const styles = StyleSheet.create({
  monogramBadge: {
    alignItems: "center",
    justifyContent: "center",
  },
  monogramText: {
    fontWeight: "600",
    letterSpacing: -0.3,
  },
  androidText: {
    includeFontPadding: false,
  },
})
