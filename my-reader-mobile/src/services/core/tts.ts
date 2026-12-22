import { isTtsProviderKind } from "@my-reader/tools/tts-providers"
import { runTtsRequest } from "@my-reader/tools/tts-request"
import { randomUUID } from "expo-crypto"
import { Directory, Paths } from "expo-file-system"
import {
  type QwenTtsModel,
  type TtsArchetypeVoice,
  type TtsAudioArtifact,
  type TtsConfig,
  type TtsEngine,
  type TtsLanguageVoice,
  type TtsModel,
  type TtsModelVoices,
  type TtsPlayback,
  type TtsProvider,
  type TtsProviderProfile,
  type TtsSynthesisRequest,
  type TtsVoice,
  ttsChangeUsage,
  ttsDiscoverModels,
  ttsDiscoverQwenVoices,
  ttsDiscoverVoices,
  ttsGetConfig,
  ttsListVoices,
  ttsPreviewProvider,
  ttsQwenModels,
  ttsRemoveProfile,
  ttsSaveProvider,
  ttsSetArchetypeVoice,
  ttsSetDefaultEngine,
  ttsSetPlayback,
  ttsSetVoice,
  ttsSynthesize,
  ttsUpsertProfile,
} from "my-reader-core"
import { toNativeFilesystemPath } from "../fs/path"
import { invalidateBookNarration } from "../query/invalidate-table"
import {
  deleteTtsCredential,
  readTtsCredential,
  ttsCredentialReference,
  writeTtsCredential,
} from "../storage/credentials"
import { appConfigPath } from "./app-config"

type NamedVoices<T> = Omit<T, "voiceNames"> & {
  voiceNames?: Record<string, string>
}
export type MobileTtsProviderProfile = NamedVoices<TtsProviderProfile> & {
  hasCredential: boolean
}
export type MobileTtsModel = NamedVoices<TtsModel>
export type MobileTtsProvider = Omit<NamedVoices<TtsProvider>, "models"> & {
  models: MobileTtsModel[]
  hasCredential: boolean
}
export type MobileTtsConfig = Omit<TtsConfig, "profiles" | "providers"> & {
  providers: MobileTtsProvider[]
  profiles: MobileTtsProviderProfile[]
}

export type UpsertMobileTtsProfileInput = {
  profile: Omit<
    MobileTtsProviderProfile,
    "id" | "credentialReference" | "revision" | "hasCredential"
  > & {
    id?: string
  }
  credential?: string
  clearCredential?: boolean
}

const ttsCachePath = toNativeFilesystemPath(
  new Directory(Paths.cache, "tts").uri,
)

async function hydrateConfig(config: TtsConfig): Promise<MobileTtsConfig> {
  const credentialPresence = new Map<string, Promise<boolean>>()
  const hasCredentialFor = (reference?: string) => {
    if (!reference) return Promise.resolve(false)
    const cached = credentialPresence.get(reference)
    if (cached) return cached
    const pending = readTtsCredential(reference).then(Boolean)
    credentialPresence.set(reference, pending)
    return pending
  }

  const profiles = await Promise.all(
    config.profiles.map(async (profile) => ({
      ...profile,
      voiceNames: profile.voiceNames
        ? Object.fromEntries(profile.voiceNames)
        : undefined,
      hasCredential: await hasCredentialFor(profile.credentialReference),
    })),
  )
  const providers = await Promise.all(
    config.providers.map(async (provider) => ({
      ...provider,
      voiceNames: provider.voiceNames
        ? Object.fromEntries(provider.voiceNames)
        : undefined,
      models: provider.models.map((model) => ({
        ...model,
        voiceNames: model.voiceNames
          ? Object.fromEntries(model.voiceNames)
          : undefined,
      })),
      hasCredential: await hasCredentialFor(provider.credentialReference),
    })),
  )
  return { ...config, profiles, providers }
}

