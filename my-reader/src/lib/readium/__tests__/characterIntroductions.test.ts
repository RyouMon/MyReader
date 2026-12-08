import { describe, expect, it, vi } from "vitest"
import { EpubSearchService } from "../epubSearch"
import {
  extractBookStoryCorpus,
  extractStoryPassages,
  findBookCharacterPassages,
  findCharacterIntroductions,
} from "../characterIntroductions"

describe("character introductions", () => {
  it("uses reader search locators and limits context to the introduction section", async () => {
    const resources = [
      {
        href: "book.xhtml",
        type: "application/xhtml+xml",
        html: '<body><h1>目录</h1><nav><p>人物介绍</p></nav><h1 id="cast">人物介绍</h1><p>陈默：老师。</p><p>林岚：旅人。</p><h1>第一章</h1><p>不应发送给 AI 的正文。</p></body>',
      },
    ]
    const service = new EpubSearchService(resources, [])
    const search = vi.spyOn(service, "start")
    const passages = await findCharacterIntroductions(service, resources, [])
    expect(search).toHaveBeenCalledWith("人物介绍")
    expect(passages).toHaveLength(1)
    expect(passages[0].text).toContain("陈默：老师。")
    expect(passages[0].text).toContain("林岚：旅人。")
    expect(passages[0].text).not.toContain("不应发送")
    expect(passages[0].locator.href).toBe("book.xhtml")
  })

  it("can find a TOC-labelled introduction whose text has no heading", async () => {
    const resources = [
      {
        href: "cast.xhtml",
        type: "application/xhtml+xml",
        html: "<p>陈默：老师。</p><p>林岚：旅人。</p>",
      },
    ]
    const passages = await findCharacterIntroductions(
      new EpubSearchService(resources, []),
      resources,
      [{ id: "cast", label: "登場人物", pageIndex: 0, href: "cast.xhtml" }],
    )
    expect(passages[0].text).toContain("林岚")
    expect(passages[0].title).toBe("登場人物")
  })

  it("does not invent context from passing mentions or image-only introductions", async () => {
    const resources = [
      {
        href: "body.xhtml",
        type: "application/xhtml+xml",
        html: "<p>他看了人物介绍，然后离开。</p>",
      },
      {
        href: "cast.xhtml",
        type: "application/xhtml+xml",
        html: '<h1>人物介绍</h1><img src="cast.jpg">',
      },
    ]
    expect(
      await findCharacterIntroductions(
        new EpubSearchService(resources, []),
        resources,
        [],
      ),
    ).toEqual([])
  })

  it("uses the introduction heading even when a TOC entry points at a shared resource", async () => {
    const resources = [
      {
        href: "book.xhtml",
        type: "application/xhtml+xml",
        html: "<h1>序章</h1><p>排除之前的正文</p><h1>人物介绍</h1><p>林岚：旅人。</p><h1>第一章</h1><p>排除后面的正文</p>",
      },
    ]
    const result = await findCharacterIntroductions(
      new EpubSearchService(resources, []),
      resources,
      [{ id: "cast", label: "人物介绍", href: "book.xhtml", pageIndex: 0 }],
    )
    expect(result).toHaveLength(1)
    expect(result[0].text).toBe("林岚：旅人。")
  })

  it("does not confuse English words containing cast with an introduction", async () => {
    const resources = [
      {
        href: "body.xhtml",
        type: "application/xhtml+xml",
        title: "Forecast",
        html: "<h1>Forecast</h1><p>The weather forecast mentioned rain.</p>",
      },
    ]
    expect(
      await findCharacterIntroductions(
        new EpubSearchService(resources, []),
        resources,
        [],
      ),
    ).toEqual([])
  })

  it("preserves separate entries and does not include neighboring sections", async () => {
    const resources = [
      {
        href: "book.xhtml",
        type: "application/xhtml+xml",
        html: '<section id="cast"><h2>人物介绍</h2><p>陈默：老师。</p><p>林岚：旅人。</p></section><p>其他章节正文</p>',
      },
    ]
    const result = await findCharacterIntroductions(
      new EpubSearchService(resources, []),
      resources,
      [
        {
          id: "cast",
          label: "人物介绍",
          href: "book.xhtml#cast",
          pageIndex: 0,
        },
      ],
    )
    expect(result).toHaveLength(1)
    expect(result[0].text).toContain("陈默：老师。\n林岚：旅人。")
    expect(result[0].text).not.toContain("其他章节正文")
  })

  it("closes its search session when reading fails instead of reporting no matches", async () => {
    const service = {
      start: vi.fn().mockResolvedValue({ id: "one" }),
      next: vi.fn().mockRejectedValue(new Error("read failure")),
      close: vi.fn().mockResolvedValue(undefined),
    }
    await expect(findCharacterIntroductions(service, [], [])).rejects.toThrow(
      "read failure",
    )
    expect(service.close).toHaveBeenCalledWith("one")
  })
})

