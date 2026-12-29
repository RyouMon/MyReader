// Exercise the real package entry point without loading a native library in Jest.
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
