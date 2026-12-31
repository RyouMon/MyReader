const mockRefresh = jest.fn()
const mockRevoke = jest.fn()
const mockReadAccessToken = jest.fn()
const mockReadRefreshToken = jest.fn()
const mockWriteAccessToken = jest.fn()
const mockWriteRefreshToken = jest.fn()

jest.mock("react-native-app-auth", () => ({
  authorize: jest.fn(),
  refresh: (...args: unknown[]) => mockRefresh(...args),
  revoke: (...args: unknown[]) => mockRevoke(...args),
}))

jest.mock("../storage/credentials", () => ({
  deleteSecrets: jest.fn(),
  readOneDriveAccessToken: (...args: unknown[]) => mockReadAccessToken(...args),
  readOneDriveRefreshToken: (...args: unknown[]) =>
    mockReadRefreshToken(...args),
  writeOneDriveAccessToken: (...args: unknown[]) =>
    mockWriteAccessToken(...args),
  writeOneDriveRefreshToken: (...args: unknown[]) =>
    mockWriteRefreshToken(...args),
}))

import { getCachedAuth, setCachedAuth } from "../remote/auth-cache"
import { deleteSecrets } from "../storage/credentials"
import {
  deleteOneDriveAuthorization,
  invalidateOneDriveAccessToken,
  refreshAccessToken,
  isUserCancelled,
} from "./onedrive"

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((finish) => {
    resolve = finish
  })
  return { promise, resolve }
}

function accessToken(expirationMs: number): string {
  const payload = btoa(JSON.stringify({ exp: Math.floor(expirationMs / 1000) }))
    .replace(/=/g, "")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
  return `header.${payload}.signature`
}

