import { describe, expect, it } from "vitest"
import {
  autoAssignCharacterVoices,
  classifyBookCharacters,
  countBookCharacterMentions,
  countCharacterListMentions,
  countCharacterMentions,
  defaultCandidateSelection,
  isStoryFrontMatter,
  narrationPlanLocator,
  narrationPlanIndex,
  narrationSpeechForText,
  narrationSpeechForEntry,
  narrationSourceKey,
  narrationCharacterColor,
  pickSupportingVoices,
  planNarrationWindows,
  type ReadingPlanEntry,
} from "../src/narration-plan"

describe("current reading-plan speech", () => {
  const selected = {
    id: "old:2:8",
    sourceKey: "paragraph",
    position: 0,
    characterId: "character",
    characterName: "Name",
    speech: {
      text: "你🙂好，再见",
      startUtf16: 2,
      endUtf16: 9,
      instructions: "old",
      voice: { profileId: "deleted", voiceId: "old" },
    },
  }
  const current = (start: number, end: number, text: string) => ({
    ...selected,
    id: `current:${start}:${end}`,
    speech: {
      text,
      startUtf16: start,
      endUtf16: end,
      instructions: "new",
      voice: { profileId: "current", voiceId: "new" },
    },
  })
  it("uses current voices and instructions across smaller provider chunks", () => {
    const speech = narrationSpeechForEntry(
      [
        current(0, 5, "开头你🙂"),
        current(5, 9, "好，再见"),
        current(9, 10, "。"),
      ],
      selected,
    )
    expect(speech).toEqual([
      { ...current(0, 5, "").speech, text: "你🙂", startUtf16: 0, endUtf16: 3 },
      {
        ...current(5, 9, "").speech,
        text: "好，再见",
        startUtf16: 3,
        endUtf16: 7,
      },
    ])
  })
  it("preserves the selected text when the current provider allows a larger chunk", () => {
    expect(
      narrationSpeechForEntry([current(0, 10, "开头你🙂好，再见。")], selected),
    ).toEqual([
      {
        ...current(0, 10, "").speech,
        text: selected.speech.text,
        startUtf16: 0,
        endUtf16: 7,
      },
    ])
  })
  it("never replays stale speech for a cleared, incomplete or changed source", () => {
    for (const entries of [
      [],
      [current(5, 9, "好，再见")],
      [current(2, 9, "你🙂好，再说")],
      [
        {
          ...current(2, 9, selected.speech.text),
          sourceKey: "other paragraph",
        },
      ],
    ])
      expect(() => narrationSpeechForEntry(entries, selected)).toThrow(
        "NARRATION_PLAN_INVALID",
      )
  })
})

describe("narration source identity", () => {
  const source = {
    href: "chapter.xhtml",
    type: "application/xhtml+xml",
    locations: {
      cssSelector: "#line",
      domRange: {
        start: { cssSelector: "#line", textNodeIndex: 0, charOffset: 5 },
      },
    },
    text: { before: "before", highlight: "你🙂说：你好！", after: "after" },
  }
  const entry: ReadingPlanEntry = {
    id: "one",
    sourceKey: JSON.stringify(source),
    position: 0,
    characterId: "character",
    characterName: "角色",
    speech: {
      startUtf16: 5,
      endUtf16: 8,
      text: "你好！",
      instructions: "温柔",
    },
  }
  it("refines the source quote while retaining its element and surrounding context", () => {
    expect(narrationPlanLocator(entry)).toEqual({
      ...source,
      locations: { cssSelector: "#line" },
      text: { before: "before你🙂说：", highlight: "你好！", after: "after" },
    })
    expect(
      narrationPlanLocator({ ...entry, sourceKey: "not a locator" }),
    ).toBeNull()
    expect(
      narrationPlanLocator({
        ...entry,
        speech: { ...entry.speech, text: "missing" },
      }),
    ).toBeNull()
  })
  it("keeps repeated text at different locations separate", () => {
    const reordered = {
      text: source.text,
      locations: source.locations,
      type: source.type,
      href: source.href,
    }
    expect(narrationSourceKey(source)).toBe(narrationSourceKey(reordered))
    expect(narrationSourceKey(source)).not.toBe(
      narrationSourceKey({ ...source, locations: { cssSelector: "#other" } }),
    )
    expect(narrationCharacterColor("stable-id")).toBe(
      narrationCharacterColor("stable-id"),
    )
  })
  it("maps normalized speech back to original whitespace and Unicode boundaries", () => {
    const locator = { ...source, text: { highlight: "你🙂　　说：你好！" } }
    const result = narrationPlanLocator({
      ...entry,
      sourceKey: JSON.stringify(locator),
      speech: { ...entry.speech, startUtf16: 3, endUtf16: 6, text: " 说：" },
    })
    expect(result?.text?.highlight).toBe("说：")
    expect(result?.text?.before).toBe("你🙂　　")
    expect(
      narrationPlanLocator({
        ...entry,
        sourceKey: JSON.stringify(locator),
        speech: {
          ...entry.speech,
          startUtf16: 0,
          endUtf16: 9,
          text: "你🙂 说：你好！",
        },
      }),
    ).toEqual(locator)
  })
})

