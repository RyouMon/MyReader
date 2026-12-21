import assert from "node:assert/strict"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import { verifyUploadedRelease } from "../release/verify-upload.mjs"
import { request, server } from "../gitea.mjs"

test("Gitea drafts require exact uploaded names, sizes and downloaded bytes", async (t) => {
  const directory = mkdtempSync(join(tmpdir(), "myreader-upload-"))
  t.after(() => rmSync(directory, { recursive: true, force: true }))
  writeFileSync(join(directory, "app.apk"), "tested")
  const asset = {
    name: "app.apk",
    size: 6,
    browser_download_url: server + "/attachments/1",
  }
  const release = { draft: true, tag_name: "v1.0.0", assets: [asset] }
  const verify = (changes = {}, bytes = "tested") =>
    verifyUploadedRelease(
      directory,
      { ...release, ...changes },
      "v1.0.0",
      async (url) => {
        assert.equal(url, asset.browser_download_url)
        return new Response(bytes)
      },
    )
  await verify()
  await assert.rejects(verify({}, "spoof!"), /Uploaded assets differ/)
  await assert.rejects(verify({}, "test"), /Incomplete/)
  await assert.rejects(verify({ assets: [] }), /Uploaded assets differ/)
  await assert.rejects(
    verify({ assets: [asset, { ...asset, name: "old.apk" }] }),
    /Uploaded assets differ/,
  )
  await assert.rejects(verify({ draft: false }), /draft/)
  await assert.rejects(verify({ tag_name: "v1.0.1" }), /draft/)
})

test("attachment URLs cannot send the repository credential to a different host", async () => {
  await assert.rejects(
    request("https://example.invalid/attachment"),
    /Unexpected Gitea download host/,
  )
})
