import {
  type CatalogLocation,
  parseCatalogLocation,
} from "@/lib/catalogLocation"
import type { DesktopTranslationKey } from "@my-reader/i18n/desktop"
import type { BuiltInBookCollectionId } from "@my-reader/tools/types/book-collection"
import {
  isRemoteLibrarySourceType,
  type Library as LibraryRecord,
  libraryTypeOf,
} from "@my-reader/tools/types/library"
import { Link, useLocation, useNavigate } from "@tanstack/react-router"
import {
  BookCopy,
  Check,
  ChevronsUpDown,
  House,
  Monitor,
  Moon,
  Palette,
  PlusCircle,
  Settings,
  Sun,
  Tags,
  User,
} from "lucide-react"
import { useEffect } from "react"
import { useTranslation } from "react-i18next"
import { useTheme } from "@/components/AppThemeProvider"
import { EntityIcon } from "@/components/common/EntityIcon"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarSeparator,
} from "@/components/ui/sidebar"
import { useFavoriteBookIds } from "@/hooks/queries/useFavoriteBooksQuery"
import { useLibrariesQuery } from "@/hooks/queries/useLibrariesQuery"
import { useHasLocalOnlyBooks } from "@/hooks/queries/useLocalOnlyBooksQuery"
import { usePendingBookUploads } from "@/hooks/queries/usePendingBookUploadsQuery"
import { useDownloadQueue } from "@/hooks/useDownloadProgress"
import { useLibraryUiStore } from "@/stores/libraryUiStore"
import type { AppThemeMode } from "@/types/readerUiPreferences"
import {
  type DesktopBookCollectionDefinition,
  getVisibleStorageBookCollections,
  getVisibleTransferBookCollections,
  PRIMARY_BOOK_COLLECTIONS,
} from "./bookCollectionDefinitions"

const THEME_OPTIONS: Array<{
  value: AppThemeMode
  icon: typeof Sun
  tKey: DesktopTranslationKey
}> = [
  { value: "light", icon: Sun, tKey: "theme.light" },
  { value: "dark", icon: Moon, tKey: "theme.dark" },
  { value: "system", icon: Monitor, tKey: "theme.system" },
]

interface AppSidebarProps {
  onAddLibrary: () => void
}

function useResetEmptyConditionalCollection(opts: {
  activeCollectionId: BuiltInBookCollectionId
  downloadingCount: number | undefined
  uploadingCount: number | undefined
  pendingUploadsLoading: boolean
  localOnlyBooksLoading: boolean
  hasLocalOnlyBooks: boolean
  setActiveCollectionId: (id: BuiltInBookCollectionId) => void
}) {
  const {
    activeCollectionId,
    downloadingCount,
    uploadingCount,
    pendingUploadsLoading,
    localOnlyBooksLoading,
    hasLocalOnlyBooks,
    setActiveCollectionId,
  } = opts
  useEffect(() => {
    const emptyDownloading =
      activeCollectionId === "downloading" && downloadingCount === 0
    const emptyUploading =
      activeCollectionId === "uploading" &&
      !pendingUploadsLoading &&
      uploadingCount === 0
    const emptyLocalOnly =
      activeCollectionId === "localOnly" &&
      !localOnlyBooksLoading &&
      !hasLocalOnlyBooks
    if (emptyDownloading || emptyUploading || emptyLocalOnly) {
      setActiveCollectionId("all")
    }
  }, [
    activeCollectionId,
    downloadingCount,
    uploadingCount,
    hasLocalOnlyBooks,
    localOnlyBooksLoading,
    pendingUploadsLoading,
    setActiveCollectionId,
  ])
}

