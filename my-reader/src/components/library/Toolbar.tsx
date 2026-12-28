import {
  ArrowLeft,
  ArrowUpDown,
  BookPlus,
  Check,
  ChevronDown,
  LayoutGrid,
  List,
  Loader2,
  Search,
} from "lucide-react"
import { useTranslation } from "react-i18next"

import { Button, buttonVariants } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { CatalogTokenField } from "./CatalogTokenField"
import {
  EMPTY_NAVIGATION,
  type CatalogFacetKind,
  type CatalogNavigation,
  type CatalogToken,
} from "@my-reader/tools/catalog-navigation"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover"
import { cn } from "@/lib/utils"
import type { LibrarySortOption } from "@/types/libraryUi"

function useSortLabels(): Record<LibrarySortOption, string> {
  const { t } = useTranslation()
  return {
    recent: t("library.sort.recent"),
    title: t("library.sort.title"),
    author: t("library.sort.author"),
    progress: t("library.sort.progress"),
  }
}

interface ToolbarProps {
  directory?: CatalogFacetKind
  onBack?: () => void
  tokens?: CatalogToken[]
  onTokensChange?: (tokens: CatalogToken[], query?: string) => void
  navigation?: CatalogNavigation
  searchQuery: string
  onSearchChange: (q: string) => void
  viewMode: "grid" | "list"
  onViewModeChange: (mode: "grid" | "list") => void
  sortBy: LibrarySortOption
  onSortChange: (sort: LibrarySortOption) => void
  canImportBook?: boolean
  importingBook?: boolean
  onImportBook?: () => void
}

export default function Toolbar({
  directory,
  onBack,
  tokens = [],
  onTokensChange = () => undefined,
  navigation = EMPTY_NAVIGATION,
  searchQuery,
  onSearchChange,
  viewMode,
  onViewModeChange,
  sortBy,
  onSortChange,
  canImportBook = false,
  importingBook = false,
  onImportBook,
}: ToolbarProps) {
  const { t } = useTranslation()
  const sortLabels = useSortLabels()
  const showViewMode = !directory || directory === "series"
  const placeholder = directory
    ? t("catalog.searchDirectory", { kind: t(`catalog.${directory}`) })
    : undefined

  const sortOptions: LibrarySortOption[] = [
    "recent",
    "title",
    "author",
    "progress",
  ]

  return (
    <div
      data-tauri-drag-region
      className="toolbar-shell flex h-full min-w-0 flex-1 items-center gap-2 px-2 text-muted-foreground"
    >
      {onBack && (
        <Button
          variant="ghost"
          size="icon-sm"
          onClick={onBack}
          aria-label={t("common.back")}
        >
          <ArrowLeft />
        </Button>
      )}
      {/* Search */}
      <div className="toolbar-search-field relative min-w-0 flex-1 max-w-2xl rounded-md transition-colors hover:bg-accent/50 focus-within:bg-accent/50">
        <CatalogTokenField
          {...{
            tokens,
            placeholder,
            onTokensChange,
            navigation,
            searchQuery,
            onSearchChange,
          }}
        />
      </div>
      <Popover>
        <PopoverTrigger
          className={cn(
            buttonVariants({
              variant: searchQuery || tokens.length ? "secondary" : "ghost",
              size: "icon-sm",
            }),
            "toolbar-search-trigger relative hidden",
          )}
          title={t("library.searchPlaceholder")}
          aria-label={t("library.searchPlaceholder")}
        >
          <Search />
          {(Boolean(searchQuery.trim()) || tokens.length > 0) && (
            <span
              aria-hidden
              className="absolute top-1 end-1 size-1.5 rounded-full bg-primary"
            />
          )}
        </PopoverTrigger>
        <PopoverContent
          align="start"
          className="border-0 p-1"
          aria-label={t("library.searchPlaceholder")}
        >
          <CatalogTokenField
            {...{
              tokens,
              placeholder,
              onTokensChange,
              navigation,
              searchQuery,
              onSearchChange,
            }}
          />
        </PopoverContent>
      </Popover>

      <div
        data-tauri-drag-region
        className="ms-auto flex shrink-0 items-center"
      >
        {canImportBook && !directory && (
          <Button
            variant="ghost"
            size="icon-sm"
            title={t("library.importBook")}
            aria-label={t("library.importBook")}
            disabled={importingBook}
            onClick={onImportBook}
          >
            {importingBook ? (
              <Loader2 className="animate-spin" />
            ) : (
              <BookPlus />
            )}
          </Button>
        )}

        {/* View toggle */}
        {showViewMode && (
          <>
            <Button
              variant="ghost"
              size="icon-sm"
              title={t("library.gridView")}
              aria-label={t("library.gridView")}
              aria-pressed={viewMode === "grid"}
              className={cn(
                viewMode === "grid" && "bg-accent text-accent-foreground",
              )}
              onClick={() => onViewModeChange("grid")}
            >
              <LayoutGrid />
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              title={t("library.listView")}
              aria-label={t("library.listView")}
              aria-pressed={viewMode === "list"}
              className={cn(
                viewMode === "list" && "bg-accent text-accent-foreground",
              )}
              onClick={() => onViewModeChange("list")}
            >
              <List />
            </Button>
          </>
        )}
        {/* Sort */}
        {!directory && (
          <DropdownMenu>
            <DropdownMenuTrigger
              title={sortLabels[sortBy]}
              aria-label={sortLabels[sortBy]}
              className={cn(
                buttonVariants({
                  variant: "ghost",
                  size: "sm",
                  className: "toolbar-sort-trigger h-8 gap-1",
                }),
              )}
            >
              <ArrowUpDown className="size-3.5" />
              <span className="toolbar-sort-label text-xs">
                {sortLabels[sortBy]}
              </span>
              <ChevronDown className="toolbar-sort-chevron size-3 opacity-50" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-36">
              <DropdownMenuGroup>
                {sortOptions.map((option) => (
                  <DropdownMenuItem
                    key={option}
                    onClick={() => onSortChange(option)}
                    className="gap-2"
                  >
                    <Check
                      className={cn(
                        "size-3.5",
                        option === sortBy ? "opacity-100" : "opacity-0",
                      )}
                    />
                    {sortLabels[option]}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
    </div>
  )
}
