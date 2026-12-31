import type { DataSource, Library } from "../types"
import { LOCAL_LIBRARY_DATA_SOURCE_ID } from "../../constants/local-library-data-source"
import {
  libraryRootUri,
  librarySidecarRootUri,
} from "@/src/services/fs/library-paths"
import { SyncConfigError } from "../../errors"
import { resolveRemoteBackend } from "../../services/remote/factory"
import type { RemoteBackend } from "../../services/remote/backend"
import type { RemoteCredential } from "my-reader-core"
import { LocalDirectBackend } from "./local"

export type SyncBackend = RemoteBackend | LocalDirectBackend

export type ResolvedSyncTarget = {
  backend: SyncBackend
  credential?: RemoteCredential
  dataSourceId: string
  libraryId: string
  /** Calibre tree root (metadata, books, covers). */
  libraryRootUri: string
  /** Root for `{root}/.myreader/` sidecar data. */
  librarySidecarRootUri: string
}

export async function resolveSyncTarget(
  library: Library,
  dataSources: DataSource[],
): Promise<ResolvedSyncTarget> {
  const rootUri = libraryRootUri(library)
  const sidecarRootUri = librarySidecarRootUri(library)

  if (library.sourceType === "webdav") {
    const rawSource = dataSources.find(
      (item) => item.id === library.dataSourceId && item.type === "webdav",
    )
    if (!rawSource || rawSource.type !== "webdav") {
      throw new SyncConfigError("sync.webdavSourceNotFound")
    }
    const resolved = await resolveRemoteBackend(rawSource, library)
    if (!resolved) throw new SyncConfigError("sync.webdavPasswordMissing")
    return {
      backend: resolved.backend,
      credential: resolved.credential,
      dataSourceId: rawSource.id,
      libraryId: library.id,
      libraryRootUri: rootUri,
      librarySidecarRootUri: sidecarRootUri,
    }
  }

  if (library.sourceType === "onedrive") {
    const rawSource = dataSources.find(
      (item) => item.id === library.dataSourceId && item.type === "onedrive",
    )
    if (!rawSource || rawSource.type !== "onedrive") {
      throw new SyncConfigError("sync.onedriveSourceNotFound")
    }
    const resolved = await resolveRemoteBackend(rawSource, library)
    if (!resolved) throw new SyncConfigError("sync.onedriveRefreshTokenMissing")
    return {
      backend: resolved.backend,
      credential: resolved.credential,
      dataSourceId: rawSource.id,
      libraryId: library.id,
      libraryRootUri: rootUri,
      librarySidecarRootUri: sidecarRootUri,
    }
  }

  if (
    library.sourceType === "gdrive" ||
    library.sourceType === "dropbox" ||
    library.sourceType === "s3"
  ) {
    const rawSource = dataSources.find(
      (item) =>
        item.id === library.dataSourceId && item.type === library.sourceType,
    )
    if (!rawSource) {
      throw new SyncConfigError("sync.remoteSourceNotFound")
    }
    const resolved = await resolveRemoteBackend(rawSource, library)
    if (!resolved) throw new SyncConfigError("sync.remoteCredentialsMissing")
    return {
      backend: resolved.backend,
      credential: resolved.credential,
      dataSourceId: rawSource.id,
      libraryId: library.id,
      libraryRootUri: rootUri,
      librarySidecarRootUri: sidecarRootUri,
    }
  }

  const backend = new LocalDirectBackend(rootUri)
  return {
    backend,
    dataSourceId: library.dataSourceId ?? LOCAL_LIBRARY_DATA_SOURCE_ID,
    libraryId: library.id,
    libraryRootUri: rootUri,
    librarySidecarRootUri: sidecarRootUri,
  }
}

export function isRemoteBackend(
  backend: SyncBackend,
): backend is RemoteBackend {
  return backend.kind !== "local-direct"
}
