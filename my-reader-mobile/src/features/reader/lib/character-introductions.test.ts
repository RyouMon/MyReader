import { publication, search, type Locator } from "@my-reader/readium"
import {
  extractBookStoryCorpus,
  extractStoryPassages,
  findBookCharacterPassages,
  findCharacterIntroductions,
} from "./character-introductions"

jest.mock("@my-reader/readium", () => ({
  publication: { getSnapshot: jest.fn(), getContent: jest.fn() },
  search: {
    getCapabilities: jest.fn(),
    search: jest.fn(),
    next: jest.fn(),
    cancel: jest.fn(),
  },
}))
const locator = (href: string, title?: string): Locator => ({
  href,
  title,
  type: "application/xhtml+xml",
  locations: {},
})
const passage = (href: string, text: string) => ({
  text,
  locator: locator(href),
})
beforeEach(() => {
  jest.resetAllMocks()
  jest.mocked(publication.getSnapshot).mockResolvedValue({
    tableOfContents: [],
  } as never)
  jest.mocked(search.getCapabilities).mockResolvedValue({
    searchable: true,
  } as never)
  jest.mocked(search.search).mockResolvedValue({ id: "search" } as never)
  jest.mocked(search.next).mockResolvedValue({ locators: [], done: true })
})

it("uses Readium search, deduplicates chapters and sends only introduction text", async () => {
  jest.mocked(search.next).mockResolvedValue({
    locators: [locator("cast.xhtml#heading"), locator("cast.xhtml#alice")],
    done: true,
  })
  jest.mocked(publication.getContent).mockResolvedValue({
    utterances: [
      passage("cast.xhtml", "人物介绍"),
      passage("cast.xhtml", "小周：高中生。"),
      passage("chapter.xhtml", "This is the rest of the novel."),
    ],
  } as never)
  const result = await findCharacterIntroductions(
    "book",
    new AbortController().signal,
  )
  expect(search.search).toHaveBeenCalledWith("book", "人物介绍")
  expect(search.cancel).toHaveBeenCalledTimes(
    jest.mocked(search.search).mock.calls.length,
  )
  expect(publication.getContent).toHaveBeenCalledTimes(1)
  expect(result).toEqual([
    { id: "cast.xhtml", title: "人物介绍", text: "人物介绍\n小周：高中生。" },
  ])
})

it("uses a nested TOC introduction on a nonsearchable book and accepts Android content", async () => {
  jest.mocked(publication.getSnapshot).mockResolvedValue({
    tableOfContents: [
      { href: "volume", children: [{ href: "cast.xhtml", title: "登場人物" }] },
    ],
  } as never)
  jest
    .mocked(search.getCapabilities)
    .mockResolvedValue({ searchable: false } as never)
  jest.mocked(publication.getContent).mockResolvedValue({
    content: [passage("cast.xhtml", "小周：高中生。")],
  } as never)
  expect(
    await findCharacterIntroductions("book", new AbortController().signal),
  ).toEqual([{ id: "cast.xhtml", title: "登場人物", text: "小周：高中生。" }])
  expect(search.search).not.toHaveBeenCalled()
})

it("returns no introduction for an ordinary prose match or an image-only chapter", async () => {
  jest.mocked(search.next).mockResolvedValue({
    locators: [locator("chapter.xhtml"), locator("image.xhtml", "人物介绍")],
    done: true,
  })
  jest.mocked(publication.getContent).mockImplementation(
    async (_id, value) =>
      ({
        utterances:
          value?.href === "image.xhtml"
            ? [passage("image.xhtml", "人物介绍")]
            : [passage("chapter.xhtml", "他看了这篇文章，随后回到教室。")],
      }) as never,
  )
  expect(
    await findCharacterIntroductions("book", new AbortController().signal),
  ).toEqual([])
})

it("cancels an active native search when the page is left", async () => {
  const controller = new AbortController()
  jest.mocked(search.next).mockImplementation(async () => {
    controller.abort()
    return { locators: [], done: false }
  })
  await expect(
    findCharacterIntroductions("book", controller.signal),
  ).rejects.toMatchObject({ name: "AbortError" })
  expect(search.cancel).toHaveBeenCalledWith("search")
  expect(publication.getContent).not.toHaveBeenCalled()
})

