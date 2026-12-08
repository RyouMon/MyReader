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

export type AutoCastVoiceCandidate<V> = {
  key: string
  voice: V
  name?: string | null
  gender?: string | null
}

type VoiceGender = "female" | "male"

const FEMALE_HINT =
  /(?:女|她|少女|女性|女士|女孩|母亲|妈妈|姐姐|妹妹|妻子|公主|皇后|夫人|阿姨|奶奶|少妇|御姐|萝莉|\b(?:female|woman|girl|mother|sister|wife|princess|queen|lady|she|her)\b)/iu
const MALE_HINT =
  /(?:男|他|少年|男性|男士|男孩|父亲|爸爸|哥哥|弟弟|丈夫|王子|国王|先生|大叔|爷爷|老头|壮汉|\b(?:male|man|boy|father|brother|husband|prince|king|gentleman|he|him)\b)/iu

function normalizeGender(value?: string | null): VoiceGender | null {
  const lower = value?.trim().toLowerCase() ?? ""
  if (!lower) return null
  if (lower === "female" || lower === "f" || lower === "woman") return "female"
  if (lower === "male" || lower === "m" || lower === "man") return "male"
  return null
}

function inferGenderHint(text?: string | null): VoiceGender | null {
  const value = text?.trim()
  if (!value) return null
  const female = FEMALE_HINT.test(value)
  const male = MALE_HINT.test(value)
  if (female === male) return null
  return female ? "female" : "male"
}

function candidateGender<V>(
  candidate: AutoCastVoiceCandidate<V>,
): VoiceGender | null {
  return (
    normalizeGender(candidate.gender) ?? inferGenderHint(candidate.name ?? "")
  )
}

function pickBestCandidate<V>(
  pool: readonly AutoCastVoiceCandidate<V>[],
  usage: Map<string, number>,
  desiredGender: VoiceGender | null,
): AutoCastVoiceCandidate<V> {
  const genderMatches = desiredGender
    ? pool.filter((item) => candidateGender(item) === desiredGender)
    : []
  const candidates = genderMatches.length > 0 ? genderMatches : pool
  let best = candidates[0]!
  let bestUsage = usage.get(best.key) ?? 0
  for (const item of candidates.slice(1)) {
    const count = usage.get(item.key) ?? 0
    if (count < bestUsage) {
      best = item
      bestUsage = count
    }
  }
  return best
}

/**
 * Assign distinct voices to unvoiced non-narrator characters.
 * Preserves existing voice assignments and avoids reusing the narrator voice
 * whenever other candidate voices exist.
 */
export function autoAssignCharacterVoices<
  V,
  T extends {
    id: string
    name: string
    description?: string
    voice?: V | null
  },
>(
  characters: readonly T[],
  candidates: readonly AutoCastVoiceCandidate<V>[],
  options: {
    narratorVoiceKey?: string | null
    getVoiceKey?: (voice: V | null | undefined) => string | null | undefined
    eligibleIds?: ReadonlySet<string>
  } = {},
): { characters: T[]; assignedCount: number } {
  const unique: AutoCastVoiceCandidate<V>[] = []
  const seen = new Set<string>()
  for (const item of candidates) {
    if (!item.key || seen.has(item.key)) continue
    seen.add(item.key)
    unique.push(item)
  }
  if (unique.length === 0) {
    return { characters: [...characters], assignedCount: 0 }
  }

  const nonNarrator = options.narratorVoiceKey
    ? unique.filter((item) => item.key !== options.narratorVoiceKey)
    : unique
  const pool = nonNarrator.length > 0 ? nonNarrator : unique

  const usage = new Map<string, number>()
  for (const character of characters) {
    const existingKey = options.getVoiceKey?.(character.voice)
    if (existingKey) usage.set(existingKey, (usage.get(existingKey) ?? 0) + 1)
  }

  let assignedCount = 0
  const updated = characters.map((character) => {
    if (
      character.id === "narrator" ||
      character.voice != null ||
      (options.eligibleIds && !options.eligibleIds.has(character.id))
    ) {
      return character
    }
    const desired = inferGenderHint(character.description)
    const chosen = pickBestCandidate(pool, usage, desired)
    usage.set(chosen.key, (usage.get(chosen.key) ?? 0) + 1)
    assignedCount += 1
    return { ...character, voice: chosen.voice }
  })
  return { characters: updated, assignedCount }
}

/**
 * Pick fallback supporting voices (male & female) for minor/unvoiced roles.
 * Preserves existing bindings and prefers voices distinct from narrator and main cast.
 */
