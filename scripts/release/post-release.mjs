import assert from "node:assert/strict"
import { mkdirSync, readFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { setTimeout as delay } from "node:timers/promises"
import { fileURLToPath } from "node:url"
import { api, download, list, repoUrl } from "../gitea.mjs"
import { digest, releaseFiles } from "./candidate.mjs"
import { git, runJobs } from "./gitea.mjs"

const hosts = ["macmini", "workpc"]

export async function published(tag, sha, request = api) {
  assert.match(tag, /^v\d+\.\d+\.\d+$/)
  assert.match(sha, /^[a-f0-9]{40}$/)
  const release = await request(`releases/tags/${tag}`)
  assert.equal(release.tag_name, tag)
  assert.equal(release.draft, false)
  assert.equal(release.target_commitish, sha)
  assert.equal((await request(`git/commits/${tag}`)).sha, sha)
  return release
}

// Both reporters run on the single-slot mbpm5m runner. Keep triage, including
// the decision to close an issue, with the reviewer.
export async function warn({ tag, sha, run, reason }, client = { api, list }) {
  const marker = `<!-- myreader-post-release:${tag} -->`
  const title = `[E2E] ${tag} 发布后检查警告`
  const detail = `${reason}。提交 \`${sha}\`，[运行日志及报告](${repoUrl}/actions/runs/${run})。请排查原因并决定是否修复。`
  const issues = await client.list("issues?state=all&type=issues")
  const existing = issues.find(
    (i) => i.body?.startsWith(marker) && i.user?.login === "gitea-actions",
  )
  if (!existing) {
    return client.api("issues", "POST", {
      title,
      body: marker + "\n\n" + detail,
    })
  }
  if (existing.body.includes(detail)) return
  const path = `issues/${existing.number}/comments`
  if (!(await client.list(path)).some((c) => c.body === detail))
    await client.api(path, "POST", { body: detail })
}

export async function dispatch(context, request = api, report = warn) {
  const { tag, sha } = context
  await published(tag, sha, request)
  const failed = []
  for (const host of hosts) {
    try {
      await request("actions/workflows/post-release.yml/dispatches", "POST", {
        ref: "refs/tags/" + tag,
        inputs: { host },
      })
    } catch (error) {
      console.error(error.message)
      failed.push(host)
    }
  }
  if (failed.length)
    await report({ ...context, reason: failed.join("、") + " 未能调度 E2E" })
}

// An offline runner cannot start its own timeout. Each dispatch owns exactly
// one host, so cancelling a still-unassigned run cannot cancel its sibling.
export async function skipUnavailable(
  run,
  jobs = runJobs,
  request = api,
  wait = delay,
) {
  for (let attempt = 0; attempt <= 18; attempt++) {
    const suite = (await jobs(run)).find((j) => j.name === "Release suites")
    if (
      suite?.runner_name ||
      suite?.conclusion ||
      suite?.status === "in_progress"
    )
      return
    if (attempt === 18) {
      assert.equal(suite?.status, "queued", "Unexpected E2E queue state")
      console.log("Dedicated runner unavailable. Skipping this host.")
      await request(`actions/runs/${run}/force-cancel`, "POST")
      return
    }
    await wait(5000)
  }
}

export async function androidArtifact(
  release,
  tag,
  dest,
  fetchAsset = download,
) {
  const { checksum } = releaseFiles(tag.slice(1))
  const apk = checksum.slice(0, -7)
  mkdirSync(dest, { recursive: true })
  for (const name of [checksum, apk]) {
    const assets = release.assets.filter((a) => a.name === name)
    assert.equal(assets.length, 1, "Missing or duplicate " + name)
    await fetchAsset(assets[0].browser_download_url, join(dest, name))
  }
  assert.equal(
    readFileSync(join(dest, checksum), "utf8").trim(),
    digest(join(dest, apk)) + "  " + apk,
  )
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const {
    TAG,
    MERGE_SHA,
    GITHUB_RUN_ID: run,
    GITHUB_REF,
    GITHUB_SHA: sha,
    HOST,
  } = process.env
  assert.match(run, /^[1-9]\d*$/)
  const command = process.argv[2]
  if (command === "dispatch") {
    await dispatch({ tag: TAG, sha: MERGE_SHA, run })
  } else {
    assert.ok(hosts.includes(HOST))
    assert.match(GITHUB_REF, /^refs\/tags\/v\d+\.\d+\.\d+$/)
    const tag = GITHUB_REF.slice("refs/tags/".length)
    if (command === "watch") await skipUnavailable(run)
    else {
      assert.equal(git("rev-parse", "HEAD"), sha)
      const release = await published(tag, sha)
      if (command === "apk")
        await androidArtifact(
          release,
          tag,
          join(process.env.RUNNER_TEMP, "mobile", "assets"),
        )
      else if (command === "warn") {
        const job = (await runJobs(run)).find(
          (j) => j.name === "Release suites",
        )
        const steps =
          job?.steps
            ?.filter((s) => s.conclusion === "failure")
            .map((s) => s.name) ?? []
        await warn({
          tag,
          sha,
          run,
          reason:
            HOST +
            " 检查失败" +
            (steps.length ? "（" + steps.join("、") + "）" : ""),
        })
      } else assert.equal(command, "verify")
    }
  }
}