it("extracts up to three substantial story chapters prioritizing currentHref", async () => {
  const longText = (prefix: string) =>
    `${prefix}。${"陈默推开教室门，向林岚点了点头。".repeat(12)}`
  jest.mocked(publication.getSnapshot).mockResolvedValue({
    tableOfContents: [
      { href: "ch1.xhtml", title: "第一章 初遇" },
      { href: "ch3.xhtml", title: "第三章 重逢" },
    ],
    readingOrder: [
      { href: "cover.xhtml", type: "application/xhtml+xml" },
      { href: "ch1.xhtml", type: "application/xhtml+xml" },
      { href: "ch2.xhtml", type: "application/xhtml+xml" },
      { href: "ch3.xhtml", type: "application/xhtml+xml" },
      { href: "ch4.xhtml", type: "application/xhtml+xml" },
    ],
  } as never)
  jest.mocked(publication.getContent).mockImplementation(
    async (_id, loc) =>
      ({
        utterances:
          loc?.href === "cover.xhtml"
            ? [passage("cover.xhtml", "封面")]
            : [passage(loc!.href, longText(loc!.href))],
      }) as never,
  )

  const passages = await extractStoryPassages(
    "book",
    new AbortController().signal,
    "ch3.xhtml",
  )
  expect(passages).toHaveLength(3)
  expect(passages[0]).toMatchObject({ id: "ch3.xhtml", title: "第三章 重逢" })
  expect(passages[1]).toMatchObject({ id: "ch1.xhtml", title: "第一章 初遇" })
  expect(passages[2]).toMatchObject({ id: "ch2.xhtml" })
})

it("skips front matter, colophon, synopsis, author bio and cast directory to reach opening story chapters", async () => {
  const prose = (label: string) =>
    `${label}：${"尤里安坐在长板凳上回想着杨威利曾说的话，轻声叹气。".repeat(8)}`
  jest.mocked(publication.getSnapshot).mockResolvedValue({
    tableOfContents: [
      { href: "Section001.xhtml", title: "简介" },
      { href: "Section002.xhtml", title: "作者介绍" },
      { href: "Section005.xhtml", title: "角色介绍" },
      { href: "Section007.xhtml", title: "第一章 在边境上" },
      { href: "Section010.xhtml", title: "第二章 夏末的蔷薇" },
    ],
    readingOrder: [
      { href: "cover.xhtml", type: "application/xhtml+xml" },
      { href: "title.xhtml", type: "application/xhtml+xml" },
      { href: "message.xhtml", type: "application/xhtml+xml" },
      { href: "logo.xhtml", type: "application/xhtml+xml" },
      { href: "contents.xhtml", type: "application/xhtml+xml" },
      { href: "Section001.xhtml", type: "application/xhtml+xml" },
      { href: "Section002.xhtml", type: "application/xhtml+xml" },
      { href: "Section003.xhtml", type: "application/xhtml+xml" },
      { href: "Section004.xhtml", type: "application/xhtml+xml" },
      { href: "Section005.xhtml", type: "application/xhtml+xml" },
      { href: "Section006.xhtml", type: "application/xhtml+xml" },
      { href: "Section007.xhtml", type: "application/xhtml+xml" },
      { href: "Section008.xhtml", type: "application/xhtml+xml" },
      { href: "Section010.xhtml", type: "application/xhtml+xml" },
    ],
  } as never)
  const contentByHref: Record<string, string> = {
    "cover.xhtml": "封面",
    "title.xhtml": "银河英雄传说",
    "message.xhtml": prose("制作信息"),
    "logo.xhtml": "制作者",
    "contents.xhtml": "目录",
    "Section001.xhtml": prose("简 介"),
    "Section002.xhtml": prose("作者介绍"),
    "Section003.xhtml": "",
    "Section004.xhtml": "我的征途是星辰大海",
    "Section005.xhtml": prose("角色介绍"),
    "Section006.xhtml": "第一章 在边境上",
    "Section007.xhtml": prose("第一章 Ⅰ"),
    "Section008.xhtml": prose("第一章 Ⅱ"),
    "Section010.xhtml": prose("第二章 Ⅰ"),
  }
  jest.mocked(publication.getContent).mockImplementation(
    async (_id, loc) =>
      ({
        utterances: contentByHref[loc!.href]
          ? [passage(loc!.href, contentByHref[loc!.href]!)]
          : [],
      }) as never,
  )

  const passages = await extractStoryPassages(
    "book",
    new AbortController().signal,
    "Section005.xhtml",
  )
  expect(passages.map((item) => item.id)).toEqual([
    "Section007.xhtml",
    "Section008.xhtml",
    "Section010.xhtml",
  ])
})

