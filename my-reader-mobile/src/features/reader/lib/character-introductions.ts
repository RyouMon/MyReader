import {
  publication,
  search,
  type ContentResult,
  type Link,
  type Locator,
} from "@my-reader/readium"
import { isStoryFrontMatter } from "@my-reader/tools/narration-plan"
import { hrefRoughlyMatches } from "@my-reader/tools/reader-toc"

const TERMS = [
  "人物介绍",
  "人物介紹",
  "人物简介",
  "人物簡介",
  "登场人物",
  "登場人物",
  "角色介绍",
  "角色介紹",
  "人物紹介",
  "characters",
  "dramatis personae",
  "cast",
]
const isIntroduction = (value: string) =>
  TERMS.some((term) =>
    /^[a-z]/.test(term)
      ? new RegExp(`\\b${term}\\b`, "i").test(value)
      : value.includes(term),
  )
const flatten = (links: Link[]): Link[] =>
  links.flatMap((link) => [link, ...flatten(link.children ?? [])])
export type CharacterIntroduction = {
  id: string
  title: string
  text: string
  defaultSelected?: boolean
}

export async function findCharacterIntroductions(
  publicationId: string,
  signal: AbortSignal,
): Promise<CharacterIntroduction[]> {
  const active = () => {
    if (signal.aborted)
      throw Object.assign(new Error("Aborted"), { name: "AbortError" })
  }
  const snapshot = await publication.getSnapshot(publicationId)
  active()
  const matches: Locator[] = flatten(snapshot.tableOfContents)
    .filter((link) => isIntroduction(link.title ?? ""))
    .map((link) => ({
      href: link.href,
      type: "application/xhtml+xml",
      title: link.title,
      locations: {},
    }))
  matches.push(...(await searchIntroductionLocators(publicationId, active)))
  const introductions: CharacterIntroduction[] = []
  const visited = new Set<string>()
  for (const locator of matches) {
    active()
    const id = locator.href.split("#")[0] ?? locator.href
    if (visited.has(id)) continue
    const introduction = await extractIntroduction(publicationId, locator, id)
    active()
    if (!introduction) continue
    visited.add(id)
    introductions.push(introduction)
    if (introductions.length === 12) break
  }
  return introductions
}

async function extractIntroduction(
  publicationId: string,
  locator: Locator,
  id: string,
): Promise<CharacterIntroduction | null> {
  const result = (await publication.getContent(
    publicationId,
    locator,
  )) as ContentResult & { content?: ContentResult["utterances"] }
  const passages = (result.utterances ?? result.content ?? []).filter((item) =>
    hrefRoughlyMatches(item.locator.href, locator.href),
  )
  const heading = passages[0]?.text.trim() ?? ""
  // A matching word in ordinary prose is not an introduction chapter.
  if (
    !isIntroduction(locator.title ?? "") &&
    !(heading.length < 160 && isIntroduction(heading))
  )
    return null
  const text = passages
    .map((item) => item.text)
    .join("\n")
    .slice(0, 12000)
    .trim()
  if (!text || (text === heading && isIntroduction(heading))) return null
  return {
    id,
    title: isIntroduction(locator.title ?? "") ? locator.title! : heading,
    text,
  }
}

async function searchIntroductionLocators(
  publicationId: string,
  active: () => void,
) {
  const matches: Locator[] = []
  const capabilities = await search.getCapabilities(publicationId)
  if (capabilities.searchable)
    for (const term of TERMS) {
      active()
      const session = await search.search(publicationId, term)
      try {
        for (let page = 0; page < 10; page += 1) {
          active()
          const result = await search.next(session.id)
          matches.push(...result.locators)
          if (result.done) break
        }
      } finally {
        await search.cancel(session.id)
      }
    }
  return matches
}

const MIN_STORY_PASSAGE_CHARS = 120
const MAX_STORY_PASSAGE_CHARS = 12_000
const MAX_STORY_PASSAGES = 3
const MAX_STORY_SCAN_ITEMS = 24
const MAX_CORPUS_SCAN_ITEMS = 60
const MAX_STORY_CORPUS_CHARS = 600_000

function orderStoryLinks(links: Link[], currentHref?: string | null): Link[] {
  if (!currentHref) return links
  return [
    ...links.filter((link) => hrefRoughlyMatches(link.href, currentHref)),
    ...links.filter((link) => !hrefRoughlyMatches(link.href, currentHref)),
  ]
}

async function readStoryCandidate(
  publicationId: string,
  link: Link,
  id: string,
  tocLinks: Link[],
  active: () => void,
): Promise<{ entry: CharacterIntroduction; frontMatter: boolean } | null> {
  const tocMatch = tocLinks.find((entry) =>
    hrefRoughlyMatches(entry.href, link.href),
  )
  const locator: Locator = {
    href: link.href,
    type: "application/xhtml+xml",
    title: link.title,
    locations: {},
  }
  const result = (await publication.getContent(
    publicationId,
    locator,
  )) as ContentResult & { content?: ContentResult["utterances"] }
  active()
  const items = (result.utterances ?? result.content ?? []).filter((item) =>
    hrefRoughlyMatches(item.locator.href, link.href),
  )
  const text = items
    .map((item) => item.text)
    .join("\n")
    .slice(0, MAX_STORY_PASSAGE_CHARS)
    .trim()
  if (text.length < MIN_STORY_PASSAGE_CHARS) return null
  const heading = items[0]?.text.trim().slice(0, 60)
  const title = tocMatch?.title?.trim() || link.title?.trim() || heading || id
  const frontMatter = isStoryFrontMatter({ href: link.href, title, heading })
  return { entry: { id, title, text }, frontMatter }
}