it("positions the plan at the current block, including repeated quotes and a mid-paragraph viewport", () => {
  const entries: ReadingPlanEntry[] = [0, 1, 2].map((i) => ({
    id: String(i),
    sourceKey: JSON.stringify({
      href: "chapter.xhtml",
      type: "application/xhtml+xml",
      locations: { cssSelector: `#p${i}`, progression: i / 3 },
      text: { highlight: "同样一句。接着读。" },
    }),
    position: i / 3,
    characterId: "narrator",
    characterName: "旁白",
    speech: {
      text: "同样一句。接着读。",
      startUtf16: 0,
      endUtf16: 9,
      instructions: "",
    },
  }))
  expect(
    narrationPlanIndex(entries, {
      href: "chapter.xhtml",
      type: "application/xhtml+xml",
      locations: { cssSelector: "#p2" },
      text: { highlight: "接着读。" },
    }),
  ).toBe(2)
  expect(
    narrationPlanIndex(entries, {
      href: "chapter.xhtml",
      type: "application/xhtml+xml",
      locations: { progression: 0.4 },
    }),
  ).toBe(1)
  expect(
    narrationPlanIndex(entries, {
      href: "other.xhtml",
      type: "application/xhtml+xml",
    }),
  ).toBe(-1)
})

it("uses surrounding text for one-character viewport anchors with equivalent but differently serialized selectors", () => {
  const entries: ReadingPlanEntry[] = [
    "周走进教室。",
    "周反倒觉得自己受了她太多照顾。",
  ].map((text, index) => ({
    id: String(index),
    sourceKey: JSON.stringify({
      href: "chapter.xhtml",
      type: "application/xhtml+xml",
      locations: {
        cssSelector: `body > div:nth-of-type(1) > p:nth-of-type(${index + 1})`,
        progression: index / 10,
      },
      text: { highlight: text },
    }),
    position: index / 10,
    characterId: "narrator",
    characterName: "旁白",
    speech: { text, startUtf16: 0, endUtf16: text.length, instructions: "" },
  }))
  expect(
    narrationPlanIndex(entries, {
      href: "chapter.xhtml",
      type: "application/xhtml+xml",
      locations: {
        cssSelector: "html > body > div > p:nth-of-type(2)",
        progression: 0,
      },
      text: { highlight: "周", after: "反倒觉得自己受了她太多照顾。" },
    }),
  ).toBe(1)
})

it("reuses paragraph annotations at a mid-paragraph start without repeating or dropping text", () => {
  const speech = [
    { text: "旁白。她说：", startUtf16: 0, endUtf16: 6, voice: "narrator" },
    { text: "你好🙂。", startUtf16: 6, endUtf16: 11, voice: "person" },
  ]
  expect(narrationSpeechForText(speech, "她说：你好🙂。")).toEqual([
    { text: "她说：", startUtf16: 0, endUtf16: 3, voice: "narrator" },
    { text: "你好🙂。", startUtf16: 3, endUtf16: 8, voice: "person" },
  ])
  expect(narrationSpeechForText(speech, "你好🙂。")).toEqual([
    { text: "你好🙂。", startUtf16: 0, endUtf16: 5, voice: "person" },
  ])
  expect(() => narrationSpeechForText(speech, "missing")).toThrow(
    "NARRATION_PLAN_INVALID",
  )
})

