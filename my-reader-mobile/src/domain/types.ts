import type {
  DataSource,
  DataSourceWebdav,
  DataSourceOnedrive,
} from "@my-reader/tools/types/data-source"
import type { Library } from "@my-reader/tools/types/library"
import type { FileState } from "../services/core/content"
export { isRemoteLibrarySourceType as isRemoteSourceType } from "@my-reader/tools/types/library"

export type BookItem = {
  id: string
  uuid?: string
  calibreId?: number
  title: string
  author: string
  authors?: string[]
  formats?: string[]
  readableFormats?: string[]
  preferredFormat?: string | null
  coverUri?: BookCoverUri
  /** Stable, non-secret identity used while a remote cover URL is resolved. */
  coverKey?: string
  progress?: number
  path?: string
  hasCover?: boolean
  timestamp?: string | null
  importStatus?: "importing"
}

export type BookCoverUri =
  | string
  | { uri: string; headers?: Record<string, string> }

export type { DataSource, DataSourceWebdav, DataSourceOnedrive, Library }

export type LocalState = FileState["localState"]
