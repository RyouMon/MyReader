import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { appendFileSync, mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import {
  api,
  artifactId,
  download,
  list,
  repoUrl,
  repository,
} from "../gitea.mjs"
import { parseCoverageGroups } from "./coverage-reports.mjs"

const groups = [
  ["js", "JS / TS"],
  ["rust", "Rust · Core / FFI / Tauri"],
  ["swift", "Swift · Readium / sharing patch"],
  ["android", "Java / Kotlin · Readium / sharing patch"],
]
const marker = "<!-- myreader-coverage-report -->"

async function storedSummary(id) {
  const dir = mkdtempSync(join(tmpdir(), "myreader-coverage-"))
  try {
    const zip = join(dir, "report.zip")
    await download(`actions/artifacts/${id}/zip`, zip)
    return JSON.parse(
      execFileSync("unzip", ["-p", zip, "summary.json"], { encoding: "utf8" }),
    )
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

async function mainBaseline(runId) {
  const runs = await api(
    "actions/workflows/quality.yml/runs?branch=main&event=workflow_dispatch&status=success&limit=20",
  )
  for (const run of runs.workflow_runs) {
    if (
      run.id >= runId ||
      run.head_branch !== "main" ||
      run.event !== "workflow_dispatch"
    )
      continue
    const files = await list(`actions/runs/${run.id}/artifacts`, "artifacts")
    const file = files.find(
      (f) => !f.expired && f.name === "normalized-coverage-reports",
    )
    if (file) return storedSummary(file.id)
  }
  return {}
}

export function coverageReport(
  summary,
  baseline,
  sha,
  runId,
  active = parseCoverageGroups(),
) {
  const rows = groups.map(([key, label]) => {
    if (active && !active.has(key))
      return `| ${label} | Not required by this change | Not run |`
    const counts = summary[key]
    if (!counts?.lines) throw new Error(`Coverage summary missing: ${key}`)
    const { changed, covered, lines, hits } = counts
    const total = (hits * 100) / lines
    const base = baseline[key]
    const delta =
      base?.lines && base.scope === counts.scope
        ? `${(total - (base.hits * 100) / base.lines).toFixed(2)} pp vs main`
        : "No base report"
    const patch = changed
      ? `${((covered * 100) / changed).toFixed(2)}% (${covered}/${changed}) ${covered * 100 >= changed * 80 ? ">=" : "<"} target 80%`
      : "N/A — no measured executable changes"
    return `| ${counts.scope || label} | ${total.toFixed(2)}% (${delta}) | ${patch} |`
  })
  return [
    marker,
    "## Coverage report",
    "",
    `Commit \`${sha}\` · [Reports and uncovered lines](${repoUrl}/actions/runs/${runId})`,
    "",
    "| Scope | Line coverage / baseline change | Changed-line coverage |",
    "| --- | --- | --- |",
    ...rows,
    "",
    "Each language requires 80% changed-line coverage. Failed tests, missing reports and below-target results block merging. Overall coverage is informational.",
  ].join("\n")
}

export async function publishCoverage(
  { pr, sha, runId, summary, stepSummary },
  client = { api, list, artifactId, storedSummary, mainBaseline },
) {
  const fork = pr && pr.head.repo?.full_name !== repository
  let baseline = {}
  if (!fork) {
    const id = await client.artifactId(runId, "normalized-coverage-reports")
    assert.deepEqual(
      await client.storedSummary(id),
      summary,
      "Stored coverage differs from this run",
    )
    baseline = await client.mainBaseline(runId)
  }
  const body = coverageReport(summary, baseline, sha, runId)
  if (stepSummary) appendFileSync(stepSummary, body + "\n")
  if (!pr || fork) return
  const path = `issues/${pr.number}/comments`
  const existing = (await client.list(path)).find(
    (c) => c.user?.login === "gitea-actions" && c.body?.startsWith(marker),
  )
  if (existing)
    await client.api(`issues/comments/${existing.id}`, "PATCH", { body })
  else await client.api(path, "POST", { body })
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const { pull_request: pr } = JSON.parse(
    readFileSync(process.env.GITHUB_EVENT_PATH, "utf8"),
  )
  await publishCoverage({
    pr,
    sha: pr?.head.sha ?? process.env.GITHUB_SHA,
    runId: Number(process.env.GITHUB_RUN_ID),
    stepSummary: process.env.GITHUB_STEP_SUMMARY,
    summary: JSON.parse(readFileSync("reports/coverage/summary.json", "utf8")),
  })
}