it("unifies book passages by pre-selecting introductions and leaving additional story chapters unchecked", async () => {
  const story = "林岚与陈默在站台相遇，低声交谈着雨夜的约定。".repeat(10)
  jest.mocked(publication.getSnapshot).mockResolvedValue({
    tableOfContents: [
      { href: "cast.xhtml", title: "角色介绍" },
      { href: "ch1.xhtml", title: "第一章" },
    ],
    readingOrder: [
      { href: "cast.xhtml", type: "application/xhtml+xml" },
      { href: "ch1.xhtml", type: "application/xhtml+xml" },
    ],
  } as never)
  jest.mocked(publication.getContent).mockImplementation(
    async (_id, loc) =>
      ({
        utterances:
          loc?.href === "cast.xhtml"
            ? [passage("cast.xhtml", "林岚：建筑设计师。")]
            : [passage("ch1.xhtml", story)],
      }) as never,
  )

  const passages = await findBookCharacterPassages(
    "book",
    new AbortController().signal,
    "ch1.xhtml",
  )
  expect(passages).toEqual([
    {
      id: "cast.xhtml",
      title: "角色介绍",
      text: "林岚：建筑设计师。",
      defaultSelected: true,
    },
    {
      id: "ch1.xhtml",
      title: "第一章",
      text: story,
      defaultSelected: false,
    },
  ])
})

it("pre-selects story chapters automatically when no character introduction exists", async () => {
  const story = "林岚与陈默在站台相遇，低声交谈着雨夜的约定。".repeat(10)
  jest.mocked(publication.getSnapshot).mockResolvedValue({
    tableOfContents: [{ href: "ch1.xhtml", title: "第一章" }],
    readingOrder: [{ href: "ch1.xhtml", type: "application/xhtml+xml" }],
  } as never)
  jest.mocked(publication.getContent).mockResolvedValue({
    utterances: [passage("ch1.xhtml", story)],
  } as never)

  const passages = await findBookCharacterPassages(
    "book",
    new AbortController().signal,
    "ch1.xhtml",
  )
  expect(passages).toEqual([
    {
      id: "ch1.xhtml",
      title: "第一章",
      text: story,
      defaultSelected: true,
    },
  ])
})

it("concatenates story chapters into a corpus while skipping front-matter and cast directories", async () => {
  jest.mocked(publication.getSnapshot).mockResolvedValue({
    tableOfContents: [
      { href: "cast.xhtml", title: "角色介绍" },
      { href: "ch1.xhtml", title: "第一章" },
      { href: "ch2.xhtml", title: "第二章" },
    ],
    readingOrder: [
      { href: "cover.xhtml", type: "application/xhtml+xml" },
      { href: "cast.xhtml", type: "application/xhtml+xml" },
      { href: "ch1.xhtml", type: "application/xhtml+xml" },
      { href: "ch2.xhtml", type: "application/xhtml+xml" },
    ],
  } as never)
  jest.mocked(publication.getContent).mockImplementation(
    async (_id, loc) =>
      ({
        utterances:
          loc?.href === "ch1.xhtml"
            ? [passage("ch1.xhtml", "莱因哈特下令舰队前进。")]
            : loc?.href === "ch2.xhtml"
              ? [passage("ch2.xhtml", "杨威利平静地喝了一口红茶。")]
              : [passage(loc!.href, "鲁道夫·冯·高登巴姆")],
      }) as never,
  )

  const corpus = await extractBookStoryCorpus(
    "book",
    new AbortController().signal,
  )
  expect(corpus).toContain("莱因哈特下令舰队前进")
  expect(corpus).toContain("杨威利平静地喝了一口红茶")
  expect(corpus).not.toContain("鲁道夫")
})