function uniqueStoryLinks(links: Link[]): { id: string; link: Link }[] {
  const visited = new Set<string>()
  const unique: { id: string; link: Link }[] = []
  for (const link of links) {
    const id = link.href.split("#")[0] ?? link.href
    if (!id || visited.has(id)) continue
    visited.add(id)
    unique.push({ id, link })
    if (unique.length >= MAX_STORY_SCAN_ITEMS) break
  }
  return unique
}

/**
 * Extract up to three substantial story chapter passages for character extraction,
 * prioritizing the chapter currently being read followed by opening narrative chapters.
 */
export async function extractStoryPassages(
  publicationId: string,
  signal: AbortSignal,
  currentHref?: string | null,
): Promise<CharacterIntroduction[]> {
  const active = () => {
    if (signal.aborted)
      throw Object.assign(new Error("Aborted"), { name: "AbortError" })
  }
  const snapshot = await publication.getSnapshot(publicationId)
  active()
  const tocLinks = flatten(snapshot.tableOfContents ?? [])
  const ordered = uniqueStoryLinks(
    orderStoryLinks(snapshot.readingOrder ?? [], currentHref),
  )
  const passages: CharacterIntroduction[] = []
  const fallback: CharacterIntroduction[] = []
  for (const { id, link } of ordered) {
    active()
    const candidate = await readStoryCandidate(
      publicationId,
      link,
      id,
      tocLinks,
      active,
    )
    if (!candidate) continue
    const target = candidate.frontMatter ? fallback : passages
    if (target.length < MAX_STORY_PASSAGES) target.push(candidate.entry)
    if (passages.length >= MAX_STORY_PASSAGES) break
  }
  return passages.length > 0 ? passages : fallback
}

/**
 * Unified book passage discovery for adding characters:
 * finds dedicated character introduction sections first (pre-selected),
 * and appends non-overlapping story chapters (pre-selected only when no introduction exists).
 */
export async function findBookCharacterPassages(
  publicationId: string,
  signal: AbortSignal,
  currentHref?: string | null,
): Promise<CharacterIntroduction[]> {
  const introductions = await findCharacterIntroductions(publicationId, signal)
  const story = await extractStoryPassages(publicationId, signal, currentHref)
  if (introductions.length === 0) {
    return story.map((item) => ({ ...item, defaultSelected: true }))
  }
  const extraStory = story.filter(
    (item) =>
      !introductions.some((intro) => hrefRoughlyMatches(intro.id, item.id)),
  )
  return [
    ...introductions.map((item) => ({ ...item, defaultSelected: true })),
    ...extraStory.map((item) => ({ ...item, defaultSelected: false })),
  ]
}

/**
 * Concatenate plain text from non-front-matter story sections of the current
 * publication for fast local character-presence scanning (0 LLM tokens).
 */
export async function extractBookStoryCorpus(
  publicationId: string,
  signal: AbortSignal,
): Promise<string> {
  const active = () => {
    if (signal.aborted)
      throw Object.assign(new Error("Aborted"), { name: "AbortError" })
  }
  const snapshot = await publication.getSnapshot(publicationId)
  active()
  const tocLinks = flatten(snapshot.tableOfContents ?? [])
  const visited = new Set<string>()
  const parts: string[] = []
  let total = 0
  let scanned = 0
  for (const link of snapshot.readingOrder ?? []) {
    active()
    if (scanned >= MAX_CORPUS_SCAN_ITEMS || total >= MAX_STORY_CORPUS_CHARS) {
      break
    }
    const id = link.href.split("#")[0] ?? link.href
    if (!id || visited.has(id)) continue
    visited.add(id)
    const tocMatch = tocLinks.find((entry) =>
      hrefRoughlyMatches(entry.href, link.href),
    )
    const title = tocMatch?.title?.trim() || link.title?.trim()
    if (isStoryFrontMatter({ href: link.href, title })) continue
    scanned += 1
    const result = (await publication.getContent(publicationId, {
      href: link.href,
      type: "application/xhtml+xml",
      title: link.title,
      locations: {},
    })) as ContentResult & { content?: ContentResult["utterances"] }
    active()
    const items = (result.utterances ?? result.content ?? []).filter((item) =>
      hrefRoughlyMatches(item.locator.href, link.href),
    )
    const heading = items[0]?.text.trim().slice(0, 60)
    if (isStoryFrontMatter({ href: link.href, title, heading })) continue
    const remaining = MAX_STORY_CORPUS_CHARS - total
    const text = items
      .map((item) => item.text)
      .join("\n")
      .slice(0, remaining)
      .trim()
    if (!text) continue
    parts.push(text)
    total += text.length
  }
  return parts.join("\n\n")
}
