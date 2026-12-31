import { CredentialError, NetworkError, SyncConfigError } from "@/src/errors"
import { authorize, refresh } from "react-native-app-auth"

import {
  ONEDRIVE_CLIENT_ID,
  ONEDRIVE_ISSUER,
  ONEDRIVE_REDIRECT_URL,
  ONEDRIVE_SCOPES,
} from "../../constants/onedrive"
import { invalidateCachedAuth, setCachedAuth } from "../remote/auth-cache"
import {
  deleteSecrets,
  readOneDriveAccessToken,
  readOneDriveRefreshToken,
  writeOneDriveAccessToken,
  writeOneDriveRefreshToken,
} from "../storage/credentials"

const authConfig = {
  issuer: ONEDRIVE_ISSUER,
  clientId: ONEDRIVE_CLIENT_ID,
  redirectUrl: ONEDRIVE_REDIRECT_URL,
  scopes: ONEDRIVE_SCOPES,
  serviceConfiguration: {
    authorizationEndpoint:
      "https://login.microsoftonline.com/common/oauth2/v2.0/authorize",
    tokenEndpoint: "https://login.microsoftonline.com/common/oauth2/v2.0/token",
    revocationEndpoint:
      "https://login.microsoftonline.com/common/oauth2/v2.0/logout",
  },
  useNonce: true,
  usePKCE: true,
  additionalParameters: {
    prompt: "login" as const,
  },
}

type AccessTokenState = {
  accessToken: string
  expiresAt: number
}

const EXPIRY_SKEW_MS = 5 * 60 * 1000
type OneDriveSession = {
  token?: AccessTokenState
  rejected?: boolean
  removed?: boolean
  refresh?: Promise<AccessTokenState>
  writing?: Promise<void>
}

const sessions = new Map<string, OneDriveSession>()

function sessionFor(id: string): OneDriveSession {
  const session = sessions.get(id) ?? {}
  sessions.set(id, session)
  return session
}

function requireActive(session: OneDriveSession) {
  if (session.removed) throw new CredentialError("OneDrive source removed")
}

function accessTokenExpiresAt(accessToken: string): number | null {
  try {
    const encoded = accessToken.split(".")[1]
    if (!encoded) return null
    const normalized = encoded.replace(/-/g, "+").replace(/_/g, "/")
    const padded = normalized.padEnd(
      normalized.length + ((4 - (normalized.length % 4)) % 4),
      "=",
    )
    const payload = JSON.parse(atob(padded)) as { exp?: number }
    return typeof payload.exp === "number"
      ? payload.exp * 1000 - EXPIRY_SKEW_MS
      : null
  } catch {
    return null
  }
}

function resultExpiresAt(
  accessToken: string,
  expirationDate: string | undefined,
): number {
  const responseExpiry = expirationDate
    ? new Date(expirationDate).getTime() - EXPIRY_SKEW_MS
    : Number.NaN
  if (Number.isFinite(responseExpiry)) return responseExpiry
  return accessTokenExpiresAt(accessToken) ?? Date.now() + EXPIRY_SKEW_MS
}

function isFresh(
  state: AccessTokenState | undefined,
): state is AccessTokenState {
  return Boolean(state && Date.now() < state.expiresAt)
}

export function invalidateOneDriveAccessToken(dataSourceId: string): void {
  const session = sessionFor(dataSourceId)
  session.token = undefined
  session.rejected = true
  invalidateCachedAuth(dataSourceId)
}

export async function deleteOneDriveAuthorization(id: string): Promise<void> {
  const session = sessionFor(id)
  if (session.removed) return
  session.removed = true
  session.token = undefined
  invalidateCachedAuth(id)
  // A native write already in progress must settle before deletion. Slow
  // reads and OAuth requests will see the retired session when they resume.
  await session.writing?.catch(() => undefined)
  await deleteSecrets(id, "onedrive")
  sessions.delete(id)
}

export function isUserCancelled(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === "user_cancelled"
  )
}

