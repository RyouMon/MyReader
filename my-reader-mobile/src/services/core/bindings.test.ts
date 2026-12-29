// Exercise the real package entry point without loading a native library in Jest.
jest.unmock("my-reader-core")
jest.mock("my-reader-core/src/NativeMyReaderCore", () => ({
  installRustCrate: () => mockInitialization.push("install"),
}))
jest.mock("my-reader-core/src/generated/my_reader_core", () => ({
  __esModule: true,
  default: { initialize: () => mockInitialization.push("core") },
  catalogValidateLibrary: jest.fn(),
}))
jest.mock("my-reader-core/src/generated/my_reader_core_ffi", () => ({
  __esModule: true,
  default: { initialize: () => mockInitialization.push("ffi") },
  catalogQueryBooks: jest.fn(),
  ttsChangeUsage: jest.fn(),
}))

const mockInitialization: string[] = []

it("installs JSI before initializing both namespaces and exposes both through one entry point", async () => {
  const api =
    jest.requireActual<typeof import("my-reader-core")>("my-reader-core")
  await api.uniffiInitAsync()
  expect(mockInitialization).toEqual(["install", "core", "ffi"])
  expect(api.catalogValidateLibrary).toBe(
    api.default.my_reader_core.catalogValidateLibrary,
  )
  expect(api.catalogQueryBooks).toBe(
    api.default.my_reader_core_ffi.catalogQueryBooks,
  )
  expect(jest.requireActual("my-reader-core")).toBe(api)
  expect(mockInitialization).toHaveLength(3)
})

it("forwards a named Core request in native argument order without a service import", async () => {
  const named = jest.requireActual<
    typeof import("my-reader-core/src/generated/named")
  >("my-reader-core/src/generated/named")
  const api =
    jest.requireActual<typeof import("my-reader-core")>("my-reader-core")
  const usage = jest.mocked(api.ttsChangeUsage)
  usage.mockResolvedValue([])
  await expect(
    named.ttsChangeUsage({
      models: [],
      providerId: "provider",
      configPath: "/app/config.json",
    }),
  ).resolves.toEqual([])
  expect(usage).toHaveBeenCalledWith("/app/config.json", "provider", [])
})
