import { randomUUID } from "expo-crypto"
import * as SecureStore from "expo-secure-store"
import {
  llmGetConfig,
  llmSaveProvider,
  type LlmProvider,
  llmUpsertProfile,
  llmRemoveProfile,
  llmSelectProfile,
  llmListModels,
  llmProbe,
  type LlmConfig,
  type LlmCredential,
  type LlmProviderProfile,
} from "my-reader-core"
import { appConfigPath } from "./app-config"

type PublicSettings<T> = Omit<T, "credentialReference"> & {
  hasCredential: boolean
}
export type LlmProfile = PublicSettings<LlmProviderProfile>
export type LlmProviderSettings = PublicSettings<LlmProvider>
export type LlmSettings = Omit<LlmConfig, "profiles" | "providers"> & {
  providers: LlmProviderSettings[]
  profiles: LlmProfile[]
}
type CredentialEdit = {
  credential?: string
  clearCredential?: boolean
}
export type LlmProfileInput = CredentialEdit & { profile: LlmProfile }

async function publicSettings<T extends LlmProviderProfile | LlmProvider>({
  credentialReference,
  ...settings
}: T): Promise<PublicSettings<T>> {
  return {
    ...settings,
    hasCredential: credentialReference
      ? Boolean(await SecureStore.getItemAsync(credentialReference))
      : false,
  }
}

async function hydrate(config: LlmConfig): Promise<LlmSettings> {
  return {
    ...config,
    providers: await Promise.all(config.providers.map(publicSettings)),
    profiles: await Promise.all(config.profiles.map(publicSettings)),
  }
}
export async function getLlmConfig() {
  return hydrate(await llmGetConfig(appConfigPath))
}
export async function getLlmCredential(
  providerId: string,
): Promise<string | undefined> {
  const config = await llmGetConfig(appConfigPath)
  const provider = config.providers.find((item) => item.id === providerId)
  if (!provider) throw new Error("LLM_PROFILE_NOT_FOUND")
  return provider.credentialReference
    ? ((await SecureStore.getItemAsync(provider.credentialReference)) ??
        undefined)
    : undefined
}
export async function selectedLlmCredential(): Promise<LlmCredential> {
  const config = await llmGetConfig(appConfigPath)
  const profile = config.profiles.find(
    (item) => item.id === config.defaultProfileId,
  )
  if (!profile) throw new Error("LLM_PROFILE_REQUIRED")
  return {
    profileId: profile.id,
    profileRevision: profile.revision,
    value: profile.credentialReference
      ? ((await SecureStore.getItemAsync(profile.credentialReference)) ??
        undefined)
      : undefined,
  }
}
async function saveWithCredential(
  input: CredentialEdit,
  oldReference: string | undefined,
  save: (reference?: string) => Promise<LlmConfig>,
) {
  const key = input.credential?.trim()
  const reference = input.clearCredential
    ? undefined
    : key
      ? `llm-provider-${randomUUID()}`
      : oldReference
  const config = await save(reference)
  if (!input.clearCredential && key && reference)
    await SecureStore.setItemAsync(reference, key)
  if (oldReference && oldReference !== reference)
    await SecureStore.deleteItemAsync(oldReference)
  return hydrate(config)
}

export async function upsertLlmProfile(input: LlmProfileInput) {
  const id = input.profile.id || randomUUID()
  const previous = await llmGetConfig(appConfigPath)
  const reference = previous.profiles.find(
    (profile) => profile.id === id,
  )?.credentialReference
  return saveWithCredential(input, reference, (credentialReference) =>
    llmUpsertProfile(appConfigPath, {
      ...input.profile,
      id,
      credentialReference,
    }),
  )
}

export async function saveLlmProvider(
  input: CredentialEdit & { provider: LlmProviderSettings },
) {
  const id = input.provider.id || randomUUID()
  const previous = await llmGetConfig(appConfigPath)
  const reference = previous.providers.find(
    (provider) => provider.id === id,
  )?.credentialReference
  return saveWithCredential(input, reference, (credentialReference) =>
    llmSaveProvider(appConfigPath, {
      ...input.provider,
      id,
      credentialReference,
    }),
  )
}

export async function removeLlmProfile(id: string) {
  const previous = await llmGetConfig(appConfigPath)
  const config = await llmRemoveProfile(appConfigPath, id)
  const reference = previous.providers.find(
    (profile) => profile.id === id,
  )?.credentialReference
  if (reference) await SecureStore.deleteItemAsync(reference)
  return hydrate(config)
}
export async function selectLlmProfile(id?: string) {
  return hydrate(await llmSelectProfile(appConfigPath, id))
}
async function inputCredential(input: LlmProfileInput) {
  if (input.clearCredential) return undefined
  if (input.credential?.trim()) return input.credential.trim()
  const config = await llmGetConfig(appConfigPath)
  const reference = config.providers.find(
    (profile) =>
      profile.id === input.profile.id ||
      profile.models.some((model) => model.id === input.profile.id),
  )?.credentialReference
  return reference
    ? ((await SecureStore.getItemAsync(reference)) ?? undefined)
    : undefined
}
export async function listLlmModels(
  input: LlmProfileInput,
  signal?: AbortSignal,
) {
  return llmListModels(
    {
      ...input.profile,
      id: input.profile.id || "preview",
      model: input.profile.model || "discovery",
      credentialReference: undefined,
    },
    await inputCredential(input),
    signal ? { signal } : undefined,
  )
}
export async function probeLlmProfile(
  input: LlmProfileInput,
  signal?: AbortSignal,
) {
  return llmProbe(
    {
      ...input.profile,
      id: input.profile.id || "preview",
      credentialReference: undefined,
    },
    await inputCredential(input),
    signal ? { signal } : undefined,
  )
}
