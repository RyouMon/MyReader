jest.mock("expo-file-system", () => ({
  Directory: jest.fn(() => ({
    uri: "file:///documents/libraries",
    exists: true,
    create: jest.fn(),
  })),
  File: jest.fn(() => ({ uri: "file:///documents/config.json" })),
  Paths: { document: "file:///documents" },
}))
jest.mock("../fs/path", () => ({
  toNativeFilesystemPath: (uri: string) => uri.replace("file://", ""),
}))
jest.mock("../fs/library-paths", () => ({
  libraryContainerRootUri: (id: string) => `file:///documents/libraries/${id}`,
}))
jest.mock("../auth/onedrive", () => ({
  refreshAccessToken: jest.fn(),
}))
jest.mock("../storage/credentials", () => ({
  readOneDriveRefreshToken: jest.fn(),
  readWebDavPassword: jest.fn(),
}))
jest.mock("my-reader-core", () => ({
  dataSourceTestConnection: jest.fn(),
  libraryCreateRemoteMyreader: jest.fn(),
  libraryOpenRemoteMyreader: jest.fn(),
  libraryAddRemote: jest.fn(),
}))

import type { DataSourceOnedrive } from "@my-reader/tools/types/data-source"
import {
  dataSourceTestConnection,
  libraryAddRemote,
  libraryCreateRemoteMyreader,
  libraryOpenRemoteMyreader,
} from "my-reader-core"
import { readWebDavPassword } from "../storage/credentials"
import {
  addRemoteLibrary,
  createRemoteMyreaderLibrary,
  openRemoteMyreaderLibrary,
  testRemoteDataSource,
} from "./remote"

describe("core remote adapter", () => {
  beforeEach(() => {
    jest.clearAllMocks()
  })

  it("should pass only stable source fields and short-lived credential when OneDrive is tested", async () => {
    jest.mocked(dataSourceTestConnection).mockResolvedValue()
    const source: DataSourceOnedrive = {
      id: "source",
      type: "onedrive",
      name: "OneDrive",
      enabled: true,
      clientId: "client",
      tenantId: "consumers",
      hasRefreshToken: true,
      refreshToken: "persisted-refresh-token",
      accessTokenExpiresAt: 123,
    }

    await testRemoteDataSource(source, {
      type: "onedrive",
      accessToken: "short-lived-access-token",
    })

    expect(dataSourceTestConnection).toHaveBeenCalledWith(
      {
        kind: "onedrive",
        id: "source",
        name: "OneDrive",
        enabled: true,
        clientId: "client",
        tenantId: "consumers",
        displayName: undefined,
        email: undefined,
        rootPath: undefined,
        hasRefreshToken: true,
        readonly: undefined,
        createdAt: undefined,
      },
      {
        kind: "onedrive",
        accessToken: "short-lived-access-token",
      },
    )
  })

  it("keeps the remote path, sandbox path and one-operation credential separate for all registrations", async () => {
    const source = {
      id: "web",
      type: "webdav" as const,
      name: "WebDAV",
      enabled: true,
      endpoint: "https://example.test",
      username: "reader",
      hasPassword: true,
    }
    const library = {
      id: "registered",
      name: "Books",
      path: "books",
      libraryType: "myreader",
      bookCount: 0,
    }
    const result = {
      library,
      config: {
        schemaVersion: 1,
        preferences: { theme: "light", language: "zh" },
        libraries: [library],
        dataSources: [],
      },
    }
    for (const register of [
      libraryAddRemote,
      libraryCreateRemoteMyreader,
      libraryOpenRemoteMyreader,
    ]) {
      jest.mocked(register).mockResolvedValue(result)
    }
    jest
      .mocked(readWebDavPassword)
      .mockResolvedValueOnce("one")
      .mockResolvedValueOnce("two")
      .mockResolvedValueOnce("three")
    const created = await createRemoteMyreaderLibrary(
      source,
      "/remote",
      "Books",
    )
    await openRemoteMyreaderLibrary(source, "/remote")
    await addRemoteLibrary(source, "/remote")
    expect(created.library.id).toEqual("registered")
    const request = {
      dataSourceId: "web",
      sourcePath: "/remote",
      librariesRootUri: "file:///documents/libraries",
      librariesRootPath: "/documents/libraries",
      addedAt: expect.any(Number),
    }
    const config = "/documents/config.json"
    expect(libraryCreateRemoteMyreader).toHaveBeenCalledWith(
      config,
      { ...request, name: "Books" },
      { kind: "webdav", password: "one" },
      expect.any(Number),
    )
    expect(libraryOpenRemoteMyreader).toHaveBeenCalledWith(
      config,
      request,
      { kind: "webdav", password: "two" },
      expect.any(Number),
    )
    expect(libraryAddRemote).toHaveBeenCalledWith(config, request, {
      kind: "webdav",
      password: "three",
    })
  })
})