describe("planNarrationWindows", () => {
  it("prioritizes an immediate startup window at startIndex followed by forward background windows", () => {
    const units = Array.from({ length: 12 }, (_, index) => ({
      id: `u${index}`,
      text: "x".repeat(100),
    }))
    const windows = planNarrationWindows(units, 4, {
      initialUnits: 3,
      initialChars: 250,
      backgroundUnits: 4,
      backgroundChars: 350,
    })
    // Initial window stops at 2 units (200 chars; 3rd would exceed 250)
    expect(windows.map((group) => group.map((u) => u.id))).toEqual([
      ["u4", "u5"],
      ["u6", "u7", "u8"],
      ["u9", "u10", "u11"],
    ])
  })

  it("always includes at least one unit even if a single unit exceeds the char budget", () => {
    const units = [
      { id: "huge", text: "a".repeat(4000) },
      { id: "next", text: "b".repeat(50) },
    ]
    const windows = planNarrationWindows(units, 0, {
      initialUnits: 5,
      initialChars: 500,
      backgroundUnits: 5,
      backgroundChars: 500,
    })
    expect(windows.map((group) => group.map((u) => u.id))).toEqual([
      ["huge"],
      ["next"],
    ])
  })

  it("handles empty inputs and clamps out-of-range start indexes", () => {
    expect(planNarrationWindows([], 0)).toEqual([])
    const units = [{ id: "only", text: "hi" }]
    expect(planNarrationWindows(units, -3)).toEqual([units])
    expect(planNarrationWindows(units, 99)).toEqual([units])
  })
})

describe("autoAssignCharacterVoices", () => {
  type Voice = { engine: "provider"; profileId: string; voiceId: string }
  const makeVoice = (voiceId: string): Voice => ({
    engine: "provider",
    profileId: "p1",
    voiceId,
  })
  const voiceKey = (voice: Voice) => `${voice.profileId}:${voice.voiceId}`

  it("assigns distinct voices to unvoiced roles while preserving narrator and existing voices", () => {
    const characters = [
      {
        id: "narrator",
        name: "旁白",
        description: "",
        voice: null as Voice | null,
      },
      {
        id: "c1",
        name: "林黛玉",
        description: "少女，体弱多病",
        voice: null as Voice | null,
      },
      {
        id: "c2",
        name: "贾宝玉",
        description: "少年，温润",
        voice: null as Voice | null,
      },
      {
        id: "c3",
        name: "王熙凤",
        description: "泼辣少妇",
        voice: makeVoice("v-existing"),
      },
    ]
    const candidates = [
      {
        key: "p1:v-narrator",
        voice: makeVoice("v-narrator"),
        name: "旁白音色",
      },
      {
        key: "p1:v-male",
        voice: makeVoice("v-male"),
        name: "青年男声",
        gender: "male",
      },
      {
        key: "p1:v-female",
        voice: makeVoice("v-female"),
        name: "温柔女声",
        gender: "female",
      },
      {
        key: "p1:v-existing",
        voice: makeVoice("v-existing"),
        name: "御姐女声",
        gender: "female",
      },
    ]

    const result = autoAssignCharacterVoices(characters, candidates, {
      narratorVoiceKey: "p1:v-narrator",
      getVoiceKey: (voice) => (voice ? voiceKey(voice) : null),
    })

    expect(result.assignedCount).toBe(2)
    expect(result.characters[0]!.voice).toBeNull()
    expect(result.characters[1]!.voice).toEqual(makeVoice("v-female"))
    expect(result.characters[2]!.voice).toEqual(makeVoice("v-male"))
    expect(result.characters[3]!.voice).toEqual(makeVoice("v-existing"))
  })

  it("distributes voices round-robin when gender hints are absent and falls back to narrator voice only when no other exists", () => {
    const characters = [
      {
        id: "c1",
        name: "甲",
        description: "旅人",
        voice: undefined as Voice | undefined,
      },
      {
        id: "c2",
        name: "乙",
        description: "商人",
        voice: undefined as Voice | undefined,
      },
      {
        id: "c3",
        name: "丙",
        description: "守卫",
        voice: undefined as Voice | undefined,
      },
    ]
    const twoVoices = [
      { key: "p1:narrator", voice: makeVoice("narrator") },
      { key: "p1:a", voice: makeVoice("a") },
      { key: "p1:b", voice: makeVoice("b") },
    ]
    const spread = autoAssignCharacterVoices(characters, twoVoices, {
      narratorVoiceKey: "p1:narrator",
      getVoiceKey: (voice) => (voice ? voiceKey(voice) : null),
    })
    expect(spread.assignedCount).toBe(3)
    expect(spread.characters.map((c) => c.voice?.voiceId)).toEqual([
      "a",
      "b",
      "a",
    ])

    const singleOnly = autoAssignCharacterVoices(
      [{ id: "c1", name: "甲", description: "", voice: null as Voice | null }],
      [{ key: "p1:narrator", voice: makeVoice("narrator") }],
      { narratorVoiceKey: "p1:narrator" },
    )
    expect(singleOnly.assignedCount).toBe(1)
    expect(singleOnly.characters[0]!.voice).toEqual(makeVoice("narrator"))
  })

  it("returns unchanged roster when no candidate voices are available", () => {
    const characters = [{ id: "c1", name: "甲", description: "", voice: null }]
    const result = autoAssignCharacterVoices(characters, [])
    expect(result.assignedCount).toBe(0)
    expect(result.characters).toEqual(characters)
  })
})