export async function getTtsCredential(
  profileId: string,
): Promise<string | undefined> {
  const profile = (await ttsGetConfig(appConfigPath)).providers.find(
    (candidate) =>
      candidate.id === profileId ||
      candidate.models.some((model) => model.id === profileId),
  )
  if (!profile) throw new Error(`TTS_PROFILE_NOT_FOUND: ${profileId}`)
  if (!profile.credentialReference) return undefined
  return (await readTtsCredential(profile.credentialReference)) ?? undefined
}

export async function getTtsConfig(): Promise<MobileTtsConfig> {
  return hydrateConfig(await ttsGetConfig(appConfigPath))
}

export async function getQwenTtsModels(
  input: { endpoint: string; profileId?: string; credential?: string },
  signal?: AbortSignal,
): Promise<QwenTtsModel[]> {
  const credential =
    input.credential?.trim() ||
    (input.profileId ? await getTtsCredential(input.profileId) : undefined)
  return ttsQwenModels(
    input.endpoint,
    credential,
    signal ? { signal } : undefined,
  )
}

export async function discoverQwenTtsVoices(
  input: {
    endpoint: string
    model: string
    profileId?: string
    credential?: string
  },
  signal?: AbortSignal,
): Promise<TtsVoice[]> {
  const credential =
    input.credential?.trim() ||
    (input.profileId ? await getTtsCredential(input.profileId) : undefined)
  return ttsDiscoverQwenVoices(
    input.endpoint,
    input.model,
    credential,
    signal ? { signal } : undefined,
  )
}

async function draftCredential(input: UpsertMobileTtsProfileInput) {
  if (input.clearCredential) return undefined
  return (
    input.credential?.trim() ||
    (input.profile.id ? await getTtsCredential(input.profile.id) : undefined)
  )
}

function draftProfile(input: UpsertMobileTtsProfileInput): TtsProviderProfile {
  return {
    ...input.profile,
    voiceNames: input.profile.voiceNames
      ? new Map(Object.entries(input.profile.voiceNames))
      : undefined,
    id: input.profile.id ?? "",
    revision: 1,
    credentialReference: undefined,
  }
}

export async function discoverTtsModels(
  input: UpsertMobileTtsProfileInput,
  signal?: AbortSignal,
): Promise<string[]> {
  return ttsDiscoverModels(
    draftProfile(input),
    await draftCredential(input),
    signal ? { signal } : undefined,
  )
}

export async function discoverTtsVoices(
  input: UpsertMobileTtsProfileInput,
  signal?: AbortSignal,
): Promise<TtsVoice[]> {
  return ttsDiscoverVoices(
    draftProfile(input),
    await draftCredential(input),
    signal ? { signal } : undefined,
  )
}

export async function previewTtsProvider(
  input: UpsertMobileTtsProfileInput,
  text: string,
  voiceId: string,
  signal?: AbortSignal,
): Promise<TtsAudioArtifact> {
  return ttsPreviewProvider(
    draftProfile(input),
    ttsCachePath,
    text,
    voiceId,
    await draftCredential(input),
    signal ? { signal } : undefined,
  )
}

export async function upsertTtsProfile(
  input: UpsertMobileTtsProfileInput,
): Promise<MobileTtsConfig> {
  if (!isTtsProviderKind(input.profile.kind)) {
    throw new Error(`TTS_PROVIDER_KIND_UNSUPPORTED: ${input.profile.kind}`)
  }
  const current = await ttsGetConfig(appConfigPath)
  const id = input.profile.id?.trim() || randomUUID()
  const existing = current.profiles.find((profile) => profile.id === id)
  const credential = input.credential?.trim()
  const credentialReference =
    existing?.credentialReference ?? ttsCredentialReference(id)

  const config = await ttsUpsertProfile(appConfigPath, {
    ...input.profile,
    voiceNames: input.profile.voiceNames
      ? new Map(Object.entries(input.profile.voiceNames))
      : undefined,
    id,
    credentialReference,
    revision: existing?.revision ?? 1,
  })
  await invalidateBookNarration()

  if (input.clearCredential && credentialReference) {
    await deleteTtsCredential(credentialReference)
  } else if (credential && credentialReference) {
    await writeTtsCredential(credentialReference, credential)
  }

  return hydrateConfig(config)
}

