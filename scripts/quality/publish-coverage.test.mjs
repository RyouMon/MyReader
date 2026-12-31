import assert from "node:assert/strict"
import test from "node:test"
import { repository } from "../gitea.mjs"
import { coverageReport, publishCoverage } from "./publish-coverage.mjs"

const summary = {
  js: { lines: 100000, hits: 79999, changed: 100000, covered: 79999 },
  rust: { lines: 240, hits: 200, changed: 211, covered: 197 },
  android: { lines: 12, hits: 10, changed: 10, covered: 8 },
  swift: { lines: 20, hits: 15, changed: 0, covered: 0 },
}

test("Gitea reports use the exact gate counts even if a failing result rounds to 80%", () => {
  const body = coverageReport(
    summary,
    { swift: { lines: 20, hits: 16 } },
    "abc",
    13,
  )
  assert.match(body, /80\.00% \(79999\/100000\) < target 80%/)
  assert.match(body, /93\.36% \(197\/211\) >= target 80%/)
  assert.match(body, /80\.00% \(8\/10\) >= target 80%/)
  assert.match(body, /N\/A — no measured executable changes/)
  assert.match(body, /No base report/)
  assert.match(body, /-5.00 pp vs main/)
  assert.match(body, /block merging/)
})

test("partial reports show skipped languages and require the active summary", () => {
  const active = new Set(["js"])
  const body = coverageReport({ js: summary.js }, {}, "abc", 13, active)
  assert.equal(body.match(/Not required by this change \| Not run/g).length, 3)
  assert.throws(
    () => coverageReport({}, {}, "abc", 13, active),
    /summary missing: js/,
  )
})

test("a package subset cannot be compared with an unrelated main baseline", () => {
  const active = new Set(["js"])
  const counts = { ...summary.js, scope: "JS / TS · my-reader" }
  const body = coverageReport(
    { js: counts },
    { js: { ...counts, scope: "JS / TS · my-reader-mobile" } },
    "abc",
    13,
    active,
  )
  assert.match(body, /JS \/ TS · my-reader \| .*No base report/)
  assert.doesNotMatch(body, /pp vs main/)
})

function fixture() {
  const writes = []
  const comments = [
    {
      id: 1,
      user: { login: "someone" },
      body: "<!-- myreader-coverage-report -->",
    },
  ]
  const args = {
    pr: { number: 4, head: { repo: { full_name: repository } } },
    sha: "abc",
    runId: 13,
    summary,
  }
  const client = {
    artifactId: async (run, name) => {
      assert.equal(run, 13)
      assert.equal(name, "normalized-coverage-reports")
      return 42
    },
    storedSummary: async (id) => {
      assert.equal(id, 42)
      return summary
    },
    mainBaseline: async () => ({}),
    list: async () => comments,
    api: async (...args) => writes.push(args),
  }
  return { args, client, writes, comments }
}

test("Gitea updates one bot comment and leaves users' comments intact", async () => {
  const { args, client, writes, comments } = fixture()
  await publishCoverage(args, client)
  assert.deepEqual(writes[0].slice(0, 2), ["issues/4/comments", "POST"])
  comments.push({
    id: 2,
    user: { login: "gitea-actions" },
    body: writes[0][2].body,
  })
  await publishCoverage(args, client)
  assert.deepEqual(writes[1].slice(0, 2), ["issues/comments/2", "PATCH"])
})

test("a missing or stale Gitea report blocks publication", async () => {
  const { args, client, writes } = fixture()
  client.storedSummary = async () => ({ js: summary.js })
  await assert.rejects(publishCoverage(args, client), /Stored coverage differs/)
  client.artifactId = async () => {
    throw new Error("artifact missing")
  }
  await assert.rejects(publishCoverage(args, client), /artifact missing/)
  assert.equal(writes.length, 0)
})

test("fork reports require no privileged Actions or PR API access", async () => {
  const { args } = fixture()
  args.pr.head.repo.full_name = "fork/MyReader"
  await publishCoverage(args, {})
  await assert.rejects(
    publishCoverage({ ...args, summary: {} }, {}),
    /summary missing/,
  )
})
