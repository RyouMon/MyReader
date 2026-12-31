import type { CastTarget } from "@my-reader/tools/narration-plan"
import type { Library } from "@my-reader/tools/types/library"
import {
  type BookNarrationSettings,
  type CharacterImportRequest,
  type NarrationAutoCastRequest,
  type NarrationDraftProgress,
  type NarrationRequest,
  type NarrationVoice,
  NarrationCastTarget as NativeCastTarget,
  CharacterDraftInput as NativeDraftInput,
  narrationAnalyzeBatch,
  narrationAutoCastCharacters,
  narrationClearReadingPlan,
  narrationDraftCharacters,
  narrationImport,
  narrationMergeSettings,
  narrationPrepare,
  narrationPreviewMerge,
  narrationReadingPlan,
  narrationReassignReadingPlanEntry,
  narrationResolveSettings,
  narrationSaveSettings,
  narrationSearchSources,
} from "my-reader-core"
import { libraryRootUri, librarySidecarRootUri } from "../fs/library-paths"
import { toNativeFilesystemPath } from "../fs/path"
import { appConfigPath } from "./app-config"
import { selectedLlmCredential } from "./llm"

type OnProgress = NarrationDraftProgress["onProgress"]

// Strip the injected sidecar path and UniFFI's trailing cancellation options.
type SidecarArgs<T, Prefix extends string[] = [string]> = T extends [
  ...Prefix,
  ...infer Args,
  { signal: AbortSignal }?,
]
  ? Args
  : never

function root(library: Library) {
  return toNativeFilesystemPath(librarySidecarRootUri(library))
}
export function getBookNarration(library: Library, bookId: number) {
  return narrationResolveSettings(
    root(library),
    toNativeFilesystemPath(libraryRootUri(library)),
    library.libraryType ?? "calibre",
    bookId,
    appConfigPath,
  )
}
export async function saveBookNarration(
  library: Library,
  settings: BookNarrationSettings,
) {
  await getBookNarration(library, settings.bookId)
  return narrationSaveSettings(root(library), settings)
}
export async function importBookCharacters(
  library: Library,
  request: CharacterImportRequest,
  signal?: AbortSignal,
) {
  await getBookNarration(library, request.bookId)
  return narrationImport(
    root(library),
    appConfigPath,
    request,
    await selectedLlmCredential(),
    signal ? { signal } : undefined,
  )
}
export async function prepareBookNarration(
  library: Library,
  request: NarrationRequest,
  defaultVoice: NarrationVoice,
  signal?: AbortSignal,
) {
  const settings = await getBookNarration(library, request.bookId)
  const credential = settings.enabled
    ? await selectedLlmCredential()
    : undefined
  if (signal?.aborted)
    throw Object.assign(new Error("Aborted"), { name: "AbortError" })
  return narrationPrepare(
    root(library),
    appConfigPath,
    request,
    defaultVoice,
    credential,
    signal ? { signal } : undefined,
  )
}
export type {
  BookCharacter,
  BookNarrationSettings,
  CharacterPassage,
  CharacterSource,
  NarrationMergePlan,
  NarrationPlanEntry,
  NarrationVoice,
} from "my-reader-core"

export async function analyzeBookNarration(
  library: Library,
  requests: NarrationRequest[],
  signal?: AbortSignal,
  onProgress?: OnProgress,
) {
  if (!requests.length) return
  await getBookNarration(library, requests[0]!.bookId)
  const credential = await selectedLlmCredential()
  if (signal) assertActive(signal)
  let active = true
  try {
    return await narrationAnalyzeBatch(
      root(library),
      appConfigPath,
      requests,
      credential,
      {
        onProgress: (kind, delta) => {
          if (active && !signal?.aborted) onProgress?.(kind, delta)
        },
      },
      signal ? { signal } : undefined,
    )
  } finally {
    active = false
  }
}

export function getBookReadingPlan(
  library: Library,
  ...args: SidecarArgs<
    Parameters<typeof narrationReadingPlan>,
    [string, string]
  >
) {
  return narrationReadingPlan(root(library), appConfigPath, ...args)
}

export function clearBookReadingPlan(
  library: Library,
  ...args: SidecarArgs<Parameters<typeof narrationClearReadingPlan>>
) {
  return narrationClearReadingPlan(root(library), ...args)
}

export async function reassignBookReadingPlanEntry(
  library: Library,
  ...args: SidecarArgs<Parameters<typeof narrationReassignReadingPlanEntry>>
) {
  await getBookNarration(library, args[0])
  return narrationReassignReadingPlanEntry(root(library), ...args)
}

export type CharacterDraftInput =
  | ({ kind: "encyclopedia" } & ConstructorParameters<
      typeof NativeDraftInput.Encyclopedia
    >[0])
  | ({ kind: "book" } & ConstructorParameters<typeof NativeDraftInput.Book>[0])
  | ({ kind: "prompt" } & ConstructorParameters<
      typeof NativeDraftInput.Prompt
    >[0])

export async function searchBookCharacterSources(
  library: Library,
  request: CharacterImportRequest,
  signal: AbortSignal,
) {
  await getBookNarration(library, request.bookId)
  assertActive(signal)
  return narrationSearchSources(root(library), request, { signal })
}

export async function draftBookCharacters(
  library: Library,
  book: CharacterImportRequest,
  input: CharacterDraftInput,
  onProgress: OnProgress,
  signal: AbortSignal,
) {
  await getBookNarration(library, book.bookId)
  assertActive(signal)
  const credential = await selectedLlmCredential()
  assertActive(signal)
  const nativeInput =
    input.kind === "encyclopedia"
      ? new NativeDraftInput.Encyclopedia({ source: input.source })
      : input.kind === "book"
        ? new NativeDraftInput.Book({ passages: input.passages })
        : new NativeDraftInput.Prompt({ prompt: input.prompt })
  return narrationDraftCharacters(
    root(library),
    appConfigPath,
    book,
    nativeInput,
    credential,
    { onProgress },
    { signal },
  )
}

export async function autoCastBookCharacters(
  library: Library,
  request: Omit<NarrationAutoCastRequest, "targets"> & {
    targets: CastTarget<NarrationVoice>[]
  },
  onProgress: OnProgress,
  signal: AbortSignal,
) {
  await getBookNarration(library, request.bookId)
  assertActive(signal)
  const credential = await selectedLlmCredential()
  assertActive(signal)
  const nativeTargets = request.targets.map((target) =>
    target.kind === "archetype"
      ? new NativeCastTarget.Archetype({ archetype: target.archetype })
      : new NativeCastTarget.Voice({
          voice: target.voice,
          label: target.label,
          gender: target.gender ?? undefined,
        }),
  )
  return narrationAutoCastCharacters(
    root(library),
    appConfigPath,
    { ...request, targets: nativeTargets },
    credential,
    { onProgress },
    { signal },
  )
}

export async function previewBookNarrationMerge(
  library: Library,
  bookId: number,
  automatic: boolean,
) {
  await getBookNarration(library, bookId)
  return narrationPreviewMerge(
    root(library),
    appConfigPath,
    bookId,
    automatic,
    automatic ? await selectedLlmCredential() : undefined,
  )
}

export async function mergeBookNarration(
  library: Library,
  ...args: SidecarArgs<Parameters<typeof narrationMergeSettings>>
) {
  await getBookNarration(library, args[0])
  return narrationMergeSettings(root(library), ...args)
}

function assertActive(signal: AbortSignal) {
  if (signal.aborted)
    throw Object.assign(new Error("Aborted"), { name: "AbortError" })
}
