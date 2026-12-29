import type { DataSource } from "@my-reader/tools/types/data-source"
import type { Library } from "@my-reader/tools/types/library"
import { Directory, Paths } from "expo-file-system"
import {
  dataSourceCreateDirectory,
  dataSourceListDirectories,
  dataSourceTestConnection,
  libraryAddRemote,
  libraryCreateRemoteMyreader,
  libraryOpenRemoteMyreader,
  libraryRefreshRemote,
  type RemoteDirectoryEntry,
  type RemoteLibraryRequest,
} from "my-reader-core"
import { libraryContainerRootUri } from "../fs/library-paths"
import { toNativeFilesystemPath } from "../fs/path"
import type { DataSourceSecrets } from "../storage/credentials"
import {
  appConfigPath,
  libraryResultFromCore,
  toCoreDataSource,
} from "./app-config"
import { resolveRemoteCredential } from "./remote-credentials"

export type { RemoteDirectoryEntry } from "my-reader-core"

type RemoteLibraryResult = ReturnType<typeof libraryResultFromCore>

export async function testRemoteDataSource(
  source: DataSource,
  secrets?: DataSourceSecrets,
): Promise<void> {
  const credential = await resolveRemoteCredential(source, secrets)
  await dataSourceTestConnection(toCoreDataSource(source), credential)
}

export async function listRemoteDirectories(
  source: DataSource,
  path: string,
): Promise<RemoteDirectoryEntry[]> {
  const credential = await resolveRemoteCredential(source)
  return dataSourceListDirectories(appConfigPath, source.id, path, credential)
}

export async function createRemoteDirectory(
  source: DataSource,
  parentPath: string,
  name: string,
): Promise<RemoteDirectoryEntry> {
  const credential = await resolveRemoteCredential(source)
  return dataSourceCreateDirectory(
    appConfigPath,
    source.id,
    parentPath,
    name,
    credential,
  )
}

async function prepareRemoteLibrary(
  source: DataSource,
  sourcePath: string,
  name?: string,
) {
  const root = new Directory(Paths.document, "libraries")
  if (!root.exists) {
    root.create({ idempotent: true, intermediates: true })
  }
  const credential = await resolveRemoteCredential(source)
  const request = {
    dataSourceId: source.id,
    sourcePath,
    librariesRootPath: toNativeFilesystemPath(root.uri),
    librariesRootUri: root.uri,
    ...(name !== undefined && { name }),
    addedAt: Date.now(),
  } satisfies RemoteLibraryRequest
  return { request, credential }
}

export async function addRemoteLibrary(
  source: DataSource,
  sourcePath: string,
): Promise<RemoteLibraryResult> {
  const { request, credential } = await prepareRemoteLibrary(source, sourcePath)
  return libraryResultFromCore(
    await libraryAddRemote(appConfigPath, request, credential),
  )
}

export async function createRemoteMyreaderLibrary(
  source: DataSource,
  sourcePath: string,
  name: string,
): Promise<RemoteLibraryResult> {
  const { request, credential } = await prepareRemoteLibrary(
    source,
    sourcePath,
    name,
  )
  return libraryResultFromCore(
    await libraryCreateRemoteMyreader(
      appConfigPath,
      request,
      credential,
      request.addedAt,
    ),
  )
}

export async function openRemoteMyreaderLibrary(
  source: DataSource,
  sourcePath: string,
): Promise<RemoteLibraryResult> {
  const { request, credential } = await prepareRemoteLibrary(source, sourcePath)
  return libraryResultFromCore(
    await libraryOpenRemoteMyreader(
      appConfigPath,
      request,
      credential,
      request.addedAt,
    ),
  )
}

export async function refreshRemoteLibrary(
  library: Library,
  source: DataSource,
): Promise<RemoteLibraryResult> {
  const credential = await resolveRemoteCredential(source)
  return libraryResultFromCore(
    await libraryRefreshRemote(
      appConfigPath,
      library.id,
      toNativeFilesystemPath(libraryContainerRootUri(library.id)),
      credential,
    ),
  )
}