describe("extractStoryPassages", () => {
  it("prioritizes the current chapter and collects up to three substantial story chapters", () => {
    const longText = (prefix: string) =>
      `${prefix}。${"林岚看着窗外的雨，轻声叹了口气。".repeat(12)}`
    const resources = [
      {
        href: "cover.xhtml",
        type: "application/xhtml+xml",
        html: "<p>封面</p>",
      },
      {
        href: "ch1.xhtml",
        type: "application/xhtml+xml",
        html: `<h1>第一章</h1><p>${longText("第一章")}</p>`,
      },
      {
        href: "ch2.xhtml",
        type: "application/xhtml+xml",
        html: `<h1>第二章</h1><p>${longText("第二章")}</p>`,
      },
      {
        href: "ch3.xhtml",
        type: "application/xhtml+xml",
        html: `<h1>第三章</h1><p>${longText("第三章")}</p>`,
      },
      {
        href: "ch4.xhtml",
        type: "application/xhtml+xml",
        html: `<h1>第四章</h1><p>${longText("第四章")}</p>`,
      },
    ]
    const toc = [
      { id: "c1", label: "第一章 初遇", href: "ch1.xhtml", pageIndex: 1 },
      { id: "c3", label: "第三章 重逢", href: "ch3.xhtml", pageIndex: 3 },
    ]

    const passages = extractStoryPassages(resources, toc, "ch3.xhtml")
    expect(passages).toHaveLength(3)
    expect(passages[0]!.locator.href).toBe("ch3.xhtml")
    expect(passages[0]!.title).toBe("第三章 重逢")
    expect(passages[1]!.locator.href).toBe("ch1.xhtml")
    expect(passages[1]!.title).toBe("第一章 初遇")
    expect(passages[2]!.locator.href).toBe("ch2.xhtml")
  })

  it("skips front matter, colophon, synopsis, author bio and cast directory to reach real story chapters", () => {
    const prose = (label: string) =>
      `${label}：${"尤里安坐在长板凳上回想着杨威利曾说的话，轻声叹气。".repeat(8)}`
    const resources = [
      {
        href: "Text/message.xhtml",
        type: "application/xhtml+xml",
        html: `<h1>制作信息</h1><p>${prose("轻之国度ePub工作组")}</p>`,
      },
      {
        href: "Text/Section001.xhtml",
        type: "application/xhtml+xml",
        html: `<h1>简 介</h1><p>${prose("内容简介")}</p>`,
      },
      {
        href: "Text/Section002.xhtml",
        type: "application/xhtml+xml",
        html: `<p>${prose("作者介绍")}</p>`,
      },
      {
        href: "Text/Section005.xhtml",
        type: "application/xhtml+xml",
        html: `<p>${prose("角色介绍")}</p>`,
      },
      {
        href: "Text/Section007.xhtml",
        type: "application/xhtml+xml",
        html: `<h1>第一章 在边境上</h1><p>${prose("第一章")}</p>`,
      },
      {
        href: "Text/Section008.xhtml",
        type: "application/xhtml+xml",
        html: `<p>${prose("这是在宇宙历八〇〇年八月")}</p>`,
      },
      {
        href: "Text/Section010.xhtml",
        type: "application/xhtml+xml",
        html: `<h1>第二章 夏末的蔷薇</h1><p>${prose("第二章")}</p>`,
      },
    ]
    const toc = [
      { id: "t1", label: "简介", href: "Text/Section001.xhtml", pageIndex: 1 },
      {
        id: "t2",
        label: "作者介绍",
        href: "Text/Section002.xhtml",
        pageIndex: 2,
      },
      {
        id: "t3",
        label: "角色介绍",
        href: "Text/Section005.xhtml",
        pageIndex: 3,
      },
      {
        id: "t4",
        label: "第一章 在边境上",
        href: "Text/Section007.xhtml",
        pageIndex: 4,
      },
      {
        id: "t5",
        label: "第二章 夏末的蔷薇",
        href: "Text/Section010.xhtml",
        pageIndex: 6,
      },
    ]

    const passages = extractStoryPassages(
      resources,
      toc,
      "Text/Section005.xhtml",
    )
    expect(passages.map((item) => item.locator.href)).toEqual([
      "Text/Section007.xhtml",
      "Text/Section008.xhtml",
      "Text/Section010.xhtml",
    ])
  })
})

