import { READER_ANNOTATION_COLORS } from "./reader-annotations"
import { normalizedTextIndex } from "./reader-text-index"
import { hrefRoughlyMatches, type ReaderLocator } from "./reader-toc"

export type ReadingPlanEntry = {
  id: string
  sourceKey: string
  position: number | null
  characterId: string
  characterName: string
  speech: {
    text: string
    startUtf16: number
    endUtf16: number
    instructions: string
  }
}

/** Resolve a selected source range against current Core output, even after rechunking. */
export function narrationSpeechForEntry<T extends ReadingPlanEntry>(
  entries: T[],
  selected: ReadingPlanEntry,
): T["speech"][] {
  const { startUtf16: start, endUtf16: end, text } = selected.speech
  const parts = entries
    .filter(
      (entry) =>
        entry.sourceKey === selected.sourceKey &&
        entry.speech.endUtf16 > start &&
        entry.speech.startUtf16 < end,
    )
    .map(({ speech }) => ({
      ...speech,
      text: speech.text.slice(
        Math.max(0, start - speech.startUtf16),
        Math.min(speech.text.length, end - speech.startUtf16),
      ),
      startUtf16: Math.max(start, speech.startUtf16) - start,
      endUtf16: Math.min(end, speech.endUtf16) - start,
    }))
  if (
    !parts.length ||
    parts[0]!.startUtf16 !== 0 ||
    parts[parts.length - 1]!.endUtf16 !== end - start ||
    parts.some(
      (part, i) => i > 0 && parts[i - 1]!.endUtf16 !== part.startUtf16,
    ) ||
    parts.map((part) => part.text).join("") !== text
  )
    throw new Error("NARRATION_PLAN_INVALID")
  return parts
}

export function narrationCharacterColor(id: string): string {
  const colors = Object.values(READER_ANNOTATION_COLORS)
  let hash = 0
  for (const character of id)
    hash = (hash * 31 + character.codePointAt(0)!) >>> 0
  return colors[hash % colors.length]!
}

/** Keep the element anchor; refine only the text quote for a synthesis subrange. */
export function narrationPlanLocator(
  entry: ReadingPlanEntry,
): ReaderLocator | null {
  try {
    const locator = JSON.parse(entry.sourceKey) as ReaderLocator
    if (!locator.href || !locator.type) return null
    const source = locator.text?.highlight
    if (!source) return locator
    const span = sourceSpan(source, entry.speech)
    if (!span) return null
    const [start, end] = span
    if (start === 0 && end === source.length) return locator
    const text = source.slice(start, end)
    const {
      domRange,
      partialCfi: _partialCfi,
      ...locations
    } = locator.locations ?? {}
    return {
      ...locator,
      locations: {
        ...locations,
        cssSelector: locations.cssSelector ?? domRange?.start.cssSelector,
      },
      text: {
        before: `${locator.text?.before ?? ""}${source.slice(0, start)}`.slice(
          -128,
        ),
        highlight: text,
        after:
          `${source.slice(start + text.length)}${locator.text?.after ?? ""}`.slice(
            0,
            128,
          ),
      },
    }
  } catch {
    return null
  }
}

function sourceSpan(
  source: string,
  speech: ReadingPlanEntry["speech"],
): [number, number] | null {
  if (source.slice(speech.startUtf16, speech.endUtf16) === speech.text)
    return [speech.startUtf16, speech.endUtf16]
  const normalized = normalizedTextIndex(source)
  const quote = normalizedTextIndex(speech.text).text
  if (!quote) return null
  if (normalized.text === quote) return [0, source.length]
  let offset = speech.startUtf16
  if (normalized.text.slice(offset, offset + quote.length) !== quote) {
    offset = normalized.text.indexOf(quote)
    if (offset < 0 || normalized.text.indexOf(quote, offset + 1) >= 0)
      return null
  }
  return [
    normalized.rawStarts[offset]!,
    normalized.rawEnds[offset + quote.length - 1]!,
  ]
}

export function narrationSourceKey(locator: ReaderLocator): string {
  // Readium bridges may serialize optional fields in a different order.
  const sort = (value: unknown): unknown =>
    Array.isArray(value)
      ? value.map(sort)
      : value && typeof value === "object"
        ? Object.fromEntries(
            Object.entries(value)
              .filter(([, v]) => v !== undefined)
              .sort(([a], [b]) => a.localeCompare(b))
              .map(([k, v]) => [k, sort(v)]),
          )
        : value
  return JSON.stringify(sort(locator))
}

