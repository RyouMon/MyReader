import type { Library } from "@my-reader/tools/types/library"
import type { LibraryAccess, RemoteCredential } from "my-reader-core"
import { toNativeFilesystemPath } from "../fs/path"
import { appConfigPath } from "./app-config"

export function libraryAccess(
  library: Library,
  libraryRootUri: string,
  credential?: RemoteCredential,
): LibraryAccess {
  return {
    configPath: appConfigPath,
    libraryId: library.id,
    libraryRootPath: toNativeFilesystemPath(libraryRootUri),
    dataSourceId: credential ? (library.dataSourceId ?? undefined) : undefined,
    credential,
  }
}