export async function signIn(): Promise<{
  accessToken: string
  refreshToken: string
  displayName: string
  email: string
}> {
  const result = await authorize(authConfig).catch((error: unknown) => {
    throw normalizeAuthError(error)
  })

  let displayName = ""
  let email = ""

  try {
    const meRes = await fetch("https://graph.microsoft.com/v1.0/me", {
      headers: { Authorization: `Bearer ${result.accessToken}` },
    })
    const me = await meRes.json()
    displayName = me.displayName ?? ""
    email = me.mail ?? me.userPrincipalName ?? ""
  } catch {
    if (result.idToken != null) {
      try {
        const idTokenPayload = result.idToken.split(".")[1]
        if (idTokenPayload != null) {
          const claims = JSON.parse(atob(idTokenPayload))
          displayName = claims.name ?? ""
          email = claims.email ?? claims.preferred_username ?? ""
        }
      } catch {
        // idToken parse failed
      }
    }
  }

  return {
    accessToken: result.accessToken,
    refreshToken: result.refreshToken ?? "",
    displayName,
    email,
  }
}

export async function refreshAccessToken(
  dataSourceId: string,
): Promise<{ accessToken: string; expiresAt: number }> {
  const session = sessionFor(dataSourceId)
  requireActive(session)
  if (isFresh(session.token)) return session.token
  if (session.refresh) return session.refresh

  session.refresh = readOrRefresh(dataSourceId, session).then((token) => {
    requireActive(session)
    session.rejected = false
    session.token = token
    setCachedAuth(
      dataSourceId,
      { Authorization: `Bearer ${token.accessToken}` },
      token.expiresAt,
    )
    return token
  })
  try {
    return await session.refresh
  } finally {
    session.refresh = undefined
    session.writing = undefined
  }
}

async function readOrRefresh(
  id: string,
  session: OneDriveSession,
): Promise<AccessTokenState> {
  const stored = await readOneDriveAccessToken(id)
  requireActive(session)
  const expiresAt = stored ? accessTokenExpiresAt(stored) : null
  if (
    !session.rejected &&
    stored &&
    expiresAt !== null &&
    Date.now() < expiresAt
  ) {
    return { accessToken: stored, expiresAt }
  }

  const refreshToken = await readOneDriveRefreshToken(id)
  requireActive(session)
  if (!refreshToken) throw new CredentialError("No refresh token available")

  const result = await refresh(authConfig, { refreshToken }).catch(
    (error: unknown) => {
      throw normalizeAuthError(error)
    },
  )
  requireActive(session)
  session.writing = writeOneDriveAccessToken(id, result.accessToken)
  await session.writing
  if (result.refreshToken) {
    requireActive(session)
    session.writing = writeOneDriveRefreshToken(id, result.refreshToken)
    await session.writing
  }
  return {
    accessToken: result.accessToken,
    expiresAt: resultExpiresAt(
      result.accessToken,
      result.accessTokenExpirationDate,
    ),
  }
}

export async function getValidAccessToken(
  dataSourceId: string,
): Promise<{ accessToken: string; expiresAt: number }> {
  const { accessToken, expiresAt } = await refreshAccessToken(dataSourceId)
  return { accessToken, expiresAt }
}

function normalizeAuthError(error: unknown): unknown {
  const code =
    typeof error === "object" && error !== null && "code" in error
      ? error.code
      : undefined
  if (
    [
      "invalid_grant",
      "invalid_client",
      "unauthorized_client",
      "access_denied",
    ].includes(String(code))
  ) {
    return new CredentialError("OneDrive authorization rejected", {
      cause: error,
    })
  }
  if (
    ["network_error", "server_error", "temporarily_unavailable"].includes(
      String(code),
    )
  ) {
    return new NetworkError("OneDrive authorization unavailable", undefined, {
      cause: error,
    })
  }
  if (
    ["configuration_error", "invalid_scope", "invalid_redirect_uri"].includes(
      String(code),
    )
  ) {
    return new SyncConfigError("OneDrive authorization configuration invalid", {
      cause: error,
    })
  }
  return error
}
