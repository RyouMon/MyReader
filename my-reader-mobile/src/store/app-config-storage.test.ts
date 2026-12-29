import {
  initializeAppConfig,
  writeMobileAppConfig,
} from "@/src/services/core/app-config"

import { createAppConfigStorage } from "./app-config-storage"

jest.mock("@/src/services/core/app-config", () => ({
  initializeAppConfig: jest.fn(),
  writeMobileAppConfig: jest.fn(),
}))

const config = {
  schemaVersion: 1,
  deviceId: null,
  preferences: {
    theme: "dark",
    language: "zh-CN",
  },
  dataSources: [],
  libraries: [],
  activeLibraryId: null,
  mobileJson: JSON.stringify({
    state: {
      settings: {
        syncOnStartup: false,
      },
      libraryViewMode: "list",
    },
    version: 0,
  }),
}

describe("app config storage", () => {
  beforeEach(() => {
    jest.clearAllMocks()
  })

  it("should inject common fields when mobile state is read", async () => {
    jest.mocked(initializeAppConfig).mockResolvedValue(config)

    const value = await createAppConfigStorage().getItem("mobile")

    expect(JSON.parse(value ?? "")).toEqual({
      state: {
        settings: {
          syncOnStartup: false,
          themeMode: "dark",
          language: "zh-CN",
        },
        libraryViewMode: "list",
        dataSources: [],
        libraries: [],
        activeLibraryId: null,
      },
      version: 0,
    })
  })

  it("should store common preferences once when mobile state is written", async () => {
    jest.mocked(writeMobileAppConfig).mockResolvedValue(config)

    await createAppConfigStorage().setItem(
      "mobile",
      JSON.stringify({
        state: {
          settings: {
            themeMode: "light",
            language: "",
            syncOnStartup: true,
          },
          libraryViewMode: "grid",
          dataSources: [{ id: "source" }],
          libraries: [{ id: "library" }],
          activeLibraryId: "library",
        },
        version: 0,
      }),
    )

    expect(writeMobileAppConfig).toHaveBeenCalledWith(
      {
        theme: "light",
        language: "system",
      },
      JSON.stringify({
        state: {
          settings: {
            syncOnStartup: true,
          },
          libraryViewMode: "grid",
        },
        version: 0,
      }),
    )
  })

  it("serializes writes and allows a queued reset after a failed save", async () => {
    const storage = createAppConfigStorage()
    const write = jest.mocked(writeMobileAppConfig)
    let fail!: (error: Error) => void
    write.mockImplementationOnce(
      () =>
        new Promise((_, reject) => {
          fail = reject
        }),
    )
    write.mockResolvedValueOnce(config)

    const save = storage.setItem("mobile", JSON.stringify({ state: {} }))
    const reset = storage.removeItem("mobile")
    await Promise.resolve()
    expect(write).toHaveBeenCalledTimes(1)
    fail(new Error("disk full"))
    await expect(save).rejects.toThrow("disk full")
    await reset
    expect(write).toHaveBeenCalledTimes(2)
    expect(write).toHaveBeenLastCalledWith(
      { theme: "system", language: "system" },
      null,
    )
  })

  it("should reset persisted fields when mobile storage is removed", async () => {
    jest.mocked(writeMobileAppConfig).mockResolvedValue({
      ...config,
      mobileJson: null,
    })

    await createAppConfigStorage().removeItem("mobile")

    expect(writeMobileAppConfig).toHaveBeenCalledWith(
      {
        theme: "system",
        language: "system",
      },
      null,
    )
  })
})
