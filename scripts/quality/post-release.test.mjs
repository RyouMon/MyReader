import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import {
  androidArtifact,
  dispatch,
  published,
  skipUnavailable,
  warn,
} from "../release/post-release.mjs"

const tag = "v1.2.3"
const sha = "1".repeat(40)
const context = { tag, sha, run: "90" }
const release = { tag_name: tag, draft: false, target_commitish: sha }

test("E2E dispatch requires the actual published tag at the verified merge commit", async () => {
  for (const mismatch of [
    { draft: true },
    { target_commitish: "other" },
    { tag_name: "v1.2.4" },
  ]) {
    await assert.rejects(
      published(tag, sha, async () => ({ ...release, ...mismatch })),
    )
  }
  await assert.rejects(
    published(tag, sha, async (path) =>
      path.startsWith("git/") ? { sha: "other" } : release,
    ),
  )
  await assert.rejects(published("main", sha, async () => release))
  const requests = []
  const reports = []
  await dispatch(
    context,
    async (path, method, body) => {
      if (path === "releases/tags/" + tag) return release
      if (path === "git/commits/" + tag) return { sha }
      requests.push([path, method, body])
      if (body.inputs.host === "macmini")
        throw new Error("simulated dispatch failure")
    },
    async (report) => reports.push(report),
  )
  assert.deepEqual(
    requests,
    ["macmini", "workpc"].map((host) => [
      "actions/workflows/post-release.yml/dispatches",
      "POST",
      { ref: "refs/tags/" + tag, inputs: { host } },
    ]),
  )
  assert.equal(reports.length, 1)
  assert.match(reports[0].reason, /macmini/)
  assert.doesNotMatch(reports[0].reason, /workpc/)
})

test("an unavailable host cancels only its own unassigned run, never a busy or completed suite", async () => {
  const writes = []
  const queued = { name: "Release suites", status: "queued" }
  const check = async (state) => {
    let probes = 0
    await skipUnavailable(
      "90",
      async () => [probes++ === 0 ? queued : { ...queued, ...state }],
      async (...args) => writes.push(args),
      async () => {},
    )
    return probes
  }
  await check({ runner_name: "macmini" })
  await check({ status: "in_progress" })
  await check({ status: "completed", conclusion: "failure" })
  assert.deepEqual(writes, [])
  assert.ok((await check({})) > 1)
  assert.deepEqual(writes, [["actions/runs/90/force-cancel", "POST"]])
})

test("one issue per version preserves reporter identity, follow-ups and manual closure", async () => {
  const issues = [
    {
      number: 7,
      body: "<!-- myreader-post-release:v1.2.3 -->",
      user: { login: "someone" },
    },
  ]
  const comments = []
  const client = {
    list: async (path) => (path.startsWith("issues?") ? issues : comments),
    api: async (path, method, body) => {
      assert.equal(method, "POST")
      if (path === "issues")
        issues.push({ ...body, number: 8, user: { login: "gitea-actions" } })
      else {
        assert.equal(path, "issues/8/comments")
        comments.push(body)
      }
    },
  }
  const mac = { ...context, reason: "macmini failed" }
  await warn(mac, client)
  issues[1].state = "closed"
  await warn(mac, client)
  const pc = { ...context, run: "91", reason: "workpc failed" }
  await warn(pc, client)
  await warn(pc, client)
  assert.equal(issues.length, 2)
  assert.equal(issues[1].state, "closed")
  assert.match(issues[1].body, /macmini.*actions\/runs\/90/)
  assert.equal(comments.length, 1)
  assert.match(comments[0].body, /workpc.*actions\/runs\/91/)
})

test("Maestro consumes only the exact published APK and its matching checksum", async (t) => {
  const dest = mkdtempSync(join(tmpdir(), "myreader-apk-"))
  t.after(() => rmSync(dest, { recursive: true, force: true }))
  const name = "MyReader-1.2.3-android.apk"
  const hash = createHash("sha256").update("signed").digest("hex")
  const assets = [name, name + ".sha256"].map((name) => ({
    name,
    browser_download_url: name,
  }))
  const fetch = (bytes) => async (url, file) =>
    writeFileSync(file, url === name ? bytes : hash + "  " + name + "\n")
  await androidArtifact({ assets }, tag, dest, fetch("signed"))
  await assert.rejects(
    androidArtifact({ assets }, tag, dest, fetch("other build")),
  )
  await assert.rejects(
    androidArtifact(
      { assets: [...assets, assets[0]] },
      tag,
      dest,
      fetch("signed"),
    ),
    /duplicate/,
  )
})