function LibrarySwitcherHeader({
  libraries,
  activeLibraryId,
  activeLibraryIconKind,
  activeLibraryIconLabel,
  libraryLabel,
  onSwitchLibrary,
  onAddLibrary,
}: {
  libraries: ReturnType<typeof useLibrariesQuery>["data"]
  activeLibraryId: string | null
  activeLibraryIconKind: "myreaderLibrary" | "calibreLibrary"
  activeLibraryIconLabel: string
  libraryLabel: string
  onSwitchLibrary: (id: string) => void
  onAddLibrary: () => void
}) {
  const { t } = useTranslation()
  const list = libraries ?? []
  return (
    <SidebarHeader className="gap-0 overflow-x-hidden">
      <SidebarMenu>
        <SidebarMenuItem>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <SidebarMenuButton
                size="lg"
                tooltip={t("sidebar.switchLibrary")}
                className="data-[state=open]:bg-sidebar-accent data-[state=open]:text-sidebar-accent-foreground"
              >
                <EntityIcon
                  kind={activeLibraryIconKind}
                  label={activeLibraryIconLabel}
                />
                <div className="grid min-w-0 flex-1 text-left text-sm leading-tight group-data-[collapsible=icon]:hidden">
                  <span className="truncate font-semibold">MyReader</span>
                  <span className="truncate text-xs text-muted-foreground">
                    {libraryLabel}
                  </span>
                </div>
                <ChevronsUpDown className="ml-auto size-4 shrink-0 text-muted-foreground group-data-[collapsible=icon]:hidden" />
              </SidebarMenuButton>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              className="w-[--radix-dropdown-menu-trigger-width] min-w-56 rounded-lg"
              side="right"
              align="start"
              sideOffset={4}
            >
              <DropdownMenuLabel className="text-xs text-muted-foreground">
                {t("sidebar.libraries")}
              </DropdownMenuLabel>

              {list.length === 0 ? (
                <div className="px-2 py-1.5 text-sm text-muted-foreground">
                  {t("sidebar.noLibraries")}
                </div>
              ) : (
                list.map((lib) => {
                  const isMyReaderLibrary = libraryTypeOf(lib) === "myreader"
                  return (
                    <DropdownMenuItem
                      key={lib.id}
                      onClick={() => onSwitchLibrary(lib.id)}
                      className="gap-2 p-2"
                    >
                      <EntityIcon
                        kind={
                          isMyReaderLibrary
                            ? "myreaderLibrary"
                            : "calibreLibrary"
                        }
                        label={isMyReaderLibrary ? "MyReader" : "Calibre"}
                        variant="inline"
                      />
                      <span className="min-w-0 flex-1 truncate">
                        {lib.name}
                      </span>
                      {lib.id === activeLibraryId && (
                        <Check
                          data-testid="active-library-check"
                          className="ml-auto size-4 shrink-0 text-primary"
                        />
                      )}
                    </DropdownMenuItem>
                  )
                })
              )}

              <DropdownMenuSeparator />

              <DropdownMenuItem onClick={onAddLibrary} className="gap-2 p-2">
                <PlusCircle className="size-4 shrink-0" />
                <span className="font-medium text-muted-foreground">
                  {t("addLibraryForm.label")}
                </span>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </SidebarMenuItem>
      </SidebarMenu>
    </SidebarHeader>
  )
}