describe("isStoryFrontMatter", () => {
  it("recognizes metadata, synopsis, author bio, colophon and cast directory sections", () => {
    expect(isStoryFrontMatter({ href: "Text/message.xhtml" })).toBe(true)
    expect(
      isStoryFrontMatter({ href: "Text/Section001.xhtml", title: "简介" }),
    ).toBe(true)
    expect(
      isStoryFrontMatter({ href: "Text/Section001.xhtml", heading: "简 介" }),
    ).toBe(true)
    expect(
      isStoryFrontMatter({ href: "Text/Section002.xhtml", title: "作者介绍" }),
    ).toBe(true)
    expect(
      isStoryFrontMatter({ href: "Text/Section005.xhtml", title: "角色介绍" }),
    ).toBe(true)
    expect(isStoryFrontMatter({ title: "Table of Contents" })).toBe(true)
  })

  it("does not misclassify narrative story chapters", () => {
    expect(
      isStoryFrontMatter({
        href: "Text/Section007.xhtml",
        title: "第一章 在边境上",
      }),
    ).toBe(false)
    expect(
      isStoryFrontMatter({
        href: "Text/Section008.xhtml",
        heading: "这是在宇宙历八〇〇年八月，伊谢尔伦共和政府成立三天后的事情。",
      }),
    ).toBe(false)
    expect(
      isStoryFrontMatter({
        href: "Text/ch01.xhtml",
        title: "Chapter 1: A Forecast of Rain",
      }),
    ).toBe(false)
  })
})

