import type { DataSource } from "@my-reader/tools/types/data-source"
import { libraryTypeOf, type Library } from "@my-reader/tools/types/library"
import { File, Paths } from "expo-file-system"
import {
  appConfigInitialize,
  appConfigWriteMobile,
  dataSourcePrepareForUpsert,
  dataSourceRemove,
  dataSourceUpsert,
  libraryAddLocal,
  libraryCreateLocalMyreader,
  libraryCreateManagedLocalMyreader,
  libraryOpenLocalMyreader,
  libraryRemove,
  librarySwitch,
  type AppConfig as CoreAppConfig,
  type DataSource as CoreDataSource,
  type Library as CoreLibrary,
  type LibraryResult as CoreLibraryResult,
  type LocalLibraryRequest,
  type ManagedLocalLibraryRequest,
} from "my-reader-core"
import { toNativeFilesystemPath } from "../fs/path"

export type { LibraryResult as CoreLibraryResult } from "my-reader-core"

export type AppConfigSnapshot = Pick<
  CoreAppConfig,
  "schemaVersion" | "preferences"
> & {
  deviceId: string | null
  dataSources: DataSource[]
  libraries: Library[]
  activeLibraryId: string | null
  mobileJson: string | null
}

export type LocalLibraryResult = {
  config: AppConfigSnapshot
  library: Library
}

export const appConfigPath = toNativeFilesystemPath(
  new File(Paths.document, "config.json").uri,
)

// Whitelist common fields in both directions. OneDrive may carry a refresh
// token in memory, while Core sources may have a private credential reference.
function sourceFields(source: DataSource | CoreDataSource) {
  return {
    id: source.id,
    name: source.name,
    enabled: source.enabled,
    rootPath: source.rootPath ?? undefined,
    readonly: source.readonly,
    createdAt: source.createdAt,
  }
}

export function toCoreDataSource(source: DataSource): CoreDataSource {
  const base = { ...sourceFields(source), kind: source.type }
  if (source.type === "webdav")
    return {
      ...base,
      endpoint: source.endpoint,
      username: source.username,
      hasPassword: source.hasPassword,
    }
  if (source.type === "s3")
    return {
      ...base,
      endpoint: source.endpoint,
      bucket: source.bucket,
      region: source.region,
      virtualHostStyle: source.virtualHostStyle,
      hasCredentials: source.hasCredentials,
    }
  return {
    ...base,
    clientId: source.clientId,
    displayName: source.displayName ?? undefined,
    email: source.email ?? undefined,
    hasRefreshToken: source.hasRefreshToken,
    ...(source.type === "onedrive"
      ? { tenantId: source.tenantId ?? undefined }
      : { accountId: source.accountId ?? undefined }),
    ...(source.type === "gdrive"
      ? { rootFolderId: source.rootFolderId ?? undefined }
      : {}),
  }
}

function dataSourceFromCore(source: CoreDataSource): DataSource | null {
  const base = sourceFields(source)
  if (source.kind === "webdav")
    return {
      ...base,
      type: "webdav",
      endpoint: source.endpoint ?? "",
      username: source.username ?? "",
      hasPassword: source.hasPassword ?? false,
    }
  if (source.kind === "s3")
    return {
      ...base,
      type: "s3",
      endpoint: source.endpoint ?? "",
      bucket: source.bucket ?? "",
      region: source.region ?? "",
      virtualHostStyle: source.virtualHostStyle ?? false,
      hasCredentials: source.hasCredentials ?? false,
    }
  const cloud = {
    ...base,
    clientId: source.clientId ?? "",
    displayName: source.displayName,
    email: source.email,
    hasRefreshToken: source.hasRefreshToken ?? false,
  }
  switch (source.kind) {
    case "onedrive":
      return { ...cloud, type: source.kind, tenantId: source.tenantId }
    case "gdrive":
      return {
        ...cloud,
        type: source.kind,
        accountId: source.accountId,
        rootFolderId: source.rootFolderId,
      }
    case "dropbox":
      return { ...cloud, type: source.kind, accountId: source.accountId }
    default:
      return null
  }
}

export function toCoreLibrary(library: Library): CoreLibrary {
  return {
    id: library.id,
    name: library.name,
    path: library.path,
    libraryType: libraryTypeOf(library),
    bookCount: library.bookCount,
    metadataUri: library.metadataUri,
    addedAt: library.addedAt,
    dataSourceId: library.dataSourceId ?? undefined,
    sourceType: library.sourceType ?? undefined,
    sourcePath: library.sourcePath ?? undefined,
    metadataEtag: library.metadataEtag ?? undefined,
    securityScopedBookmark: library.securityScopedBookmark,
  }
}

function libraryFromCore(library: CoreLibrary): Library {
  return {
    id: library.id,
    name: library.name,
    path: library.path,
    libraryType: library.libraryType === "myreader" ? "myreader" : "calibre",
    bookCount: library.bookCount,
    metadataUri: library.metadataUri,
    addedAt: library.addedAt,
    dataSourceId: library.dataSourceId,
    sourceType: library.sourceType,
    sourcePath: library.sourcePath,
    metadataEtag: library.metadataEtag,
    securityScopedBookmark: library.securityScopedBookmark,
  }
}