export function pickSupportingVoices<V>(
  candidates: readonly AutoCastVoiceCandidate<V>[],
  options: {
    narratorVoiceKey?: string | null
    usedVoiceKeys?: ReadonlySet<string>
    existing?: { male?: V | null; female?: V | null } | null
  } = {},
): { male: V | null; female: V | null; changed: boolean } {
  const existingMale: V | null = options.existing?.male ?? null
  const existingFemale: V | null = options.existing?.female ?? null
  if (existingMale != null && existingFemale != null) {
    return { male: existingMale, female: existingFemale, changed: false }
  }
  const unique: AutoCastVoiceCandidate<V>[] = []
  const seen = new Set<string>()
  for (const item of candidates) {
    if (!item.key || seen.has(item.key)) continue
    seen.add(item.key)
    unique.push(item)
  }
  if (unique.length === 0) {
    return { male: existingMale, female: existingFemale, changed: false }
  }
  const nonNarrator = options.narratorVoiceKey
    ? unique.filter((item) => item.key !== options.narratorVoiceKey)
    : unique
  const pool = nonNarrator.length > 0 ? nonNarrator : unique
  const usage = new Map<string, number>()
  for (const key of options.usedVoiceKeys ?? []) {
    usage.set(key, (usage.get(key) ?? 0) + 1)
  }
  let male = existingMale
  let female = existingFemale
  let changed = false
  if (male == null) {
    const chosen = pickBestCandidate(pool, usage, "male")
    male = chosen.voice
    usage.set(chosen.key, (usage.get(chosen.key) ?? 0) + 2)
    changed = true
  }
  if (female == null) {
    const chosen = pickBestCandidate(pool, usage, "female")
    female = chosen.voice
    changed = true
  }
  return { male, female, changed }
}

export const MAIN_CHARACTER_MIN_MENTIONS = 5

const NAME_SEGMENT_SPLIT = /[·‧・]/
const PURE_CJK_TRANSLIT_TERM = /^[\u4e00-\u9fff]{3,}$/u
const TRANSLITERATION_GROUPS = [
  "利里莉丽理立力黎",
  "希西席熙昔",
  "杰洁捷结",
  "达德塔特",
  "兹茨斯丝思司",
  "玛马麻",
  "弗佛福夫",
  "维威薇韦伟",
  "尼妮泥",
  "莎沙萨",
  "尔耳而",
  "克格科",
  "蒂迪第",
  "亚雅阿",
  "鲁卢路陆",
  "洛罗萝",
  "贝培佩",
  "伦仑林",
  "曼蒙门",
  "莱赖雷",
] as const

const TRANSLITERATION_ALTS: ReadonlyMap<string, string> = (() => {
  const buckets = new Map<string, Set<string>>()
  for (const group of TRANSLITERATION_GROUPS) {
    for (const ch of group) {
      let set = buckets.get(ch)
      if (!set) {
        set = new Set()
        buckets.set(ch, set)
      }
      for (const peer of group) {
        if (peer !== ch) set.add(peer)
      }
    }
  }
  const map = new Map<string, string>()
  for (const [ch, set] of buckets) {
    if (set.size > 0) map.set(ch, [...set].join(""))
  }
  return map
})()

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
}

function splitNameSegments(fullName: string): string[] {
  return fullName
    .split(NAME_SEGMENT_SPLIT)
    .map((part) => part.trim())
    .filter((part) => part.length >= 2)
}

function derivedNameSegments(fullName: string): string[] {
  const parts = fullName
    .split(NAME_SEGMENT_SPLIT)
    .map((part) => part.trim())
    .filter(Boolean)
  if (parts.length <= 1) return []
  const result: string[] = []
  const first = parts[0]!
  const last = parts[parts.length - 1]!
  if (first.length >= 2 && first !== fullName) result.push(first)
  if (last.length >= 2 && last !== fullName && last !== first) result.push(last)
  return result
}

function collectSharedSegments(characters: readonly { name: string }[]): {
  shared: Set<string>
  ownedTerms: Set<string>
} {
  const freq = new Map<string, number>()
  const ownedTerms = new Set<string>()
  for (const character of characters) {
    const full = character.name.trim()
    if (full) ownedTerms.add(full)
    for (const seg of new Set(splitNameSegments(full))) {
      freq.set(seg, (freq.get(seg) ?? 0) + 1)
      ownedTerms.add(seg)
    }
  }
  const shared = new Set<string>()
  for (const [seg, count] of freq) {
    if (count > 1) shared.add(seg)
  }
  return { shared, ownedTerms }
}

function characterSearchTerms(
  character: { name: string; nicknames?: readonly string[] },
  sharedSegments?: ReadonlySet<string>,
): string[] {
  const terms = new Set<string>()
  const fullName = character.name.trim()
  if (fullName.length >= 1) terms.add(fullName)
  for (const segment of derivedNameSegments(fullName)) {
    if (!sharedSegments?.has(segment)) terms.add(segment)
  }
  for (const nickname of character.nicknames ?? []) {
    const trimmed = nickname.trim()
    if (trimmed.length >= 2) terms.add(trimmed)
  }
  return [...terms].sort((a, b) => b.length - a.length)
}

