import {
  appConfigInitialize,
  appConfigWriteMobile,
  dataSourcePrepareForUpsert,
  libraryCreateLocalMyreader,
  libraryCreateManagedLocalMyreader,
} from "my-reader-core"
import {
  createLocalMyReaderLibrary,
  createManagedLocalMyReaderLibrary,
  initializeAppConfig,
  prepareAppDataSourceForUpsert,
  writeMobileAppConfig,
  toCoreDataSource,
} from "./app-config"

jest.mock("expo-file-system", () => ({
  File: jest.fn(() => ({ uri: "file:///documents/config.json" })),
  Paths: { document: "file:///documents" },
}))
jest.mock("../fs/path", () => ({
  toNativeFilesystemPath: (uri: string) => uri.replace("file://", ""),
}))
jest.mock("my-reader-core", () => ({
  dataSourcePrepareForUpsert: jest.fn(),
  appConfigInitialize: jest.fn(),
  appConfigWriteMobile: jest.fn(),
  libraryCreateLocalMyreader: jest.fn(),
  libraryCreateManagedLocalMyreader: jest.fn(),
  libraryAddLocal: jest.fn(),
  libraryOpenLocalMyreader: jest.fn(),
  libraryRemove: jest.fn(),
  librarySwitch: jest.fn(),
  dataSourceRemove: jest.fn(),
  dataSourceUpsert: jest.fn(),
}))