describe("book character presence, tiering, and supporting voice pool", () => {
  it("counts full names, given-name segments, and nicknames without double counting", () => {
    const text =
      "莱因哈特·冯·罗严克拉姆望向星海。莱因哈特低声命令，金发小子并未动摇。尤里安·敏兹走进大厅，尤里安敬礼。"
    expect(
      countCharacterMentions(
        { name: "莱因哈特·冯·罗严克拉姆", nicknames: ["金发小子"] },
        text,
      ),
    ).toBe(3)
    expect(
      countCharacterMentions({ name: "尤里安·敏兹", nicknames: [] }, text),
    ).toBe(2)
    expect(
      countCharacterMentions(
        { name: "鲁道夫·冯·高登巴姆", nicknames: [] },
        text,
      ),
    ).toBe(0)
  })

  it("classifies roster into main, minor, and absent while keeping voiced roles in main", () => {
    const characters = [
      { id: "narrator", name: "旁白", voice: null },
      { id: "c-absent", name: "鲁道夫", voice: null },
      { id: "c-minor", name: "安斯巴哈", voice: null },
      { id: "c-main", name: "莱因哈特", voice: null },
      { id: "c-voiced-absent", name: "杨威利", voice: { voiceId: "v1" } },
    ]
    const text = `${"莱因哈特说话。".repeat(6)}安斯巴哈出现一次。`
    const counts = countBookCharacterMentions(characters, text)
    const groups = classifyBookCharacters(characters, counts)
    expect(groups.narrator?.id).toBe("narrator")
    expect(groups.main.map((c) => c.id)).toEqual(["c-main", "c-voiced-absent"])
    expect(groups.minor.map((c) => c.id)).toEqual(["c-minor"])
    expect(groups.absent.map((c) => c.id)).toEqual(["c-absent"])
  })

  it("assigns voices only to eligible main characters and picks distinct supporting pool voices", () => {
    type Voice = { voiceId: string }
    const candidates = [
      { key: "n", voice: { voiceId: "n" }, name: "旁白" },
      { key: "m1", voice: { voiceId: "m1" }, name: "男1", gender: "male" },
      { key: "m2", voice: { voiceId: "m2" }, name: "男2", gender: "male" },
      { key: "f1", voice: { voiceId: "f1" }, name: "女1", gender: "female" },
      { key: "f2", voice: { voiceId: "f2" }, name: "女2", gender: "female" },
    ]
    const roster = [
      {
        id: "narrator",
        name: "旁白",
        description: "",
        voice: null as Voice | null,
      },
      {
        id: "main-m",
        name: "莱因哈特",
        description: "男性",
        voice: null as Voice | null,
      },
      {
        id: "minor-m",
        name: "士兵",
        description: "男性",
        voice: null as Voice | null,
      },
      {
        id: "absent-f",
        name: "安妮罗洁",
        description: "女性",
        voice: null as Voice | null,
      },
    ]
    const assigned = autoAssignCharacterVoices(roster, candidates, {
      narratorVoiceKey: "n",
      eligibleIds: new Set(["main-m"]),
      getVoiceKey: (v) => v?.voiceId ?? null,
    })
    expect(assigned.assignedCount).toBe(1)
    expect(assigned.characters[1]!.voice).toEqual({ voiceId: "m1" })
    expect(assigned.characters[2]!.voice).toBeNull()
    expect(assigned.characters[3]!.voice).toBeNull()

    const supporting = pickSupportingVoices(candidates, {
      narratorVoiceKey: "n",
      usedVoiceKeys: new Set(["m1"]),
    })
    expect(supporting.changed).toBe(true)
    expect(supporting.male).toEqual({ voiceId: "m2" })
    expect(supporting.female).toEqual({ voiceId: "f1" })
  })

  it("pre-selects only newly discovered candidates that appear in the book corpus", () => {
    const candidates = [
      { id: "", name: "莱因哈特·冯·罗严克拉姆", nicknames: [] },
      { id: "", name: "鲁道夫·冯·高登巴姆", nicknames: [] },
      { id: "existing-1", name: "杨威利", nicknames: [] },
    ]
    const counts = countCharacterListMentions(
      candidates,
      "莱因哈特与杨威利在星海对峙。",
    )
    expect(counts).toEqual([1, 0, 1])
    expect([...defaultCandidateSelection(candidates, counts)]).toEqual([0])
    // Falls back to selecting all new candidates when none appear in corpus.
    expect([...defaultCandidateSelection(candidates, [0, 0, 0])]).toEqual([
      0, 1,
    ])
  })

  it("matches unique surnames and CJK transliteration variants while excluding shared segments", () => {
    const roster = [
      { id: "julian", name: "尤利安·敏兹", nicknames: [] },
      { id: "lutz", name: "卡内连‧鲁兹", nicknames: [] },
      { id: "hilde", name: "希尔格尔·冯·玛林道夫", nicknames: ["希尔达"] },
      { id: "anne", name: "安妮罗洁", nicknames: [] },
      { id: "boris", name: "波利斯·高尼夫", nicknames: [] },
      { id: "ivan", name: "伊万·高尼夫", nicknames: [] },
    ]
    const prose =
      "尤里安·敏兹看着星海，尤里安轻声叹气。鲁兹站在舰桥上。希尔德向安妮罗杰致意。波利斯·高尼夫抵达港口。"
    const counts = countBookCharacterMentions(roster, prose)
    // 尤里安·敏兹 (1) + 尤里安 (1) = 2 (no double-counting full name + segment)
    expect(counts.get("julian")).toBe(2)
    // Unique surname 鲁兹 matched even though given name 卡内连 never appears
    expect(counts.get("lutz")).toBe(1)
    // Nickname transliteration 希尔达 -> 希尔德 matched
    expect(counts.get("hilde")).toBe(1)
    // Transliteration 安妮罗洁 -> 安妮罗杰 matched
    expect(counts.get("anne")).toBe(1)
    // Shared surname 高尼夫 is NOT credited to absent relative 伊万·高尼夫
    expect(counts.get("boris")).toBe(1)
    expect(counts.get("ivan")).toBe(0)
    // Standalone 3-char transliterated name also works without surname
    expect(countCharacterMentions({ name: "尤利安" }, prose)).toBe(2)
  })
})
