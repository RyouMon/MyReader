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

type CredentialEdit = {
  credential?: string
  clearCredential?: boolean
}

export type UpsertMobileTtsProfileInput = CredentialEdit & {
  profile: Omit<
    MobileTtsProviderProfile,
    "id" | "credentialReference" | "revision" | "hasCredential"
  > & {
    id?: string
  }
}

const ttsCachePath = toNativeFilesystemPath(
  new Directory(Paths.cache, "tts").uri,
)

function nativeVoiceNames(names?: MobileTtsModel["voiceNames"]) {
  return names ? new Map(Object.entries(names)) : undefined
}

function mobileVoiceNames(names?: TtsModel["voiceNames"]) {
  return names ? Object.fromEntries(names) : undefined
}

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
      voiceNames: mobileVoiceNames(profile.voiceNames),
      hasCredential: await hasCredentialFor(profile.credentialReference),
    })),
  )
  const providers = await Promise.all(
    config.providers.map(async (provider) => ({
      ...provider,
      voiceNames: mobileVoiceNames(provider.voiceNames),
      models: provider.models.map((model) => ({
        ...model,
        voiceNames: mobileVoiceNames(model.voiceNames),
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

type QwenInput = Pick<TtsProvider, "endpoint"> & {
  profileId?: string
  credential?: string
}

function qwenCredential(input: QwenInput) {
  return (
    input.credential?.trim() ||
    (input.profileId ? getTtsCredential(input.profileId) : undefined)
  )
}

export async function getQwenTtsModels(input: QwenInput, signal?: AbortSignal) {
  return ttsQwenModels(
    input.endpoint,
    await qwenCredential(input),
    signal ? { signal } : undefined,
  )
}

export async function discoverQwenTtsVoices(
  input: QwenInput & Pick<TtsModel, "model">,
  signal?: AbortSignal,
) {
  return ttsDiscoverQwenVoices(
    input.endpoint,
    input.model,
    await qwenCredential(input),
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
    voiceNames: nativeVoiceNames(input.profile.voiceNames),
    id: input.profile.id ?? "",
    revision: 1,
    credentialReference: undefined,
  }
}

function withDraftProfile<T>(
  discover: (...args: Parameters<typeof ttsDiscoverModels>) => Promise<T>,
) {
  return async (input: UpsertMobileTtsProfileInput, signal?: AbortSignal) =>
    discover(
      draftProfile(input),
      await draftCredential(input),
      signal ? { signal } : undefined,
    )
}

export const discoverTtsModels = withDraftProfile(ttsDiscoverModels)
export const discoverTtsVoices = withDraftProfile(ttsDiscoverVoices)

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
    voiceNames: nativeVoiceNames(input.profile.voiceNames),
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

export async function saveTtsProvider(
  input: CredentialEdit & {
    provider: Omit<MobileTtsProvider, "credentialReference" | "hasCredential">
  },
): Promise<MobileTtsConfig> {
  const current = await ttsGetConfig(appConfigPath)
  const id = input.provider.id || randomUUID()
  const credentialReference =
    current.providers.find((provider) => provider.id === id)
      ?.credentialReference ?? ttsCredentialReference(id)
  const config = await ttsSaveProvider(appConfigPath, {
    ...input.provider,
    voiceNames: nativeVoiceNames(input.provider.voiceNames),
    models: input.provider.models.map((model) => ({
      ...model,
      voiceNames: nativeVoiceNames(model.voiceNames),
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
  ...args: ConfigArgs<Parameters<typeof ttsSetPlayback>>
) {
  return hydrateConfig(await ttsSetPlayback(appConfigPath, ...args))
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

type ConfigArgs<T> = T extends [string, ...infer Args, { signal: AbortSignal }?]
  ? Args
  : never

export async function getTtsChangeUsage(
  ...args: ConfigArgs<Parameters<typeof ttsChangeUsage>>
) {
  const usages = await ttsChangeUsage(appConfigPath, ...args)
  return usages.map(({ bookId, ...usage }) => {
    if (bookId === undefined) return usage
    const id = Number(bookId)
    if (!Number.isSafeInteger(id)) throw new RangeError("Invalid book ID")
    return { ...usage, bookId: id }
  })
}
