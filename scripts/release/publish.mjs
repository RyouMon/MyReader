import assert from "node:assert/strict"
import { appendFileSync } from "node:fs"
import { join } from "node:path"
import { api, download } from "../gitea.mjs"
import { digest } from "./candidate.mjs"
import { getStatus } from "./gitea.mjs"
import { draft, findRelease, remoteAssets } from "./verify-upload.mjs"

const { MERGE_SHA, HEAD_SHA, CANDIDATE, EXPECTED, TAG } = process.env
const context = "Release TestFlight"
const ipa = join(process.env.RUNNER_TEMP, "MyReader.ipa")
switch (process.argv[2]) {
  case "prepare": {
    const previous = await getStatus(MERGE_SHA, context)
    if (previous?.status === "success" && previous.description === EXPECTED) {
      appendFileSync(process.env.GITHUB_OUTPUT, "submitted=true\n")
      break
    }
    const candidate = await draft(CANDIDATE, HEAD_SHA)
    const files = candidate.assets.filter((a) => a.name.endsWith(".ipa"))
    assert.equal(files.length, 1)
    await download(files[0].browser_download_url, ipa)
    assert.equal(digest(ipa), EXPECTED, "IPA differs from verified candidate")
    break
  }
  case "submitted":
    assert.equal(digest(ipa), EXPECTED)
    await api(`statuses/${MERGE_SHA}`, "POST", {
      context,
      state: "success",
      description: EXPECTED,
    })
    break
  case "publish": {
    const release = await findRelease(TAG)
    assert.equal(release.target_commitish, MERGE_SHA)
    assert.deepEqual(
      await remoteAssets(release),
      JSON.parse(EXPECTED),
      "Staged release changed",
    )
    if (release.draft)
      await api(`releases/${release.id}`, "PATCH", { draft: false })
    const published = await api(`releases/tags/${TAG}`)
    assert.equal(published.id, release.id)
    assert.equal(published.draft, false)
    assert.equal(
      (await api(`git/commits/${TAG}`)).sha,
      MERGE_SHA,
      "Unexpected version tag",
    )
    const candidate = await findRelease(CANDIDATE)
    if (candidate?.draft && candidate.target_commitish === HEAD_SHA)
      await api(`releases/${candidate.id}`, "DELETE")
    break
  }
  default:
    throw new Error("Expected prepare, submitted or publish")
}
