import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { mkdirSync, rmSync } from "node:fs"
import { join } from "node:path"
import { setTimeout as delay } from "node:timers/promises"
import { api, artifactId, download, list, repoUrl } from "../gitea.mjs"

export const statusContext = "Release local artifacts"
export const git = (...args) =>
  execFileSync("git", args, { encoding: "utf8" }).trim()

export async function openPR(number, expectedHead) {
  const pr = await api(`pulls/${number}`)
  assert.equal(pr.state, "open", "Release PR is no longer open")
  if (expectedHead)
    assert.equal(
      pr.head.sha,
      expectedHead,
      "Release PR changed. Run again for the new head",
    )
  return pr
}

export async function getStatus(commit, context) {
  const statuses = await list(`commits/${commit}/status`, "statuses")
  return statuses.find((s) => s.context === context)
}

export function setStatus(identity, state, description) {
  return api(`statuses/${identity.commit}`, "POST", {
    state,
    context: statusContext,
    description,
    target_url: `${repoUrl}/pulls/${identity.pr}`,
  })
}

export function isPRRun(run, identity, workflow) {
  // Gitea scopes the run endpoint to the repository. Its head_repository
  // can be null, so also require the PR's ref and the exact head commit.
  return (
    run?.event === "pull_request" &&
    run.head_sha === identity.commit &&
    (!run.head_repository ||
      run.head_repository.full_name === identity.repository) &&
    run.path === `${workflow}.yml@refs/pull/${identity.pr}/head`
  )
}

export function isCandidateRun(run, identity) {
  return (
    isPRRun(run, identity, "release") &&
    run.display_title === `Candidate PR #${identity.pr} at ${identity.commit}`
  )
}

export async function prRuns(workflow, identity) {
  const runs = await list(
    `actions/workflows/${workflow}.yml/runs?event=pull_request&head_sha=${identity.commit}`,
    "workflow_runs",
  )
  return runs.filter((run) => isPRRun(run, identity, workflow))
}

export const runJobs = (id) => list(`actions/runs/${id}/jobs`, "jobs")

export async function windowsArtifact(runId, dir) {
  const id = await artifactId(runId, "MyReader-Windows-x64")
  mkdirSync(dir, { recursive: true })
  const zip = join(dir, "windows.zip")
  try {
    await download(`actions/artifacts/${id}/zip`, zip)
    const files = execFileSync("unzip", ["-Z1", zip], { encoding: "utf8" })
      .trim()
      .split("\n")
    assert.ok(
      files.length === 3 &&
        files.every((f) =>
          /^(?:commit\.txt|MyReader_[\w.-]+\.(?:exe|msi))$/.test(f),
        ),
      "Unexpected installer archive",
    )
    execFileSync("unzip", ["-q", zip, "-d", dir])
  } finally {
    rmSync(zip, { force: true })
  }
}

export async function windowsDownload(identity, dir) {
  const deadline = Date.now() + 3 * 3600_000
  while (Date.now() < deadline) {
    await openPR(identity.pr, identity.commit)
    const run = (await prRuns("release", identity)).find((r) =>
      isCandidateRun(r, identity),
    )
    if (run) {
      const jobs = await runJobs(run.id)
      const build = jobs.find((j) => j.name === "Windows installers")
      if (build?.conclusion === "success") {
        await windowsArtifact(run.id, dir)
        return run.id
      }
      if (build?.conclusion || run.status === "completed")
        throw new Error(`Windows build did not pass: ${run.html_url}`)
    }
    await delay(30000)
  }
  throw new Error("Timed out waiting for Windows installers")
}
