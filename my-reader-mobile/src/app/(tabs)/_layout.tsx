import MaterialIcons from "@expo/vector-icons/MaterialIcons"
import chroma from "chroma-js"
import { usePathname } from "expo-router"
import { Tabs, TabList, TabSlot, TabTrigger } from "expo-router/ui"
import { NativeTabs } from "expo-router/unstable-native-tabs"
import { useContext, useState, type Context } from "react"
import { useTranslation } from "react-i18next"
import { Platform, StyleSheet, useWindowDimensions } from "react-native"
import {
  SafeAreaInsetsContext,
  type EdgeInsets,
} from "react-native-safe-area-context"

import { useThemePalette } from "@/src/design/tokens"
import { LibraryTabVisibilityContext } from "@/src/features/library/components/library-tab-visibility"
import { Pressable, Text, View } from "@/tw"

const Trigger = NativeTabs.Trigger
const ZERO_INSETS: EdgeInsets = { top: 0, right: 0, bottom: 0, left: 0 }

export default function TabsLayout() {
  const palette = useThemePalette()
  const { t } = useTranslation()
  const pathname = usePathname()
  const { width } = useWindowDimensions()
  const insets =
    useContext(
      SafeAreaInsetsContext as unknown as Context<EdgeInsets | null>,
    ) ?? ZERO_INSETS
  const [libraryVisible, setLibraryVisible] = useState(false)
  const useAndroidRail = Platform.OS === "android" && width >= 600
  // Material also uses the indicator drawable as the ripple's alpha mask.
  const indicatorColor = chroma
    .mix(palette.surface, palette.primary, 0.12, "rgb")
    .hex()

  if (useAndroidRail) {
    const activeTab = pathname.startsWith("/library")
      ? "library"
      : pathname.startsWith("/settings")
        ? "settings"
        : "home"
    const railItems = [
      {
        name: "home" as const,
        href: "/home" as const,
        testID: "tab-home",
        icon: "home-filled" as const,
        label: t("tabs.home"),
      },
      {
        name: "library" as const,
        href: "/library" as const,
        testID: "tab-library",
        icon: "local-library" as const,
        label: t("tabs.library"),
      },
      {
        name: "settings" as const,
        href: "/settings" as const,
        testID: "tab-settings",
        icon: "settings" as const,
        label: t("tabs.settings"),
      },
    ]

    return (
      <LibraryTabVisibilityContext value={activeTab === "library"}>
        <Tabs>
          <View
            className="flex-1 flex-row"
            style={{ backgroundColor: palette.background }}
          >
            <View
              accessibilityRole="tablist"
              className="items-center gap-3 py-4"
              style={{
                width: 88 + insets.left,
                paddingTop: Math.max(insets.top + 12, 20),
                paddingBottom: Math.max(insets.bottom + 12, 20),
                paddingLeft: insets.left,
                backgroundColor: palette.surface,
                borderRightColor: palette.border,
                borderRightWidth: StyleSheet.hairlineWidth,
              }}
            >
              {railItems.map((item) => {
                const selected = activeTab === item.name
                return (
                  <TabTrigger
                    key={item.name}
                    name={item.name}
                    href={item.href}
                    asChild
                  >
                    <Pressable
                      testID={item.testID}
                      accessibilityRole="tab"
                      accessibilityState={{ selected }}
                      accessibilityLabel={item.label}
                      style={{
                        width: 80,
                        flexDirection: "column",
                        alignItems: "center",
                        justifyContent: "center",
                        paddingVertical: 6,
                      }}
                    >
                      <View className="w-full flex-col items-center justify-center gap-1 px-1">
                        <View
                          className="h-8 w-14 items-center justify-center rounded-full"
                          style={{
                            backgroundColor: selected
                              ? indicatorColor
                              : "transparent",
                          }}
                        >
                          <MaterialIcons
                            name={item.icon}
                            size={24}
                            color={
                              selected ? palette.primary : palette.textMuted
                            }
                          />
                        </View>
                        <Text
                          numberOfLines={1}
                          maxFontSizeMultiplier={1.2}
                          textBreakStrategy="simple"
                          className="w-full text-center text-xs font-medium"
                          style={{
                            color: selected
                              ? palette.primary
                              : palette.textMuted,
                          }}
                        >
                          {item.label}
                        </Text>
                      </View>
                    </Pressable>
                  </TabTrigger>
                )
              })}
            </View>
            <View className="min-w-0 flex-1">
              <SafeAreaInsetsContext.Provider value={{ ...insets, left: 0 }}>
                <TabSlot />
              </SafeAreaInsetsContext.Provider>
            </View>
          </View>
          <TabList style={{ display: "none" }}>
            {railItems.map((item) => (
              <TabTrigger key={item.name} name={item.name} href={item.href} />
            ))}
          </TabList>
        </Tabs>
      </LibraryTabVisibilityContext>
    )
  }

  return (
    <LibraryTabVisibilityContext value={libraryVisible}>
      <NativeTabs
        sidebarAdaptable
        tintColor={palette.primary}
        iconColor={{ default: palette.textMuted, selected: palette.primary }}
        labelStyle={{
          default: { color: palette.textMuted },
          selected: { color: palette.primary },
        }}
        backgroundColor={palette.surface}
        indicatorColor={indicatorColor}
        rippleColor={chroma(palette.primary).alpha(0.16).css()}
      >
        <Trigger
          name="home"
          unstable_nativeProps={{ tabBarItemTestID: "tab-home" }}
        >
          <Trigger.Icon
            sf={{ default: "house", selected: "house.fill" }}
            src={{
              default: (
                <Trigger.VectorIcon family={MaterialIcons} name="home-filled" />
              ),
              selected: (
                <Trigger.VectorIcon family={MaterialIcons} name="home-filled" />
              ),
            }}
          />
          <Trigger.Label>{t("tabs.home")}</Trigger.Label>
        </Trigger>
        <Trigger
          name="library"
          unstable_nativeProps={{
            tabBarItemTestID: "tab-library",
            onDidAppear: () => setLibraryVisible(true),
            onWillDisappear: () => setLibraryVisible(false),
          }}
        >
          <Trigger.Icon
            sf={{ default: "books.vertical", selected: "books.vertical.fill" }}
            md="newsstand"
          />
          <Trigger.Label>{t("tabs.library")}</Trigger.Label>
        </Trigger>
        <Trigger
          name="settings"
          unstable_nativeProps={{ tabBarItemTestID: "tab-settings" }}
        >
          <Trigger.Icon
            sf={{ default: "gearshape", selected: "gearshape.fill" }}
            src={{
              default: (
                <Trigger.VectorIcon family={MaterialIcons} name="settings" />
              ),
              selected: (
                <Trigger.VectorIcon family={MaterialIcons} name="settings" />
              ),
            }}
          />
          <Trigger.Label>{t("tabs.settings")}</Trigger.Label>
        </Trigger>
      </NativeTabs>
    </LibraryTabVisibilityContext>
  )
}