function discoverTransliterationVariant(
  term: string,
  storyText: string,
  ownedTerms?: ReadonlySet<string>,
): string | null {
  if (!PURE_CJK_TRANSLIT_TERM.test(term)) return null
  const patterns: string[] = []
  for (let i = 0; i < term.length; i += 1) {
    const alts = TRANSLITERATION_ALTS.get(term[i]!)
    if (!alts) continue
    patterns.push(
      `${escapeRegex(term.slice(0, i))}[${escapeRegex(alts)}]${escapeRegex(term.slice(i + 1))}`,
    )
  }
  if (patterns.length === 0) return null
  const regex = new RegExp(patterns.join("|"), "gu")
  const counts = new Map<string, number>()
  let match = regex.exec(storyText)
  while (match !== null) {
    const hit = match[0]
    if (!ownedTerms?.has(hit)) {
      counts.set(hit, (counts.get(hit) ?? 0) + 1)
    }
    match = regex.exec(storyText)
  }
  let best: string | null = null
  let bestCount = 0
  for (const [hit, count] of counts) {
    if (count > bestCount) {
      best = hit
      bestCount = count
    }
  }
  return best
}

function countMentionsWithContext(
  character: { name: string; nicknames?: readonly string[] },
  storyText: string,
  sharedSegments?: ReadonlySet<string>,
  ownedTerms?: ReadonlySet<string>,
): number {
  if (!storyText) return 0
  const baseTerms = characterSearchTerms(character, sharedSegments)
  if (baseTerms.length === 0) return 0
  const terms = new Set(baseTerms)
  const fullName = character.name.trim()
  for (const term of baseTerms) {
    if (term.length >= 3 && !storyText.includes(term)) {
      const variant = discoverTransliterationVariant(
        term,
        storyText,
        ownedTerms,
      )
      if (variant) {
        terms.add(variant)
        if (fullName.includes(term) && fullName !== term) {
          terms.add(fullName.replace(term, variant))
        }
      }
    }
  }
  const ordered = [...terms].sort((a, b) => b.length - a.length)
  const pattern = ordered
    .map((term) =>
      /^[A-Za-z0-9\s'-]+$/.test(term)
        ? `\\b${escapeRegex(term)}\\b`
        : escapeRegex(term).replace(/[·‧・]/g, "[·‧・]"),
    )
    .join("|")
  const regex = new RegExp(pattern, "giu")
  let count = 0
  while (regex.exec(storyText) !== null) count += 1
  return count
}

/** Count non-overlapping appearances of a character's names/nicknames in book prose. */
export function countCharacterMentions(
  character: { name: string; nicknames?: readonly string[] },
  storyText: string,
): number {
  return countMentionsWithContext(character, storyText)
}

export function countBookCharacterMentions<
  T extends { id?: string; name: string; nicknames?: readonly string[] },
>(characters: readonly T[], storyText: string): Map<string, number> {
  const { shared, ownedTerms } = collectSharedSegments(characters)
  const counts = new Map<string, number>()
  for (const character of characters) {
    const key = character.id || character.name
    if (key === "narrator") continue
    counts.set(
      key,
      countMentionsWithContext(character, storyText, shared, ownedTerms),
    )
  }
  return counts
}

export function countCharacterListMentions(
  characters: readonly { name: string; nicknames?: readonly string[] }[],
  storyText: string,
): number[] {
  const { shared, ownedTerms } = collectSharedSegments(characters)
  return characters.map((character) =>
    countMentionsWithContext(character, storyText, shared, ownedTerms),
  )
}

/**
 * Default-select newly discovered candidates that actually appear in the current
 * book's prose when mention counts are available (falling back to all new
 * candidates when none match). Existing characters (`id` truthy) stay unchecked.
 */
export function defaultCandidateSelection(
  candidates: readonly { id?: string | null }[],
  mentionCounts?: readonly number[] | null,
): Set<number> {
  const newIndices = candidates.flatMap((candidate, index) =>
    candidate.id ? [] : [index],
  )
  if (!mentionCounts) return new Set(newIndices)
  const presentIndices = newIndices.filter(
    (index) => (mentionCounts[index] ?? 0) > 0,
  )
  return new Set(presentIndices.length > 0 ? presentIndices : newIndices)
}

export type ClassifiedBookCharacters<T> = {
  narrator: T | null
  main: T[]
  minor: T[]
  absent: T[]
}

/**
 * Partition a book/series roster into narrator, active main cast, minor cameos,
 * and characters absent from the current book. Characters with explicit voices
 * always stay in `main` so manual assignments remain directly visible.
 */
export function classifyBookCharacters<
  T extends {
    id: string
    name: string
    voice?: unknown
  },
>(
  characters: readonly T[],
  mentions: ReadonlyMap<string, number> | null,
  minMainMentions = MAIN_CHARACTER_MIN_MENTIONS,
): ClassifiedBookCharacters<T> {
  let narrator: T | null = null
  const main: T[] = []
  const minor: T[] = []
  const absent: T[] = []
  for (const character of characters) {
    if (character.id === "narrator") {
      narrator = character
      continue
    }
    if (!mentions) {
      main.push(character)
      continue
    }
    const count = mentions.get(character.id) ?? 0
    if (character.voice != null || count >= minMainMentions) {
      main.push(character)
    } else if (count > 0) {
      minor.push(character)
    } else {
      absent.push(character)
    }
  }
  if (mentions) {
    const byMentionsDesc = (a: T, b: T) =>
      (mentions.get(b.id) ?? 0) - (mentions.get(a.id) ?? 0)
    main.sort(byMentionsDesc)
    minor.sort(byMentionsDesc)
  }
  return { narrator, main, minor, absent }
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