function SidebarFooterControls({
  theme,
  setTheme,
  isSettingsActive,
  catalogSearch,
}: {
  theme: AppThemeMode
  setTheme: (mode: AppThemeMode) => void
  isSettingsActive: boolean
  catalogSearch: CatalogLocation | undefined
}) {
  const { t } = useTranslation()
  return (
    <SidebarFooter className="overflow-x-hidden p-2">
      <SidebarMenu>
        <SidebarMenuItem>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <SidebarMenuButton tooltip={t("theme.label")}>
                <Palette />
                <span>{t("theme.label")}</span>
              </SidebarMenuButton>
            </DropdownMenuTrigger>
            <DropdownMenuContent side="right" align="end" sideOffset={8}>
              <DropdownMenuLabel className="text-xs text-muted-foreground">
                {t("theme.label")}
              </DropdownMenuLabel>
              <DropdownMenuRadioGroup
                value={theme}
                onValueChange={(value) => setTheme(value as AppThemeMode)}
              >
                {THEME_OPTIONS.map(({ value, icon: Icon, tKey }) => (
                  <DropdownMenuRadioItem
                    key={value}
                    value={value}
                    className="gap-2"
                  >
                    <Icon className="size-4" />
                    <span>{t(tKey)}</span>
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        </SidebarMenuItem>

        <SidebarMenuItem>
          <SidebarMenuButton
            asChild
            tooltip={t("sidebar.settings")}
            isActive={isSettingsActive}
          >
            <Link to="/settings" search={{ catalog: catalogSearch }}>
              <Settings />
              <span>{t("sidebar.settings")}</span>
            </Link>
          </SidebarMenuButton>
        </SidebarMenuItem>
      </SidebarMenu>
    </SidebarFooter>
  )
}

function SidebarBrowseGroup({
  directory,
  onSelectDirectory,
}: {
  directory: "tags" | "series" | "authors" | undefined
  onSelectDirectory: (dir: "tags" | "series" | "authors") => void
}) {
  const { t } = useTranslation()
  return (
    <SidebarGroup>
      <SidebarGroupLabel>{t("sidebar.browse")}</SidebarGroupLabel>
      <SidebarGroupContent>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              tooltip={t("sidebar.tags")}
              isActive={directory === "tags"}
              onClick={() => onSelectDirectory("tags")}
            >
              <Tags />
              <span>{t("sidebar.tags")}</span>
            </SidebarMenuButton>
          </SidebarMenuItem>

          <SidebarMenuItem>
            <SidebarMenuButton
              tooltip={t("sidebar.series")}
              isActive={directory === "series"}
              onClick={() => onSelectDirectory("series")}
            >
              <BookCopy />
              <span>{t("sidebar.series")}</span>
            </SidebarMenuButton>
          </SidebarMenuItem>

          <SidebarMenuItem>
            <SidebarMenuButton
              tooltip={t("sidebar.authors")}
              isActive={directory === "authors"}
              onClick={() => onSelectDirectory("authors")}
            >
              <User />
              <span>{t("sidebar.authors")}</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarGroupContent>
    </SidebarGroup>
  )
}

function resolveSidebarLibrarySummary(
  libraries: LibraryRecord[],
  activeLibraryId: string | null,
  noLibraryLabel: string,
) {
  const activeLibrary = libraries.find((l) => l.id === activeLibraryId) ?? null
  const activeLibraryType = activeLibrary
    ? libraryTypeOf(activeLibrary)
    : "myreader"
  const activeLibraryIconKind: "myreaderLibrary" | "calibreLibrary" =
    activeLibraryType === "myreader" ? "myreaderLibrary" : "calibreLibrary"
  const activeLibraryIconLabel =
    activeLibraryType === "myreader" ? "MyReader" : "Calibre"
  const isRemoteManagedLibrary = Boolean(
    activeLibrary &&
      activeLibraryType === "myreader" &&
      isRemoteLibrarySourceType(activeLibrary.sourceType),
  )
  return {
    activeLibraryIconKind,
    activeLibraryIconLabel,
    isRemoteManagedLibrary,
    totalCount: activeLibrary?.bookCount ?? 0,
    libraryLabel: activeLibrary?.name ?? noLibraryLabel,
  }
}

export default function AppSidebar({ onAddLibrary }: AppSidebarProps) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { data: libraries = [] } = useLibrariesQuery()
  const {
    activeLibraryId,
    activeCollectionId,
    homeActive,
    setActiveCollectionId,
    setHomeActive,
    switchLibrary,
  } = useLibraryUiStore()
  const { theme, setTheme } = useTheme()
  const {
    activeLibraryIconKind,
    activeLibraryIconLabel,
    isRemoteManagedLibrary,
    totalCount,
    libraryLabel,
  } = resolveSidebarLibrarySummary(
    libraries,
    activeLibraryId,
    t("sidebar.noLibrary"),
  )
  const { data: favoriteIds = [] } = useFavoriteBookIds(activeLibraryId)
  const downloadQueue = useDownloadQueue(activeLibraryId)
  const {
    data: pendingUploadBookUuids = [],
    isLoading: pendingUploadsLoading,
  } = usePendingBookUploads(activeLibraryId, isRemoteManagedLibrary)
  const { data: hasLocalOnlyBooks = false, isLoading: localOnlyBooksLoading } =
    useHasLocalOnlyBooks(activeLibraryId, isRemoteManagedLibrary)
  const location = useLocation()

  const catalogLocation = parseCatalogLocation(location.search.catalog)
  const directory = catalogLocation?.directory
  const selectedCollectionId = catalogLocation?.collection ?? activeCollectionId
  const isSettingsActive = location.pathname === "/settings"
  const isLibraryWorkspace =
    location.pathname === "/" || location.pathname.startsWith("/book/")
  const collectionCounts: Partial<Record<BuiltInBookCollectionId, number>> = {
    all: totalCount,
    favorites: favoriteIds.length,
    downloading: new Set(downloadQueue.map((entry) => entry.bookId)).size,
    uploading: pendingUploadBookUuids.length,
  }
  const visibleTransferCollections =
    getVisibleTransferBookCollections(collectionCounts)
  const visibleStorageCollections =
    getVisibleStorageBookCollections(hasLocalOnlyBooks)

  useResetEmptyConditionalCollection({
    activeCollectionId,
    downloadingCount: collectionCounts.downloading,
    uploadingCount: collectionCounts.uploading,
    pendingUploadsLoading,
    localOnlyBooksLoading,
    hasLocalOnlyBooks,
    setActiveCollectionId,
  })

  function renderBookCollection(collection: DesktopBookCollectionDefinition) {
    const Icon = collection.icon
    const count = collectionCounts[collection.id]
    const title = t(collection.titleKey)
    return (
      <SidebarMenuItem key={collection.id}>
        <SidebarMenuButton
          isActive={
            isLibraryWorkspace &&
            !homeActive &&
            !directory &&
            selectedCollectionId === collection.id
          }
          tooltip={title}
          onClick={() => {
            setActiveCollectionId(collection.id)
            void navigate({ to: "/", replace: true, search: {} })
          }}
        >
          <Icon />
          <span>{title}</span>
        </SidebarMenuButton>
        {typeof count === "number" ? (
          <SidebarMenuBadge className="group-data-[collapsible=icon]:hidden">
            {count.toLocaleString()}
          </SidebarMenuBadge>
        ) : null}
      </SidebarMenuItem>
    )
  }

  return (
    <Sidebar
      collapsible="icon"
      className="absolute h-full min-w-0 overflow-x-hidden touch-pan-y overscroll-x-none"
    >
      <LibrarySwitcherHeader
        libraries={libraries}
        activeLibraryId={activeLibraryId}
        activeLibraryIconKind={activeLibraryIconKind}
        activeLibraryIconLabel={activeLibraryIconLabel}
        libraryLabel={libraryLabel}
        onSwitchLibrary={(id) => void switchLibrary(id)}
        onAddLibrary={onAddLibrary}
      />

      <SidebarSeparator />

      <SidebarContent className="overflow-y-auto overflow-x-hidden touch-pan-y overscroll-x-none">
        <SidebarGroup>
          <SidebarGroupContent>
            <SidebarMenu>
              <SidebarMenuItem>
                <SidebarMenuButton
                  isActive={isLibraryWorkspace && homeActive && !directory}
                  tooltip={t("home.title")}
                  onClick={() => {
                    setHomeActive(true)
                    void navigate({ to: "/", replace: true, search: {} })
                  }}
                >
                  <House />
                  <span>{t("home.title")}</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
              {PRIMARY_BOOK_COLLECTIONS.map(renderBookCollection)}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>

        {visibleTransferCollections.length > 0 ? (
          <>
            <SidebarSeparator />
            <SidebarGroup>
              <SidebarGroupLabel>
                {t("library.collections.transferSection")}
              </SidebarGroupLabel>
              <SidebarGroupContent>
                <SidebarMenu>
                  {visibleTransferCollections.map(renderBookCollection)}
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>
          </>
        ) : null}

        {visibleStorageCollections.length > 0 ? (
          <>
            <SidebarSeparator />
            <SidebarGroup>
              <SidebarGroupLabel>
                {t("library.collections.storageSection")}
              </SidebarGroupLabel>
              <SidebarGroupContent>
                <SidebarMenu>
                  {visibleStorageCollections.map(renderBookCollection)}
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>
          </>
        ) : null}

        <SidebarSeparator />

        <SidebarBrowseGroup
          directory={directory}
          onSelectDirectory={(nextDirectory) => {
            setHomeActive(false)
            void navigate({
              to: "/",
              replace: true,
              search: { catalog: { directory: nextDirectory } },
            })
          }}
        />
      </SidebarContent>

      <SidebarFooterControls
        theme={theme}
        setTheme={setTheme}
        isSettingsActive={isSettingsActive}
        catalogSearch={location.search.catalog}
      />
    </Sidebar>
  )
}