/** Locate the current source without confusing identical quotes in different blocks. */
function blockSelector(locator: ReaderLocator): string | undefined {
  return (
    locator.locations?.cssSelector ??
    locator.locations?.domRange?.start.cssSelector
  )
}

export function narrationPlanIndex(
  entries: ReadingPlanEntry[],
  current: ReaderLocator | null | undefined,
): number {
  if (!current) return -1
  const quote = normalizedTextIndex(current.text?.highlight ?? "").text
  const context = normalizedTextIndex(
    `${current.text?.before ?? ""}${current.text?.highlight ?? ""}${current.text?.after ?? ""}`,
  ).text
  const selector = blockSelector(current)
  let best = -1
  let bestScore = -Infinity
  entries.forEach((entry, index) => {
    const source = narrationPlanLocator(entry)
    if (!source || !hrefRoughlyMatches(source.href, current.href)) return
    const target = normalizedTextIndex(source.text?.highlight ?? "").text
    const sourceSelector = blockSelector(source)
    const sameBlock = !!selector && selector === sourceSelector
    const matchesQuote =
      !!quote && (target.includes(quote) || quote.includes(target))
    const matchesContext =
      context.length > quote.length &&
      (target.includes(context) || context.includes(target))
    const progression = source.locations?.progression ?? entry.position ?? 0
    const currentProgression =
      current.locations?.progression ?? current.locations?.totalProgression ?? 0
    const distance = Math.abs(progression - currentProgression)
    const score =
      (sameBlock ? 4 : 0) +
      (matchesQuote ? 2 : 0) +
      (matchesContext ? 1 : 0) -
      distance
    if (score > bestScore) {
      best = index
      bestScore = score
    }
  })
  return best
}

/** Reuse whole-paragraph annotations when Readium starts partway through it. */
export function narrationSpeechForText<
  T extends { text: string; startUtf16: number; endUtf16: number },
>(speech: T[], text: string): T[] {
  const source = speech.map((part) => part.text).join("")
  if (!source.endsWith(text) || !text) throw new Error("NARRATION_PLAN_INVALID")
  const offset = source.length - text.length
  return speech
    .filter((part) => part.endUtf16 > offset)
    .map((part) => ({
      ...part,
      text: part.text.slice(Math.max(0, offset - part.startUtf16)),
      startUtf16: Math.max(0, part.startUtf16 - offset),
      endUtf16: part.endUtf16 - offset,
    }))
}

export type NarrationWindowOptions = {
  initialUnits?: number
  initialChars?: number
  backgroundUnits?: number
  backgroundChars?: number
}

type NarrationWindowUnit = {
  text?: string
  plain?: string
}

function unitTextLength(unit: NarrationWindowUnit): number {
  return (unit.text ?? unit.plain ?? "").length
}

function nextWindowEnd<T extends NarrationWindowUnit>(
  units: readonly T[],
  start: number,
  maxUnits: number,
  maxChars: number,
): number {
  let end = start
  let chars = 0
  while (end < units.length && end - start < maxUnits) {
    const length = unitTextLength(units[end]!)
    if (end > start && chars + length > maxChars) break
    chars += length
    end++
  }
  return end
}

/**
 * Partition chapter units into a small startup window starting at `startIndex`
 * for fast time-to-first-audio, followed by forward background windows.
 */
export function planNarrationWindows<T extends NarrationWindowUnit>(
  units: readonly T[],
  startIndex: number,
  options: NarrationWindowOptions = {},
): T[][] {
  if (units.length === 0) return []
  const start = Math.max(0, Math.min(startIndex, units.length - 1))
  const initialUnits = Math.max(1, options.initialUnits ?? 10)
  const initialChars = Math.max(1, options.initialChars ?? 2500)
  const backgroundUnits = Math.max(1, options.backgroundUnits ?? 24)
  const backgroundChars = Math.max(1, options.backgroundChars ?? 6000)

  const windows: T[][] = []
  let cursor = start
  while (cursor < units.length) {
    const isInitial = windows.length === 0
    const end = nextWindowEnd(
      units,
      cursor,
      isInitial ? initialUnits : backgroundUnits,
      isInitial ? initialChars : backgroundChars,
    )
    windows.push(units.slice(cursor, end))
    cursor = end
  }
  return windows
}