describe("OneDrive access token refresh", () => {
  beforeEach(() => {
    jest.resetAllMocks()
  })

  it("should reuse a stored access token when it is still valid", async () => {
    const token = accessToken(Date.now() + 60 * 60 * 1000)
    mockReadAccessToken.mockResolvedValue(token)

    const result = await refreshAccessToken("stored-token-source")

    expect(result.accessToken).toBe(token)
    expect(result.expiresAt).toBeGreaterThan(Date.now())
    expect(mockReadRefreshToken).not.toHaveBeenCalled()
    expect(mockRefresh).not.toHaveBeenCalled()
  })

  it("should share one refresh when concurrent requests need a token", async () => {
    let resolveRefresh!: (value: {
      accessToken: string
      accessTokenExpirationDate: string
      refreshToken: string
    }) => void
    mockReadAccessToken.mockResolvedValue(null)
    mockReadRefreshToken.mockResolvedValue("refresh-token")
    mockRefresh.mockReturnValue(
      new Promise((resolve) => {
        resolveRefresh = resolve
      }),
    )

    const first = refreshAccessToken("concurrent-source")
    const second = refreshAccessToken("concurrent-source")
    await Promise.resolve()
    await Promise.resolve()
    await Promise.resolve()

    expect(mockRefresh).toHaveBeenCalledTimes(1)
    resolveRefresh({
      accessToken: "new-access-token",
      accessTokenExpirationDate: new Date(
        Date.now() + 60 * 60 * 1000,
      ).toISOString(),
      refreshToken: "rotated-refresh-token",
    })

    await expect(Promise.all([first, second])).resolves.toEqual([
      expect.objectContaining({ accessToken: "new-access-token" }),
      expect.objectContaining({ accessToken: "new-access-token" }),
    ])
    expect(mockWriteAccessToken).toHaveBeenCalledTimes(1)
    expect(mockWriteRefreshToken).toHaveBeenCalledTimes(1)
  })

  it("should refresh instead of reusing a rejected access token", async () => {
    const dataSourceId = "rejected-token-source"
    const token = accessToken(Date.now() + 60 * 60 * 1000)
    mockReadAccessToken.mockResolvedValue(token)
    await refreshAccessToken(dataSourceId)

    invalidateOneDriveAccessToken(dataSourceId)
    mockReadRefreshToken.mockResolvedValue("refresh-token")
    mockRefresh.mockResolvedValue({
      accessToken: "replacement-token",
      accessTokenExpirationDate: new Date(
        Date.now() + 60 * 60 * 1000,
      ).toISOString(),
    })

    await expect(refreshAccessToken(dataSourceId)).resolves.toEqual(
      expect.objectContaining({ accessToken: "replacement-token" }),
    )
    expect(mockRefresh).toHaveBeenCalledTimes(1)
  })

  it("rejects a late SecureStore read after a source is deleted", async () => {
    const id = "deleted-during-read"
    const read = deferred<string>()
    mockReadAccessToken.mockReturnValueOnce(read.promise)
    const pending = refreshAccessToken(id)
    await deleteOneDriveAuthorization(id)
    read.resolve(accessToken(Date.now() + 60 * 60 * 1000))
    await expect(pending).rejects.toMatchObject({ name: "CredentialError" })
    expect(getCachedAuth(id)).toBeNull()
    expect(mockRefresh).not.toHaveBeenCalled()
  })

  it("forgets both a fresh access token and its cached HTTP header on deletion", async () => {
    const id = "deleted-after-refresh"
    const token = accessToken(Date.now() + 60 * 60 * 1000)
    mockReadAccessToken.mockResolvedValueOnce(token)
    await refreshAccessToken(id)
    expect(getCachedAuth(id)).toEqual({ Authorization: `Bearer ${token}` })
    await deleteOneDriveAuthorization(id)
    expect(getCachedAuth(id)).toBeNull()
    await expect(refreshAccessToken(id)).rejects.toMatchObject({
      name: "CredentialError",
    })
  })

  it("clears a source without waiting for OAuth and never persists the late rotation", async () => {
    const id = "deleted-during-refresh"
    setCachedAuth(id, { Authorization: "Bearer previous" }, null)
    const started = deferred<void>()
    const oauth = deferred<{ accessToken: string; refreshToken: string }>()
    mockReadRefreshToken.mockResolvedValueOnce("old")
    mockRefresh.mockImplementationOnce(() => {
      started.resolve()
      return oauth.promise
    })
    const pending = refreshAccessToken(id)
    await started.promise
    await deleteOneDriveAuthorization(id)
    expect(deleteSecrets).toHaveBeenCalledWith(id, "onedrive")
    expect(getCachedAuth(id)).toBeNull()

    oauth.resolve({ accessToken: "late", refreshToken: "rotated" })
    await expect(pending).rejects.toMatchObject({ name: "CredentialError" })
    expect(mockWriteAccessToken).not.toHaveBeenCalled()
    expect(mockWriteRefreshToken).not.toHaveBeenCalled()
    expect(getCachedAuth(id)).toBeNull()
    await expect(refreshAccessToken(id)).rejects.toMatchObject({
      name: "CredentialError",
    })
  })

  it.each([
    "access",
    "refresh",
  ])("deletes after the in-flight %s token write finishes", async (stage) => {
    const id = `deleted-during-${stage}-write`
    const writing = deferred<void>()
    const stored = deferred<void>()
    mockReadRefreshToken.mockResolvedValueOnce("old")
    mockRefresh.mockResolvedValueOnce({
      accessToken: "late",
      refreshToken: "rotated",
    })
    const write =
      stage === "access" ? mockWriteAccessToken : mockWriteRefreshToken
    write.mockImplementationOnce(() => {
      writing.resolve()
      return stored.promise
    })
    const pending = refreshAccessToken(id)
    await writing.promise
    const removal = deleteOneDriveAuthorization(id)
    await expect(refreshAccessToken(id)).rejects.toMatchObject({
      name: "CredentialError",
    })
    expect(deleteSecrets).not.toHaveBeenCalled()
    stored.resolve()
    await expect(pending).rejects.toMatchObject({ name: "CredentialError" })
    await removal
    expect(deleteSecrets).toHaveBeenCalledWith(id, "onedrive")
    if (stage === "access") expect(mockWriteRefreshToken).not.toHaveBeenCalled()
    expect(getCachedAuth(id)).toBeNull()
  })
})

it("recognizes only structured login cancellation", () => {
  expect(
    isUserCancelled({ code: "user_cancelled", message: "changed text" }),
  ).toBe(true)
  expect(isUserCancelled(new Error("error -3 user cancelled"))).toBe(false)
})

it.each([
  ["invalid_grant", "CredentialError"],
  ["network_error", "NetworkError"],
  ["configuration_error", "SyncConfigError"],
])("preserves the cause and category of %s", async (code, name) => {
  const original = Object.assign(new Error("401 network diagnostic"), { code })
  mockReadAccessToken.mockResolvedValue(null)
  mockReadRefreshToken.mockResolvedValue("refresh-token")
  mockRefresh.mockRejectedValue(original)
  await expect(refreshAccessToken(`failure-${code}`)).rejects.toMatchObject({
    name,
    cause: original,
  })
})
