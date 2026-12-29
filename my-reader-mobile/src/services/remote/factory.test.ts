import type { DataSource } from "@my-reader/tools/types/data-source"
import { CredentialError } from "../../errors"
import { refreshAccessToken } from "../auth/onedrive"
import { resolveRemoteCredential } from "../core/remote-credentials"
import { storageScopeRemoteRoot } from "my-reader-core"
import {
  readOneDriveRefreshToken,
  readWebDavPassword,
} from "../storage/credentials"
import { CoreRemoteBackend } from "./core-backend"
import { OneDriveRemoteBackend } from "./onedrive/backend"
import { WebDavRemoteBackend } from "./webdav/backend"
import { createRemoteBackend, resolveRemoteBackend } from "./factory"

jest.mock("../auth/onedrive", () => ({ refreshAccessToken: jest.fn() }))
jest.mock("../core/remote-credentials", () => ({
  resolveRemoteCredential: jest.fn(),
}))
jest.mock("my-reader-core", () => ({ storageScopeRemoteRoot: jest.fn() }))
jest.mock("../storage/credentials", () => ({
  readOneDriveRefreshToken: jest.fn(),
  readWebDavPassword: jest.fn(),
}))
jest.mock("./core-backend")
jest.mock("./onedrive/backend")
jest.mock("./webdav/backend")

const library = {
  id: "library",
  name: "Books",
  path: "file:///library",
  bookCount: 0,
  sourcePath: "Library",
  dataSourceId: "source",
}
const base = { id: "source", name: "Source", enabled: true }
const sources: Extract<DataSource, { type: "gdrive" | "dropbox" | "s3" }>[] = [
  { ...base, type: "gdrive", clientId: "client", hasRefreshToken: true },
  { ...base, type: "dropbox", clientId: "client", hasRefreshToken: true },
  {
    ...base,
    type: "s3",
    endpoint: "https://s3.example",
    bucket: "books",
    region: "us-east-1",
    virtualHostStyle: false,
    hasCredentials: true,
  },
]
describe("remote backend resolution", () => {
  beforeEach(() => jest.resetAllMocks())

  it.each(
    sources,
  )("keeps $type credentials separate from the registered configuration", async (source) => {
    const current = { ...library, sourceType: source.type }
    const credential =
      source.type === "s3"
        ? { kind: source.type, accessKeyId: "key", secretAccessKey: "secret" }
        : { kind: source.type, accessToken: "token" }
    jest.mocked(resolveRemoteCredential).mockResolvedValue(credential)
    const result = await resolveRemoteBackend(source, current)
    expect(result?.credential).toEqual(credential)
    expect(CoreRemoteBackend).toHaveBeenCalledWith(source.id, source, current)
    await expect(createRemoteBackend(source, current)).resolves.toBeInstanceOf(
      CoreRemoteBackend,
    )
  })

  it("treats missing credentials as disconnected but preserves network failures", async () => {
    jest
      .mocked(resolveRemoteCredential)
      .mockRejectedValueOnce(new CredentialError("missing"))
    await expect(
      createRemoteBackend(sources[0]!, { ...library, sourceType: "gdrive" }),
    ).resolves.toBeNull()
    const offline = new Error("offline")
    jest.mocked(resolveRemoteCredential).mockRejectedValueOnce(offline)
    await expect(
      resolveRemoteBackend(sources[0]!, { ...library, sourceType: "gdrive" }),
    ).rejects.toBe(offline)
  })

  it("rejects stale source identity before obtaining credentials", async () => {
    for (const stale of [
      { ...library, sourceType: "dropbox" },
      { ...library, sourceType: "gdrive", dataSourceId: "another-source" },
    ]) {
      await expect(resolveRemoteBackend(sources[0]!, stale)).resolves.toBeNull()
    }
    expect(resolveRemoteCredential).not.toHaveBeenCalled()
  })

  it("retains the established OneDrive and WebDAV adapters", async () => {
    const onedrive: DataSource = {
      ...base,
      type: "onedrive",
      rootPath: "/Source",
      clientId: "client",
      hasRefreshToken: true,
    }
    const webdav: DataSource = {
      ...base,
      type: "webdav",
      endpoint: "https://dav.example",
      username: "reader",
      rootPath: "/Source",
      hasPassword: true,
    }
    await expect(
      resolveRemoteBackend(onedrive, { ...library, sourceType: "onedrive" }),
    ).resolves.toBeNull()
    await expect(
      resolveRemoteBackend(webdav, { ...library, sourceType: "webdav" }),
    ).resolves.toBeNull()
    jest.mocked(readOneDriveRefreshToken).mockResolvedValue("refresh")
    jest
      .mocked(refreshAccessToken)
      .mockResolvedValue({ accessToken: "access", expiresAt: 100 })
    jest.mocked(storageScopeRemoteRoot).mockReturnValue("/Source/Library")
    await resolveRemoteBackend(onedrive, { ...library, sourceType: "onedrive" })
    expect(storageScopeRemoteRoot).toHaveBeenCalledWith("/Source", "Library")
    expect(OneDriveRemoteBackend).toHaveBeenCalledWith(
      "source",
      "/Source/Library",
    )
    jest.mocked(readWebDavPassword).mockResolvedValue("password")
    jest.mocked(storageScopeRemoteRoot).mockReturnValue("/Source/Library")
    await resolveRemoteBackend(webdav, { ...library, sourceType: "webdav" })
    expect(WebDavRemoteBackend).toHaveBeenCalledWith(
      { ...webdav, password: "password", rootPath: null },
      "/Source/Library",
    )
  })
})