describe("app config", () => {
  it.each([
    "gdrive",
    "dropbox",
    "s3",
  ] as const)("preserves %s identity, scope and credential flags across config writes", async (type) => {
    const base = {
      id: "source",
      name: "Reader",
      enabled: true,
      rootPath: "/Books",
      readonly: false,
      createdAt: 123,
    }
    const source =
      type === "s3"
        ? {
            ...base,
            type,
            endpoint: "https://storage.example",
            bucket: "books",
            region: "us-east-1",
            virtualHostStyle: true,
            hasCredentials: true,
          }
        : {
            ...base,
            type,
            clientId: "client",
            accountId: "account",
            displayName: "Reader",
            email: "reader@example.com",
            hasRefreshToken: true,
            ...(type === "gdrive" ? { rootFolderId: "folder" } : {}),
          }
    const wire = toCoreDataSource(source)
    jest.mocked(dataSourcePrepareForUpsert).mockResolvedValue(wire)
    await expect(prepareAppDataSourceForUpsert(source)).resolves.toEqual(source)
    expect(wire).not.toHaveProperty("accessToken")
    expect(wire).not.toHaveProperty("secretAccessKey")
    expect(dataSourcePrepareForUpsert).toHaveBeenLastCalledWith(
      "/documents/config.json",
      expect.objectContaining({ kind: type, rootPath: "/Books" }),
    )
  })

  it("keeps OneDrive secrets and private credential references out of mobile config", async () => {
    const source = {
      type: "onedrive" as const,
      id: "drive",
      name: "Books",
      enabled: true,
      clientId: "client",
      tenantId: "consumers",
      hasRefreshToken: true,
      refreshToken: "private",
    }
    const wire = toCoreDataSource(source)
    expect(wire).not.toHaveProperty("refreshToken")
    jest.mocked(dataSourcePrepareForUpsert).mockResolvedValue({
      ...wire,
      credentialReference: "private-account",
    })
    const prepared = await prepareAppDataSourceForUpsert(source)
    expect(prepared).toMatchObject({
      type: "onedrive",
      tenantId: "consumers",
      hasRefreshToken: true,
    })
    expect(prepared).not.toHaveProperty("credentialReference")
  })

  const coreLibrary = {
    id: "library",
    name: "Library",
    path: "file:///library",
    libraryType: "calibre",
    bookCount: 1,
    sourceType: "local",
  }

  beforeEach(() => {
    jest.clearAllMocks()
  })

  it("should pass initial config to core when device config is initialized", async () => {
    jest.mocked(appConfigInitialize).mockResolvedValue({
      schemaVersion: 1,
      preferences: {
        theme: "system",
        language: "system",
      },
      dataSources: [],
      libraries: [],
    })

    await initializeAppConfig({
      dataSources: [],
      libraries: [],
      activeLibraryId: null,
    })

    expect(appConfigInitialize).toHaveBeenCalledWith("/documents/config.json", {
      schemaVersion: 1,
      deviceId: undefined,
      preferences: {
        theme: "system",
        language: "system",
      },
      dataSources: [],
      libraries: [],
      activeLibraryId: undefined,
      mobileJson: undefined,
    })
  })

  it("should write mobile state through core when preferences change", async () => {
    jest.mocked(appConfigWriteMobile).mockResolvedValue({
      schemaVersion: 1,
      preferences: {
        theme: "dark",
        language: "zh-CN",
      },
      dataSources: [],
      libraries: [],
      mobileJson: '{"state":{},"version":0}',
    })

    await writeMobileAppConfig(
      {
        theme: "dark",
        language: "zh-CN",
      },
      '{"state":{},"version":0}',
    )

    expect(appConfigWriteMobile).toHaveBeenCalledWith(
      "/documents/config.json",
      {
        theme: "dark",
        language: "zh-CN",
      },
      '{"state":{},"version":0}',
    )
  })

  it("should use normalized source returned by core when source is prepared for upsert", async () => {
    const source = {
      id: "",
      type: "webdav" as const,
      name: "WebDAV",
      enabled: true,
      endpoint: "https://example.com/",
      username: "reader",
      hasPassword: true,
    }
    jest.mocked(dataSourcePrepareForUpsert).mockResolvedValue({
      kind: "webdav",
      id: "source",
      name: "WebDAV",
      enabled: true,
      endpoint: "https://example.com",
      username: "reader",
      hasPassword: true,
    })

    await expect(prepareAppDataSourceForUpsert(source)).resolves.toEqual({
      ...source,
      id: "source",
      endpoint: "https://example.com",
      rootPath: undefined,
      readonly: undefined,
      createdAt: undefined,
    })
    expect(dataSourcePrepareForUpsert).toHaveBeenCalledWith(
      "/documents/config.json",
      {
        kind: "webdav",
        id: "",
        name: "WebDAV",
        enabled: true,
        endpoint: "https://example.com/",
        username: "reader",
        rootPath: undefined,
        hasPassword: true,
        readonly: undefined,
        createdAt: undefined,
      },
    )
  })

  it("should create a managed local MyReader library under the app container", async () => {
    const myreaderLibrary = {
      ...coreLibrary,
      libraryType: "myreader",
      bookCount: 0,
    }
    jest.mocked(libraryCreateManagedLocalMyreader).mockResolvedValue({
      config: {
        schemaVersion: 1,
        preferences: { theme: "system", language: "system" },
        dataSources: [],
        libraries: [myreaderLibrary],
        activeLibraryId: "library",
      },
      library: myreaderLibrary,
    })
    jest.spyOn(Date, "now").mockReturnValueOnce(123)

    const result = await createManagedLocalMyReaderLibrary({
      librariesRootUri: "file:///documents/libraries",
      name: "Library",
      addedAt: 1,
    })

    expect(libraryCreateManagedLocalMyreader).toHaveBeenCalledWith(
      "/documents/config.json",
      {
        librariesRootPath: "/documents/libraries",
        librariesRootUri: "file:///documents/libraries",
        name: "Library",
        addedAt: 1,
      },
      123,
    )
    expect(result.library.libraryType).toBe("myreader")
  })

  it("should pass an iOS external bookmark through the core boundary", async () => {
    const securityScopedBookmark = {
      bookmarkBase64: "bookmark",
      resolvedUri: "file:///external/Library",
      stale: false,
    }
    const myreaderLibrary = {
      ...coreLibrary,
      path: securityScopedBookmark.resolvedUri,
      libraryType: "myreader",
      bookCount: 0,
      securityScopedBookmark,
    }
    jest.mocked(libraryCreateLocalMyreader).mockResolvedValue({
      config: {
        schemaVersion: 1,
        preferences: { theme: "system", language: "system" },
        dataSources: [],
        libraries: [myreaderLibrary],
        activeLibraryId: "library",
      },
      library: myreaderLibrary,
    })
    jest.spyOn(Date, "now").mockReturnValueOnce(456)

    const result = await createLocalMyReaderLibrary({
      libraryRootUri: securityScopedBookmark.resolvedUri,
      path: securityScopedBookmark.resolvedUri,
      sidecarContainerParentUri: "file:///documents/libraries",
      name: "Library",
      addedAt: 1,
      securityScopedBookmark,
    })

    expect(libraryCreateLocalMyreader).toHaveBeenCalledWith(
      "/documents/config.json",
      {
        libraryRootPath: "/external/Library",
        path: "file:///external/Library",
        sourcePath: undefined,
        sidecarContainerParentPath: "/documents/libraries",
        name: "Library",
        metadataUri: undefined,
        addedAt: 1,
        securityScopedBookmark,
      },
      456,
    )
    expect(result.library.securityScopedBookmark).toEqual(
      securityScopedBookmark,
    )
  })
})
