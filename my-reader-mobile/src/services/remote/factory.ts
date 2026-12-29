import type {
  DataSource,
  DataSourceWebdav,
} from "@my-reader/tools/types/data-source"
import type { Library } from "@my-reader/tools/types/library"
import { refreshAccessToken } from "../auth/onedrive"
import { storageScopeRemoteRoot, type RemoteCredential } from "my-reader-core"
import { resolveRemoteCredential } from "../core/remote-credentials"
import { setCachedAuth } from "./auth-cache"
import type { RemoteBackend } from "./backend"
import {
  readWebDavPassword,
  readOneDriveRefreshToken,
} from "../storage/credentials"

import { OneDriveRemoteBackend } from "./onedrive/backend"
import { WebDavRemoteBackend } from "./webdav/backend"
import { CoreRemoteBackend } from "./core-backend"
import { CredentialError } from "../../errors"

type WebDavDataSource = DataSourceWebdav & { password: string }

export type ResolvedRemoteBackend = {
  backend: RemoteBackend
  credential: RemoteCredential
}

export async function resolveRemoteBackend(
  dataSource: DataSource,
  library: Library,
): Promise<ResolvedRemoteBackend | null> {
  if (
    library.dataSourceId !== dataSource.id ||
    library.sourceType !== dataSource.type
  )
    return null
  switch (dataSource.type) {
    case "onedrive":
      return resolveOneDriveBackend(dataSource, library)
    case "webdav":
      return resolveWebDavBackend(dataSource, library)
    case "gdrive":
    case "dropbox":
    case "s3":
      return resolveCoreBackend(dataSource, library)
  }
}

async function resolveOneDriveBackend(
  dataSource: Extract<DataSource, { type: "onedrive" }>,
  library: Library,
): Promise<ResolvedRemoteBackend | null> {
  if (!(await readOneDriveRefreshToken(dataSource.id))) return null
  const { accessToken, expiresAt } = await refreshAccessToken(dataSource.id)
  setCachedAuth(
    dataSource.id,
    { Authorization: `Bearer ${accessToken}` },
    expiresAt,
  )
  return {
    backend: new OneDriveRemoteBackend(
      dataSource.id,
      storageScopeRemoteRoot(
        dataSource.rootPath ?? undefined,
        library.sourcePath ?? "",
      ),
    ),
    credential: { kind: "onedrive", accessToken },
  }
}

async function resolveWebDavBackend(
  dataSource: Extract<DataSource, { type: "webdav" }>,
  library: Library,
): Promise<ResolvedRemoteBackend | null> {
  const password = (await readWebDavPassword(dataSource.id)) ?? ""
  if (!password) return null
  const source: WebDavDataSource = { ...dataSource, password }
  return {
    backend: new WebDavRemoteBackend(
      { ...source, rootPath: null },
      storageScopeRemoteRoot(
        dataSource.rootPath ?? undefined,
        library.sourcePath ?? "",
      ),
    ),
    credential: { kind: "webdav", password },
  }
}

async function resolveCoreBackend(
  dataSource: Extract<DataSource, { type: "gdrive" | "dropbox" | "s3" }>,
  library: Library,
): Promise<ResolvedRemoteBackend | null> {
  let credential
  try {
    credential = await resolveRemoteCredential(dataSource)
  } catch (error) {
    if (error instanceof CredentialError) return null
    throw error
  }
  return {
    backend: new CoreRemoteBackend(dataSource.id, dataSource, library),
    credential,
  }
}

export async function createRemoteBackend(
  dataSource: DataSource,
  library: Library,
): Promise<RemoteBackend | null> {
  return (await resolveRemoteBackend(dataSource, library))?.backend ?? null
}