describe("findBookCharacterPassages", () => {
  it("pre-selects character introductions while offering additional story chapters unchecked", async () => {
    const story = "林岚与陈默在站台相遇，低声交谈着雨夜的约定。".repeat(10)
    const resources = [
      {
        href: "cast.xhtml",
        type: "application/xhtml+xml",
        html: "<h1>角色介绍</h1><p>林岚：建筑设计师。</p>",
      },
      {
        href: "ch1.xhtml",
        type: "application/xhtml+xml",
        html: `<h1>第一章</h1><p>${story}</p>`,
      },
    ]
    const toc = [
      { id: "cast", label: "角色介绍", href: "cast.xhtml", pageIndex: 0 },
      { id: "c1", label: "第一章", href: "ch1.xhtml", pageIndex: 1 },
    ]
    const passages = await findBookCharacterPassages(
      new EpubSearchService(resources, []),
      resources,
      toc,
      "ch1.xhtml",
    )
    expect(passages).toHaveLength(2)
    expect(passages[0]).toMatchObject({
      title: "角色介绍",
      defaultSelected: true,
    })
    expect(passages[1]).toMatchObject({
      title: "第一章",
      defaultSelected: false,
    })
  })

  it("falls back to pre-selected story chapters when no introduction exists", async () => {
    const story = "林岚与陈默在站台相遇，低声交谈着雨夜的约定。".repeat(10)
    const resources = [
      {
        href: "ch1.xhtml",
        type: "application/xhtml+xml",
        html: `<h1>第一章</h1><p>${story}</p>`,
      },
    ]
    const toc = [{ id: "c1", label: "第一章", href: "ch1.xhtml", pageIndex: 0 }]
    const passages = await findBookCharacterPassages(
      new EpubSearchService(resources, []),
      resources,
      toc,
      "ch1.xhtml",
    )
    expect(passages).toHaveLength(1)
    expect(passages[0]).toMatchObject({
      title: "第一章",
      defaultSelected: true,
    })
  })
})

describe("extractBookStoryCorpus", () => {
  it("concatenates story chapters while excluding front-matter and cast directories", () => {
    const resources = [
      {
        href: "cover.xhtml",
        type: "application/xhtml+xml",
        html: "<p>鲁道夫封面</p>",
      },
      {
        href: "cast.xhtml",
        type: "application/xhtml+xml",
        html: "<h1>角色介绍</h1><p>鲁道夫·冯·高登巴姆：银河帝国初代皇帝。</p>",
      },
      {
        href: "ch1.xhtml",
        type: "application/xhtml+xml",
        html: "<h1>第一章</h1><p>莱因哈特望向星海。</p>",
      },
      {
        href: "ch2.xhtml",
        type: "application/xhtml+xml",
        html: "<h1>第二章</h1><p>杨威利喝了一口红茶。</p>",
      },
    ]
    const toc = [
      { id: "cast", label: "角色介绍", href: "cast.xhtml", pageIndex: 0 },
      { id: "c1", label: "第一章", href: "ch1.xhtml", pageIndex: 1 },
      { id: "c2", label: "第二章", href: "ch2.xhtml", pageIndex: 2 },
    ]
    const corpus = extractBookStoryCorpus(resources, toc)
    expect(corpus).toContain("莱因哈特望向星海")
    expect(corpus).toContain("杨威利喝了一口红茶")
    expect(corpus).not.toContain("鲁道夫")
  })
})
