import { useVirtualizer } from "@tanstack/react-virtual"
import {
  ArrowUpRight,
  Check,
  CircleCheck,
  Pencil,
  Trash2,
  type LucideIcon,
} from "lucide-react"
import {
  Fragment,
  useEffect,
  useState,
  useRef,
  type CSSProperties,
  type ReactNode,
} from "react"
import { useTranslation } from "react-i18next"
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "@/components/ui/context-menu"
import { cn } from "@/lib/utils"
import { ReaderSidePanelScrollArea } from "./ReaderSidePanelChrome"
import {
  ReaderListFooter,
  type ReaderListSelectionLabels,
} from "./ReaderListFooter"

type ReaderListRow = {
  id: string
  title?: string
  content?: ReactNode
  description?: string | null
  leading?: ReactNode
  trailing?: ReactNode
  action?: ReactNode
  active?: boolean
  selectable?: boolean
}
type ReaderListAction = { label: string; onSelect: (id: string) => void }

export function ReaderItemList({
  rows,
  labels,
  mutating = false,
  themeStyle,
  children,
  afterRows,
  hasHiddenSelectableRows = false,
  onSelectionModeChange,
  footerActions,
  footerStatus,
  onOpen,
  editAction,
  jumpAction,
  onDelete,
  virtualized = false,
  initialIndex = -1,
}: {
  virtualized?: boolean
  initialIndex?: number
  rows: ReaderListRow[]
  labels: ReaderListSelectionLabels
  mutating?: boolean
  themeStyle?: CSSProperties
  children?: ReactNode
  afterRows?: ReactNode
  hasHiddenSelectableRows?: boolean
  onSelectionModeChange?: (selecting: boolean) => void
  footerActions?: ReactNode
  footerStatus?: ReactNode
  onOpen?: (id: string) => void
  editAction?: ReaderListAction
  jumpAction?: ReaderListAction
  onDelete?: (ids: string[]) => void | Promise<void>
}) {
  const viewportRef = useRef<HTMLDivElement>(null)
  const positioned = useRef(false)
  const virtualizer = useVirtualizer({
    count: virtualized ? rows.length : 0,
    getScrollElement: () => viewportRef.current,
    estimateSize: () => 84,
    getItemKey: (index) => rows[index]!.id,
    overscan: 5,
  })
  useEffect(() => {
    if (!virtualized || positioned.current || !rows.length || initialIndex < 0)
      return
    positioned.current = true
    virtualizer.scrollToIndex(initialIndex, { align: "center" })
  }, [virtualized, initialIndex, rows.length, virtualizer])

  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set())
  const [selecting, setSelecting] = useState(false)
  const selectableRows = rows.filter((row) => row.selectable !== false)
  const selectedRows = selectableRows.filter((row) => selectedIds.has(row.id))
  const selectionMode = selecting || selectedRows.length > 0
  const allSelected =
    selectableRows.length > 0 && selectedRows.length === selectableRows.length

  useEffect(() => {
    onSelectionModeChange?.(selectionMode)
  }, [onSelectionModeChange, selectionMode])

  useEffect(() => {
    if (!selectionMode) return
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setSelecting(false)
        setSelectedIds(new Set())
      }
    }
    window.addEventListener("keydown", handleKeyDown)
    return () => window.removeEventListener("keydown", handleKeyDown)
  }, [selectionMode])

  function toggleSelection(id: string) {
    setSelecting(true)
    setSelectedIds((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  async function deleteRows(ids: string[]) {
    if (mutating || !onDelete || ids.length === 0) return
    try {
      await onDelete(ids)
      if (selectionMode) {
        setSelectedIds(
          (current) => new Set([...current].filter((id) => !ids.includes(id))),
        )
        if (selectedRows.every((row) => ids.includes(row.id)))
          setSelecting(false)
      }
    } catch {
      // The owner displays mutation errors; keep the selection for retry.
    }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col" style={themeStyle}>
      {virtualized && children ? (
        <div className="px-4 pt-3">{children}</div>
      ) : null}
      <ReaderSidePanelScrollArea
        viewportRef={viewportRef}
        className="flex min-h-full flex-col"
      >
        <div className="flex flex-1 flex-col px-4 py-3">
          {!virtualized ? children : null}
          <ul
            className={virtualized ? "relative" : "space-y-0.5"}
            style={
              virtualized ? { height: virtualizer.getTotalSize() } : undefined
            }
          >
            {(virtualized
              ? virtualizer.getVirtualItems()
              : rows.map((_, index) => ({ index, start: 0 }))
            ).map((item) => {
              const row = rows[item.index]!
              return (
                <ReaderListItem
                  key={row.id}
                  row={row}
                  itemIndex={item.index}
                  itemStart={item.start}
                  virtualized={virtualized}
                  measureElement={virtualizer.measureElement}
                  selected={selectedIds.has(row.id)}
                  selectionMode={selectionMode}
                  mutating={mutating}
                  themeStyle={themeStyle}
                  labels={labels}
                  jumpAction={jumpAction}
                  editAction={editAction}
                  canDelete={Boolean(onDelete)}
                  onOpen={onOpen}
                  onToggleSelection={toggleSelection}
                  onDeleteRow={(id) => void deleteRows([id])}
                />
              )
            })}
          </ul>
          {!virtualized ? afterRows : null}
        </div>
      </ReaderSidePanelScrollArea>
      {footerStatus ? (
        <div className="shrink-0 px-4 py-2">{footerStatus}</div>
      ) : null}
      <ReaderListFooter
        labels={labels}
        selectionMode={selectionMode}
        count={selectedRows.length}
        allSelected={allSelected}
        selectionDisabled={
          mutating ||
          (!selectionMode &&
            selectableRows.length === 0 &&
            !hasHiddenSelectableRows)
        }
        selectAllDisabled={mutating || selectableRows.length === 0}
        deleteDisabled={mutating || !onDelete}
        onToggleSelection={() => {
          setSelecting(!selectionMode)
          setSelectedIds(new Set())
        }}
        onToggleAll={() =>
          setSelectedIds(
            allSelected
              ? new Set()
              : new Set(selectableRows.map((row) => row.id)),
          )
        }
        onDelete={() => void deleteRows(selectedRows.map((row) => row.id))}
      >
        {footerActions}
      </ReaderListFooter>
    </div>
  )
}

function ReaderListItem({
  row,
  itemIndex,
  itemStart,
  virtualized,
  measureElement,
  selected,
  selectionMode,
  mutating,
  themeStyle,
  labels,
  jumpAction,
  editAction,
  canDelete,
  onOpen,
  onToggleSelection,
  onDeleteRow,
}: {
  row: ReaderListRow
  itemIndex: number
  itemStart: number
  virtualized: boolean
  measureElement: (node: HTMLLIElement | null) => void
  selected: boolean
  selectionMode: boolean
  mutating: boolean
  themeStyle?: CSSProperties
  labels: ReaderListSelectionLabels
  jumpAction?: ReaderListAction
  editAction?: ReaderListAction
  canDelete: boolean
  onOpen?: (id: string) => void
  onToggleSelection: (id: string) => void
  onDeleteRow: (id: string) => void
}) {
  const { t } = useTranslation()
  const selectable = row.selectable !== false
  const itemStyle: CSSProperties | undefined = virtualized
    ? {
        position: "absolute",
        top: 0,
        left: 0,
        width: "100%",
        transform: `translateY(${itemStart}px)`,
      }
    : undefined
  const button = (
    <li
      data-index={itemIndex}
      ref={virtualized ? measureElement : undefined}
      className={row.action ? "flex items-start gap-1" : undefined}
      style={itemStyle}
    >
      <button
        type="button"
        aria-current={!selectionMode && row.active ? "location" : undefined}
        aria-pressed={selectionMode && selectable ? selected : undefined}
        disabled={mutating || (selectionMode && !selectable)}
        className={`reader-chrome-toc-item flex min-w-0 flex-1 items-start gap-2.5 rounded-md px-2 py-2.5 text-start transition-colors disabled:opacity-50 ${row.action ? "" : "w-full"} ${selected ? "bg-[var(--reader-chrome-toc-row-active)]" : ""}`}
        onClick={() => {
          if (selectionMode) onToggleSelection(row.id)
          else onOpen?.(row.id)
        }}
      >
        {selectionMode ? (
          <ReaderListSelectionDot selected={selected} selectable={selectable} />
        ) : null}
        <ReaderListRowContent row={row} />
      </button>
      {!selectionMode && row.action ? (
        <span className="shrink-0 pt-2">{row.action}</span>
      ) : null}
    </li>
  )
  if (!selectable) return <Fragment>{button}</Fragment>
  return (
    <ContextMenu modal={false}>
      <ContextMenuTrigger asChild>{button}</ContextMenuTrigger>
      <ContextMenuContent className="z-80 w-40" style={themeStyle}>
        <ReaderListContextAction
          action={jumpAction}
          id={row.id}
          disabled={mutating}
          icon={ArrowUpRight}
        />
        <ContextMenuItem
          disabled={mutating}
          onSelect={() => onToggleSelection(row.id)}
        >
          <CircleCheck />
          {selected ? labels.deselect : labels.select}
        </ContextMenuItem>
        <ReaderListContextAction
          action={editAction}
          id={row.id}
          disabled={mutating}
          icon={Pencil}
        />
        <ContextMenuSeparator />
        <ContextMenuItem
          variant="destructive"
          disabled={mutating || !canDelete}
          onSelect={() => onDeleteRow(row.id)}
        >
          <Trash2 />
          {t("common.delete")}
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  )
}

function ReaderListSelectionDot({
  selected,
  selectable,
}: {
  selected: boolean
  selectable: boolean
}) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full border transition-colors",
        selected
          ? "border-reader-chrome-active bg-reader-chrome-active text-[var(--reader-panel-bg)]"
          : "border-reader-chrome-muted text-transparent",
        { invisible: !selectable },
      )}
    >
      <Check className="size-3" strokeWidth={2.5} />
    </span>
  )
}

