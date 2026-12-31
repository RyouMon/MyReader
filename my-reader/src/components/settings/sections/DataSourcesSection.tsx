import type { DataSource } from "@my-reader/tools/types/data-source"
import { Unplug } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { AddPanelButton } from "@/components/common/AddPanelButton"
import { AppRow } from "@/components/common/AppRow"
import { RowActions } from "@/components/common/RowActions"
import { EntityIcon, type EntityIconKind } from "@/components/common/EntityIcon"
import { GroupList, GroupListItem } from "@/components/common/GroupList"
import { SectionHeader } from "@/components/common/SectionHeader"
import { AddDataSourceDialog } from "@/components/settings/AddDataSourceDialog"
import {
  useDataSourceMutations,
  useDataSourcesQuery,
} from "@/hooks/queries/useDataSourcesQuery"

export default function DataSourcesSection() {
  const { t } = useTranslation()
  const { data: dataSources = [] } = useDataSourcesQuery()
  const { deleteDataSource } = useDataSourceMutations()

  const [addDataSourceOpen, setAddDataSourceOpen] = useState(false)
  const [editingSource, setEditingSource] = useState<DataSource | null>(null)

  return (
    <div className="flex h-full flex-col">
      <div className="shrink-0 border-b border-border px-7 py-5 pb-4">
        <h1 className="text-xl font-semibold">
          {t("settings.dataSources.title")}
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {t("settings.dataSources.description")}
        </p>
      </div>

      <div className="flex-1 overflow-y-auto px-7 py-5">
        <section className="mb-5">
          <SectionHeader title={t("settings.dataSources.configured")} />

          <GroupList>
            <LocalStorageStaticRow />
            {dataSources.map((source) => (
              <DataSourceCard
                key={source.id}
                source={source}
                onEdit={() => setEditingSource(source)}
                onDelete={deleteDataSource}
              />
            ))}
          </GroupList>
        </section>

        <div className="overflow-hidden rounded-lg border border-dashed border-border">
          <AddPanelButton
            label={t("addDataSourceForm.label")}
            onClick={() => {
              setEditingSource(null)
              setAddDataSourceOpen(true)
            }}
          />
        </div>
      </div>

      <AddDataSourceDialog
        open={addDataSourceOpen || editingSource !== null}
        editingSource={editingSource}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) {
            setAddDataSourceOpen(false)
            setEditingSource(null)
          } else {
            setAddDataSourceOpen(true)
          }
        }}
      />
    </div>
  )
}

function LocalStorageStaticRow() {
  const { t } = useTranslation()
  return (
    <GroupListItem>
      <AppRow
        head={
          <EntityIcon
            kind="localDataSource"
            label={t("addLibraryForm.typeLocal")}
          />
        }
        body={t("constants.localDataSourceName")}
        detail={t("settings.dataSources.localDetail")}
        detailClassName="font-mono"
      />
    </GroupListItem>
  )
}

interface DataSourceCardProps {
  source: DataSource
  onEdit: () => void
  onDelete: (id: string) => Promise<void>
}

function DataSourceCard({ source, onEdit, onDelete }: DataSourceCardProps) {
  const { t } = useTranslation()
  let bodyText = source.name
  let secondaryText: string | undefined
  let iconKind: EntityIconKind = "webdavDataSource"
  let iconLabel = t("addLibraryForm.typeWebdav")

  switch (source.type) {
    case "webdav":
      secondaryText = `${source.endpoint} · ${source.username}`
      break
    case "onedrive":
      iconKind = "onedriveDataSource"
      iconLabel = t("addDataSourceForm.typeOnedrive")
      bodyText = source.displayName || source.name || "OneDrive"
      secondaryText = source.email || undefined
      break
    case "gdrive":
      iconKind = "gdriveDataSource"
      iconLabel = t("addDataSourceForm.typeGdrive")
      bodyText = source.displayName || source.name || "Google Drive"
      secondaryText = source.email || undefined
      break
    case "dropbox":
      iconKind = "dropboxDataSource"
      iconLabel = t("addDataSourceForm.typeDropbox")
      bodyText = source.displayName || source.name || "Dropbox"
      secondaryText = source.email || undefined
      break
    case "s3":
      iconKind = "s3DataSource"
      iconLabel = t("addDataSourceForm.typeS3")
      secondaryText = `${source.endpoint}/${source.bucket}`
      break
  }

  return (
    <GroupListItem>
      <AppRow
        head={<EntityIcon kind={iconKind} label={iconLabel} />}
        body={bodyText}
        detail={secondaryText}
        detailClassName="font-mono"
        actions={
          source.readonly ? (
            <div className="flex size-[30px] items-center justify-center rounded-md text-muted-foreground">
              <Unplug className="size-3.5" />
            </div>
          ) : (
            <RowActions
              name={bodyText}
              onEdit={onEdit}
              onDelete={() => onDelete(source.id)}
            />
          )
        }
      />
    </GroupListItem>
  )
}