export const VOICE_ARCHETYPES = [
  "childMale",
  "childFemale",
  "youthMale",
  "youthFemale",
  "adultMale",
  "adultFemale",
  "elderMale",
  "elderFemale",
] as const

export type VoiceArchetype = (typeof VOICE_ARCHETYPES)[number]

export type VoiceArchetypeAgeGroup = "child" | "youth" | "adult" | "elder"

export const VOICE_ARCHETYPE_GROUPS: readonly {
  ageGroup: VoiceArchetypeAgeGroup
  archetypes: readonly [VoiceArchetype, VoiceArchetype]
}[] = [
  { ageGroup: "child", archetypes: ["childMale", "childFemale"] },
  { ageGroup: "youth", archetypes: ["youthMale", "youthFemale"] },
  { ageGroup: "adult", archetypes: ["adultMale", "adultFemale"] },
  { ageGroup: "elder", archetypes: ["elderMale", "elderFemale"] },
]

export function isVoiceArchetype(value: unknown): value is VoiceArchetype {
  return (
    typeof value === "string" &&
    (VOICE_ARCHETYPES as readonly string[]).includes(value)
  )
}

export type CastTarget<V> =
  | { kind: "archetype"; archetype: VoiceArchetype }
  | {
      kind: "voice"
      voice: V
      label: string
      gender?: string | null
    }

export type CastTreeNode<V> = {
  id: string
  label: string
  detail?: string
  target?: CastTarget<V>
  children?: CastTreeNode<V>[]
}

export type CastTreeProviderInput<V> = {
  id: string
  name: string
  models: {
    id: string
    name: string
    voices: {
      id: string
      label: string
      voice: V
      gender?: string | null
    }[]
  }[]
}

export function buildCastTargetTree<V>(input: {
  archetypeLabel: string
  ageGroupLabel: (group: VoiceArchetypeAgeGroup) => string
  archetypeSlotLabel: (archetype: VoiceArchetype) => string
  archetypeSlotDetail?: (archetype: VoiceArchetype) => string | undefined
  providers: readonly CastTreeProviderInput<V>[]
  systemLabel?: string
  systemVoices?: readonly {
    id: string
    label: string
    voice: V
    gender?: string | null
  }[]
}): CastTreeNode<V>[] {
  const nodes: CastTreeNode<V>[] = [
    {
      id: "group:archetypes",
      label: input.archetypeLabel,
      children: VOICE_ARCHETYPE_GROUPS.map((group) => ({
        id: `age:${group.ageGroup}`,
        label: input.ageGroupLabel(group.ageGroup),
        children: group.archetypes.map((archetype) => ({
          id: `archetype:${archetype}`,
          label: input.archetypeSlotLabel(archetype),
          detail: input.archetypeSlotDetail?.(archetype),
          target: { kind: "archetype", archetype },
        })),
      })),
    },
  ]

  for (const provider of input.providers) {
    const modelNodes: CastTreeNode<V>[] = provider.models
      .filter((model) => model.voices.length > 0)
      .map((model) => ({
        id: `model:${model.id}`,
        label: model.name,
        children: model.voices.map((item) => ({
          id: `voice:provider:${model.id}:${item.id}`,
          label: item.label,
          target: {
            kind: "voice" as const,
            voice: item.voice,
            label: `${provider.name}/${model.name}: ${item.label}`,
            gender: item.gender ?? null,
          },
        })),
      }))
    if (modelNodes.length > 0) {
      nodes.push({
        id: `provider:${provider.id}`,
        label: provider.name,
        children: modelNodes,
      })
    }
  }

  if (
    input.systemLabel &&
    input.systemVoices &&
    input.systemVoices.length > 0
  ) {
    nodes.push({
      id: "group:system",
      label: input.systemLabel,
      children: input.systemVoices.map((item) => ({
        id: `voice:system:${item.id}`,
        label: item.label,
        target: {
          kind: "voice" as const,
          voice: item.voice,
          label: `${input.systemLabel}: ${item.label}`,
          gender: item.gender ?? null,
        },
      })),
    })
  }

  return nodes
}

export function defaultCastTreeSelection(): Set<string> {
  return new Set(VOICE_ARCHETYPES.map((archetype) => `archetype:${archetype}`))
}