function ReaderListContextAction({
  action,
  id,
  disabled,
  icon: Icon,
}: {
  action?: ReaderListAction
  id: string
  disabled: boolean
  icon: LucideIcon
}) {
  if (!action) return null
  return (
    <ContextMenuItem disabled={disabled} onSelect={() => action.onSelect(id)}>
      <Icon />
      {action.label}
    </ContextMenuItem>
  )
}

function ReaderListRowContent({ row }: { row: ReaderListRow }) {
  return (
    <span className="min-w-0 flex-1">
      {row.content ?? (
        <>
          <span className="flex min-w-0 items-start gap-3">
            <span className="flex min-w-0 flex-1 items-center gap-2 text-sm font-medium leading-5">
              {row.leading ? (
                <span className="shrink-0">{row.leading}</span>
              ) : null}
              <span className="line-clamp-2 min-w-0 flex-1">{row.title}</span>
            </span>
            {row.trailing ? (
              <span className="shrink-0 text-xs leading-5 tabular-nums text-reader-chrome-muted">
                {row.trailing}
              </span>
            ) : null}
          </span>
          {row.description ? (
            <span className="mt-0.5 block truncate text-xs leading-4 text-reader-chrome-muted">
              {row.description}
            </span>
          ) : null}
        </>
      )}
    </span>
  )
}
