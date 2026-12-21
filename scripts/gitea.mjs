import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { createWriteStream } from "node:fs"
import { pipeline } from "node:stream/promises"

export const repository = process.env.GITHUB_REPOSITORY || "public/MyReader"
export const server =
  process.env.GITHUB_SERVER_URL || "https://gitea.mini.ryoumon.fun"
export const repoUrl = `${server}/${repository}`
const apiRoot = `${server}/api/v1/repos/${repository}/`

function authorization() {
  if (process.env.GITEA_TOKEN) return `token ${process.env.GITEA_TOKEN}`
  assert.ok(!process.env.CI, "Missing GITEA_TOKEN")
  const credential = execFileSync("git", ["credential", "fill"], {
    input: `url=${repoUrl}.git\n\n`,
    encoding: "utf8",
  })
  const user = /^username=(.+)$/m.exec(credential)?.[1]
  const password = /^password=(.+)$/m.exec(credential)?.[1]
  assert.ok(user && password, "Missing Gitea Git credentials")
  return "Basic " + Buffer.from(`${user}:${password}`).toString("base64")
}

export async function request(path, method = "GET", data) {
  const url = new URL(path, apiRoot)
  assert.equal(
    url.origin,
    new URL(server).origin,
    "Unexpected Gitea download host",
  )
  const headers = { Authorization: authorization() }
  let body = data
  if (data !== undefined && !(data instanceof FormData)) {
    headers["Content-Type"] = "application/json"
    body = JSON.stringify(data)
  }
  const response = await fetch(url, { headers, method, body })
  if (!response.ok)
    throw new Error(`Gitea ${method} ${url.pathname}: HTTP ${response.status}`)
  return response
}

export async function api(...args) {
  const response = await request(...args)
  const text = await response.text()
  return text ? JSON.parse(text) : undefined
}

export async function list(path, key) {
  const result = []
  const separator = path.includes("?") ? "&" : "?"
  for (let page = 1; ; page++) {
    const response = await request(`${path}${separator}limit=50&page=${page}`)
    const data = await response.json()
    const items = key ? data[key] : data
    result.push(...items)
    if (
      !items.length ||
      (data.total_count !== undefined
        ? result.length >= data.total_count
        : items.length < 50)
    )
      return result
  }
}

export async function download(path, file) {
  const response = await request(path)
  await pipeline(response.body, createWriteStream(file, { flags: "wx" }))
}

export async function artifactId(runId, name) {
  const artifacts = await list(`actions/runs/${runId}/artifacts`, "artifacts")
  const matches = artifacts.filter((a) => !a.expired && a.name === name)
  assert.equal(matches.length, 1, `Expected one current artifact: ${name}`)
  return matches[0].id
}