export function castTreeLeafIds<V>(node: CastTreeNode<V>): string[] {
  if (!node.children || node.children.length === 0) {
    return node.target ? [node.id] : []
  }
  return node.children.flatMap(castTreeLeafIds)
}

export type CastNodeCheckState = "checked" | "indeterminate" | "unchecked"

export function castNodeCheckState<V>(
  node: CastTreeNode<V>,
  selectedLeafIds: ReadonlySet<string>,
): CastNodeCheckState {
  const leaves = castTreeLeafIds(node)
  if (leaves.length === 0) return "unchecked"
  let checkedCount = 0
  for (const id of leaves) {
    if (selectedLeafIds.has(id)) checkedCount += 1
  }
  if (checkedCount === 0) return "unchecked"
  if (checkedCount === leaves.length) return "checked"
  return "indeterminate"
}

export function toggleCastTreeNode<V>(
  node: CastTreeNode<V>,
  selectedLeafIds: ReadonlySet<string>,
): Set<string> {
  const leaves = castTreeLeafIds(node)
  const next = new Set(selectedLeafIds)
  const allChecked =
    leaves.length > 0 && leaves.every((id) => selectedLeafIds.has(id))
  for (const id of leaves) {
    if (allChecked) next.delete(id)
    else next.add(id)
  }
  return next
}

export function collectSelectedCastTargets<V>(
  roots: readonly CastTreeNode<V>[],
  selectedLeafIds: ReadonlySet<string>,
): CastTarget<V>[] {
  const result: CastTarget<V>[] = []
  const seen = new Set<string>()
  const visit = (node: CastTreeNode<V>) => {
    if (node.target && selectedLeafIds.has(node.id) && !seen.has(node.id)) {
      seen.add(node.id)
      result.push(node.target)
    }
    for (const child of node.children ?? []) visit(child)
  }
  for (const root of roots) visit(root)
  return result
}

const FRONT_MATTER_CJK_TERMS = [
  "制作信息",
  "制作者",
  "制作说明",
  "版权",
  "版權",
  "目录",
  "目錄",
  "封面",
  "扉页",
  "扉頁",
  "书名页",
  "書名頁",
  "简介",
  "簡介",
  "内容简介",
  "內容簡介",
  "内容提要",
  "作者介绍",
  "作者介紹",
  "作者简介",
  "作者簡介",
  "出版信息",
  "出版说明",
  "角色介绍",
  "角色介紹",
  "人物介绍",
  "人物介紹",
  "人物简介",
  "人物簡介",
  "登场人物",
  "登場人物",
  "人物紹介",
  "奥付",
  "目次",
  "著者紹介",
]

const FRONT_MATTER_LATIN_PATTERN =
  /^(?:cover|title\s*page|copyright|colophon|table\s+of\s+contents|contents|about\s+the\s+author|acknowledg(?:e)?ments|dedication|dramatis\s+personae|characters|cast|credits|imprint)$/i

const FRONT_MATTER_BASENAMES = new Set([
  "cover",
  "title",
  "titlepage",
  "copyright",
  "colophon",
  "contents",
  "toc",
  "nav",
  "message",
  "logo",
  "credits",
  "imprint",
  "about",
  "author",
  "cast",
  "characters",
])

function isFrontMatterLabel(label: string | null | undefined): boolean {
  const trimmed = label?.trim()
  if (!trimmed || trimmed.length > 40) return false
  if (FRONT_MATTER_LATIN_PATTERN.test(trimmed)) return true
  const compact = trimmed.replace(/\s+/g, "")
  return FRONT_MATTER_CJK_TERMS.some(
    (term) => compact === term || compact.startsWith(term),
  )
}

function isFrontMatterHref(href: string | null | undefined): boolean {
  if (!href) return false
  const path = href.split("#")[0]?.split("?")[0] ?? ""
  const base = path.split("/").pop() ?? ""
  const stem = base.replace(/\.[^.]+$/, "").toLowerCase()
  return FRONT_MATTER_BASENAMES.has(stem)
}

/**
 * Identify non-story front-matter sections (cover, colophon, TOC, synopsis,
 * author bio, character directory) so story-chapter extraction skips them
 * in favor of actual narrative prose.
 */
export function isStoryFrontMatter(section: {
  title?: string | null
  href?: string | null
  heading?: string | null
}): boolean {
  return (
    isFrontMatterHref(section.href) ||
    isFrontMatterLabel(section.title) ||
    isFrontMatterLabel(section.heading)
  )
}
