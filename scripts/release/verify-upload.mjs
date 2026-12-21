import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { openAsBlob, readdirSync, statSync } from "node:fs"
import { basename, join } from "node:path"
import { api, download, list, request } from "../gitea.mjs"
import { digest } from "./candidate.mjs"

export async function findRelease(tag) {
  const releases = await list(`releases?tag_filter=${encodeURIComponent(tag)}`)
  return releases.find((r) => r.tag_name === tag)
}

export async function draft(tag, commit) {
  const release = await findRelease(tag)
  assert.ok(
    release?.draft && release.target_commitish === commit,
    "Expected the matching Gitea draft and commit",
  )
  return release
}

export async function uploadDraft(directory, tag, commit, name, body) {
  let release = await findRelease(tag)
  if (!release)
    release = await api("releases", "POST", {
      draft: true,
      tag_name: tag,
      target_commitish: commit,
      name,
      body,
    })
  assert.ok(
    release.draft && release.target_commitish === commit,
    "Cannot replace a published or mismatched release",
  )
  const path = `releases/${release.id}/assets`
  for (const file of readdirSync(directory)) {
    const old = release.assets.find((a) => a.name === file)
    if (old) await api(`${path}/${old.id}`, "DELETE")
    const form = new FormData()
    form.set("attachment", await openAsBlob(join(directory, file)), file)
    await api(`${path}?name=${encodeURIComponent(file)}`, "POST", form)
  }
  return verifyUploadedRelease(directory, await draft(tag, commit), tag)
}

// Gitea returns attachment sizes but no digest. Hash the actual response bytes.
export async function remoteAssets(release, read = request) {
  const result = []
  for (const asset of release.assets) {
    assert.ok(
      asset.size > 0 && asset.name === basename(asset.name),
      "Invalid Gitea asset",
    )
    const response = await read(asset.browser_download_url)
    const hash = createHash("sha256")
    let size = 0
    for await (const chunk of response.body) {
      hash.update(chunk)
      size += chunk.length
    }
    assert.equal(size, asset.size, `Incomplete download: ${asset.name}`)
    result.push({ name: asset.name, size, digest: hash.digest("hex") })
  }
  return result.sort((a, b) => a.name.localeCompare(b.name))
}

export async function verifyUploadedRelease(
  directory,
  release,
  tag,
  read = request,
) {
  assert.ok(
    release.draft && release.tag_name === tag,
    "Expected matching draft",
  )
  const expected = readdirSync(directory)
    .sort((a, b) => a.localeCompare(b))
    .map((name) => {
      const file = join(directory, name)
      return { name, size: statSync(file).size, digest: digest(file) }
    })
  assert.ok(expected.length, "Missing release assets")
  assert.deepEqual(
    await remoteAssets(release, read),
    expected,
    "Uploaded assets differ from the validated candidate",
  )
  return expected
}

export async function downloadCandidate(release, dir) {
  for (const { name, browser_download_url, size } of release.assets) {
    assert.ok(
      /^[\w.-]+$/.test(name) && name !== "." && name !== ".." && size > 0,
      "Invalid candidate file",
    )
    const file = join(dir, name)
    await download(browser_download_url, file)
    assert.equal(statSync(file).size, size)
  }
}