export function appConfigFromCore(config: CoreAppConfig): AppConfigSnapshot {
  return {
    schemaVersion: config.schemaVersion,
    deviceId: config.deviceId ?? null,
    preferences: config.preferences,
    dataSources: config.dataSources
      .map(dataSourceFromCore)
      .filter((source): source is DataSource => source !== null),
    libraries: config.libraries.map(libraryFromCore),
    activeLibraryId: config.activeLibraryId ?? null,
    mobileJson: config.mobileJson ?? null,
  }
}

export function libraryResultFromCore(
  result: CoreLibraryResult,
): LocalLibraryResult {
  return {
    config: appConfigFromCore(result.config),
    library: libraryFromCore(result.library),
  }
}

export async function initializeAppConfig(
  initial: Pick<
    AppConfigSnapshot,
    "dataSources" | "libraries" | "activeLibraryId"
  > &
    Partial<Pick<AppConfigSnapshot, "preferences" | "mobileJson">>,
): Promise<AppConfigSnapshot> {
  const config = await appConfigInitialize(appConfigPath, {
    schemaVersion: 1,
    deviceId: undefined,
    preferences: initial.preferences ?? {
      theme: "system",
      language: "system",
    },
    dataSources: initial.dataSources.map(toCoreDataSource),
    libraries: initial.libraries.map(toCoreLibrary),
    activeLibraryId: initial.activeLibraryId ?? undefined,
    mobileJson: initial.mobileJson ?? undefined,
  })
  return appConfigFromCore(config)
}

export async function writeMobileAppConfig(
  preferences: AppConfigSnapshot["preferences"],
  mobileJson: string | null,
): Promise<AppConfigSnapshot> {
  return appConfigFromCore(
    await appConfigWriteMobile(
      appConfigPath,
      preferences,
      mobileJson ?? undefined,
    ),
  )
}

export async function upsertAppDataSource(
  source: DataSource,
): Promise<AppConfigSnapshot> {
  return appConfigFromCore(
    await dataSourceUpsert(appConfigPath, toCoreDataSource(source)),
  )
}

export async function prepareAppDataSourceForUpsert(
  source: DataSource,
): Promise<DataSource> {
  const prepared = dataSourceFromCore(
    await dataSourcePrepareForUpsert(appConfigPath, toCoreDataSource(source)),
  )
  if (!prepared) {
    throw new Error("UNSUPPORTED_DATA_SOURCE_TYPE")
  }
  return prepared
}

export async function removeAppDataSource(
  dataSourceId: string,
): Promise<AppConfigSnapshot> {
  return appConfigFromCore(await dataSourceRemove(appConfigPath, dataSourceId))
}

export async function removeAppLibrary(
  libraryId: string,
): Promise<AppConfigSnapshot> {
  return appConfigFromCore(await libraryRemove(appConfigPath, libraryId))
}

export async function switchAppLibrary(
  libraryId: string,
): Promise<AppConfigSnapshot> {
  return appConfigFromCore(await librarySwitch(appConfigPath, libraryId))
}

export async function createManagedLocalMyReaderLibrary(
  request: Pick<ManagedLocalLibraryRequest, "name" | "addedAt"> & {
    librariesRootUri: string
  },
): Promise<LocalLibraryResult> {
  return libraryResultFromCore(
    await libraryCreateManagedLocalMyreader(
      appConfigPath,
      {
        librariesRootPath: toNativeFilesystemPath(request.librariesRootUri),
        librariesRootUri: request.librariesRootUri,
        name: request.name,
        addedAt: request.addedAt,
      },
      Date.now(),
    ),
  )
}

type LocalLibraryInput = Pick<
  LocalLibraryRequest,
  "path" | "name" | "metadataUri" | "addedAt" | "securityScopedBookmark"
> & {
  libraryRootUri: string
  sidecarContainerParentUri?: string
}

function localLibraryRequest(request: LocalLibraryInput): LocalLibraryRequest {
  return {
    libraryRootPath: toNativeFilesystemPath(request.libraryRootUri),
    path: request.path,
    sidecarContainerParentPath:
      request.sidecarContainerParentUri !== undefined
        ? toNativeFilesystemPath(request.sidecarContainerParentUri)
        : undefined,
    name: request.name,
    metadataUri: request.metadataUri,
    addedAt: request.addedAt,
    securityScopedBookmark: request.securityScopedBookmark,
  }
}

export async function addLocalAppLibrary(request: LocalLibraryInput) {
  return libraryResultFromCore(
    await libraryAddLocal(appConfigPath, localLibraryRequest(request)),
  )
}

function localMyReaderLibrary(operation: typeof libraryCreateLocalMyreader) {
  return async (
    request: Omit<LocalLibraryInput, "metadataUri"> & {
      sidecarContainerParentUri: string
    },
  ) =>
    libraryResultFromCore(
      await operation(appConfigPath, localLibraryRequest(request), Date.now()),
    )
}

export const createLocalMyReaderLibrary = localMyReaderLibrary(
  libraryCreateLocalMyreader,
)
export const openLocalMyReaderLibrary = localMyReaderLibrary(
  libraryOpenLocalMyreader,
)