export async function saveTtsProvider(input: {
  provider: Omit<MobileTtsProvider, "credentialReference" | "hasCredential">
  credential?: string
  clearCredential?: boolean
}): Promise<MobileTtsConfig> {
  const current = await ttsGetConfig(appConfigPath)
  const id = input.provider.id || randomUUID()
  const credentialReference =
    current.providers.find((provider) => provider.id === id)
      ?.credentialReference ?? ttsCredentialReference(id)
  const config = await ttsSaveProvider(appConfigPath, {
    ...input.provider,
    voiceNames: input.provider.voiceNames
      ? new Map(Object.entries(input.provider.voiceNames))
      : undefined,
    models: input.provider.models.map((model) => ({
      ...model,
      voiceNames: model.voiceNames
        ? new Map(Object.entries(model.voiceNames))
        : undefined,
    })),
    id,
    credentialReference,
  })
  await invalidateBookNarration()
  if (input.clearCredential) await deleteTtsCredential(credentialReference)
  else if (input.credential?.trim())
    await writeTtsCredential(credentialReference, input.credential.trim())
  return hydrateConfig(config)
}

export async function removeTtsProfile(
  profileId: string,
): Promise<MobileTtsConfig> {
  const current = await ttsGetConfig(appConfigPath)
  const reference = current.providers.find(
    (profile) => profile.id === profileId,
  )?.credentialReference
  const config = await ttsRemoveProfile(appConfigPath, profileId)
  await invalidateBookNarration()
  if (reference) await deleteTtsCredential(reference)
  return hydrateConfig(config)
}

export async function setTtsDefaultEngine(
  engine: TtsEngine,
): Promise<MobileTtsConfig> {
  if (engine.kind === "provider" && engine.profileId) {
    await getTtsCredential(engine.profileId)
  }
  return hydrateConfig(await ttsSetDefaultEngine(appConfigPath, engine))
}

export async function setTtsPlayback(
  playback: TtsPlayback,
): Promise<MobileTtsConfig> {
  return hydrateConfig(await ttsSetPlayback(appConfigPath, playback))
}

export async function setTtsVoice(
  language: string,
  voice?: TtsLanguageVoice,
): Promise<MobileTtsConfig> {
  return hydrateConfig(await ttsSetVoice(appConfigPath, language, voice))
}

export async function setTtsArchetypeVoice(
  archetype: string,
  voice?: TtsArchetypeVoice,
): Promise<MobileTtsConfig> {
  const config = await ttsSetArchetypeVoice(appConfigPath, archetype, voice)
  await invalidateBookNarration()
  return hydrateConfig(config)
}

export async function listTtsVoices(profileId: string): Promise<TtsVoice[]> {
  return ttsListVoices(
    appConfigPath,
    profileId,
    await getTtsCredential(profileId),
  )
}

export async function synthesizeTts(
  request: TtsSynthesisRequest,
  options?: { signal?: AbortSignal },
): Promise<TtsAudioArtifact> {
  return runTtsRequest(async (signal) => {
    const credential = await getTtsCredential(request.profileId)
    if (signal.aborted) {
      const error = new Error("TTS_SYNTHESIS_CANCELLED")
      error.name = "AbortError"
      throw error
    }
    return ttsSynthesize(appConfigPath, ttsCachePath, request, credential, {
      signal,
    })
  }, options?.signal)
}

export type {
  QwenTtsModel,
  TtsArchetypeVoice,
  TtsAudioArtifact,
  TtsConfig,
  TtsEngine,
  TtsLanguageVoice,
  TtsPlayback,
  TtsProviderProfile,
  TtsSynthesisRequest,
  TtsVoice,
}

export function getTtsChangeUsage(
  providerId: string,
  models: TtsModelVoices[],
) {
  return ttsChangeUsage(appConfigPath, providerId, models)
}
