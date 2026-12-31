import { appErrorKind } from "@/src/errors/kind"
import { coreErrorKind } from "@/src/services/core/error"
import type {
  DataSource,
  DataSourceConnectionTestResult,
} from "@my-reader/tools/types/data-source"
import { DataSourceInUseError } from "@/src/errors"
import { deleteOneDriveAuthorization } from "@/src/services/auth/onedrive"
import {
  type AppConfigSnapshot,
  initializeAppConfig,
  prepareAppDataSourceForUpsert,
  removeAppDataSource,
  upsertAppDataSource,
} from "@/src/services/core/app-config"
import { testRemoteDataSource } from "@/src/services/core/remote"
import type { DataSourceSecrets } from "@/src/services/storage/credentials"
import {
  deleteSecrets,
  deriveCredentialFlags,
  hydrateDataSourcesFromSecureCredentials,
  writeSecrets,
} from "@/src/services/storage/credentials"
import { useAppStore } from "@/src/store/app-store"

function startDataSourceSecretDeletion(
  id: string,
  dataSource: DataSource | undefined,
): void {
  if (!dataSource) {
    return
  }

  const cleanup =
    dataSource.type === "onedrive"
      ? deleteOneDriveAuthorization(id)
      : deleteSecrets(id, dataSource.type)
  void cleanup.catch((error) => {
    console.warn(`[deleteDataSource] credential cleanup failed (${id}):`, error)
  })
}

export function useDataSourceActions() {
  const store = useAppStore

  async function hydrateFromBackend() {
    try {
      const config = store.getState()
      const hydrated = await hydrateDataSourcesFromSecureCredentials(
        config.dataSources,
      )
      const merged = config.dataSources.map((ds) => {
        const h = hydrated.find((d) => d.id === ds.id)
        return h ? { ...ds, ...h } : ds
      })
      store.getState().setDataSources(merged)
    } finally {
      store.getState().setStoreReady(true)
    }
  }

  async function refreshDataSources() {
    const config = store.getState()
    const appConfig = await initializeAppConfig({
      dataSources: config.dataSources,
      libraries: config.libraries,
      activeLibraryId: config.activeLibraryId,
    })
    const hydrated = await hydrateDataSourcesFromSecureCredentials(
      appConfig.dataSources,
    )
    const merged = appConfig.dataSources.map((ds) => {
      const h = hydrated.find((d) => d.id === ds.id)
      return h ? { ...ds, ...h } : ds
    })
    store.getState().setDataSources(merged)
  }

  async function createDataSource(
    ds: DataSource,
    secrets?: DataSourceSecrets,
  ): Promise<DataSource> {
    const stored = await prepareAppDataSourceForUpsert({
      ...ds,
      createdAt: ds.createdAt ?? Date.now(),
      ...deriveCredentialFlags(secrets),
    })

    if (secrets) {
      await writeSecrets(stored.id, secrets)
    }

    const appConfig = await upsertAppDataSource(stored)
    store.getState().setDataSources(appConfig.dataSources)
    return stored
  }

  async function updateDataSource(
    ds: DataSource,
    secrets?: DataSourceSecrets,
  ): Promise<void> {
    const stored = await prepareAppDataSourceForUpsert({
      ...ds,
      ...deriveCredentialFlags(secrets),
    })

    if (secrets) {
      await writeSecrets(ds.id, secrets)
    }

    const appConfig = await upsertAppDataSource(stored)
    store.getState().setDataSources(appConfig.dataSources)
  }

  async function deleteDataSource(id: string) {
    const config = store.getState()
    const ds = config.dataSources.find((d) => d.id === id)
    let appConfig: AppConfigSnapshot
    try {
      appConfig = await removeAppDataSource(id)
    } catch (error) {
      const usedByLibraries = config.libraries.filter(
        (library) => library.dataSourceId === id,
      )
      if (
        usedByLibraries.length > 0 &&
        coreErrorKind(error) === "DataSourceInUse"
      ) {
        const names = usedByLibraries.map((library) => library.name)
        throw new DataSourceInUseError(names.join("、"), names)
      }
      throw error
    }
    store.getState().setDataSources(appConfig.dataSources)
    startDataSourceSecretDeletion(id, ds)
  }

  async function testDataSourceConnection(
    source: DataSource,
    secrets?: DataSourceSecrets,
  ): Promise<DataSourceConnectionTestResult> {
    try {
      await testRemoteDataSource(source, secrets)
      return { ok: true, message: "OK" }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      return { ok: false, message: msg, errorKind: appErrorKind(err) }
    }
  }

  return {
    hydrateFromBackend,
    refreshDataSources,
    createDataSource,
    updateDataSource,
    deleteDataSource,
    testDataSourceConnection,
  }
}
