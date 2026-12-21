import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import { parse } from "yaml"
const workflow = (name) =>
  parse(
    readFileSync(
      new URL(`../../.gitea/workflows/${name}.yml`, import.meta.url),
      "utf8",
    ),
  )
const release = workflow("release")
test("only release PRs into main can build or promote; no tag or manual entry point", () => {
  assert.deepEqual(Object.keys(release.on), ["pull_request"])
  assert.deepEqual(release.on.pull_request.branches, ["main"])
  for (const name of ["verify", "stage"]) {
    assert.match(
      release.jobs[name].if,
      /startsWith\(github.head_ref, 'release\/'\)/,
    )
    assert.match(
      release.jobs[name].if,
      /head.repo.full_name == github.repository/,
    )
  }
  assert.match(
    release.jobs.stage.if,
    /github.event.action == 'closed' && github.event.pull_request.merged/,
  )
  assert.equal(release.jobs["submit-ios"].needs, "stage")
  assert.deepEqual(release.jobs.publish.needs, ["stage", "submit-ios"])
  assert.ok(
    !Object.values(release.jobs).some((j) => j.uses?.includes("mobile-build")),
  )
  assert.equal(
    workflow("desktop-build").jobs.windows["runs-on"],
    "windows-latest",
  )
  assert.equal(release.jobs["desktop-e2e"].with.windows_only, true)
  assert.ok(release.jobs["desktop-e2e"].with.advisory)
  assert.match(release.jobs.report.if, /always\(\)/)
  const verifyRun = release.jobs.verify.steps.find((s) =>
    s.run?.includes("CHANGELOG.md"),
  )?.run
  assert.match(verifyRun, /CHANGELOG\.md/)
  assert.match(verifyRun, /CHANGELOG_EN\.md/)
})
test("required QA checks the candidate status on this PR head only on release PRs", () => {
  const gate = workflow("quality").jobs["qa-gate"].steps.find(
    (s) => s.name === "Require release candidate for this commit",
  )
  assert.match(gate.if, /startsWith\(github.head_ref, 'release\/'\)/)
  assert.match(gate.run, /Release local artifacts/)
  assert.match(gate.run, /target_url == \$url/)
  assert.match(gate.env.RELEASE_HEAD, /pull_request.head.sha/)
})

test("the public mirror pushes only main and stable version tags, and never overwrites a conflicting tag", () => {
  const { on, jobs } = workflow("mirror")
  assert.deepEqual(on.push.branches, ["main"])
  const step = jobs.mirror.steps.find((s) => s.env?.MIRROR_SSH_KEY)
  const dir = mkdtempSync(join(tmpdir(), "myreader-mirror-"))
  const target = join(dir, "mirror.git")
  const git = (...args) =>
    execFileSync("git", args, { cwd: dir, encoding: "utf8" }).trim()
  try {
    git("init", "--quiet", "-b", "main")
    git("init", "--quiet", "--bare", target)
    git("config", "user.email", "ci@example.invalid")
    git("config", "user.name", "CI")
    git("config", "commit.gpgsign", "false")
    git(
      "config",
      `url.${target}.insteadOf`,
      "ssh://git@ssh.github.com:443/RyouMon/MyReader.git",
    )
    git("commit", "--quiet", "--allow-empty", "-m", "main")
    git("branch", "private/work")
    for (const tag of [
      "v1.2.3",
      "v0.10.0",
      "v1.2.3-rc.1",
      "v1.02.0",
      "v1.2.3+meta",
      "internal",
    ])
      git("tag", tag)
    const mirror = () =>
      execFileSync("bash", ["-c", step.run], {
        cwd: dir,
        stdio: "pipe",
        env: {
          ...process.env,
          MIRROR_SSH_KEY: "test-only",
          GIT_ALLOW_PROTOCOL: "file",
        },
      })
    mirror()
    const refs = () =>
      git("--git-dir", target, "for-each-ref", "--format=%(refname)")
    assert.equal(refs(), "refs/heads/main\nrefs/tags/v0.10.0\nrefs/tags/v1.2.3")
    const before = git("--git-dir", target, "rev-parse", "main")
    git("commit", "--quiet", "--allow-empty", "-m", "next")
    git("tag", "-f", "v1.2.3")
    assert.throws(mirror)
    assert.equal(git("--git-dir", target, "rev-parse", "main"), before)
    assert.equal(git("--git-dir", target, "rev-parse", "v1.2.3"), before)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
