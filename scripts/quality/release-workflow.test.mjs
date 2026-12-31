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
  // In Gitea, jobs with needs are queued before their if is evaluated.
  // Non-release PRs must be able to skip the entire graph at creation.
  assert.deepEqual(Object.keys(release.jobs).sort(), ["candidate", "promote"])
  for (const [name, job] of Object.entries(release.jobs)) {
    assert.equal(job.needs, undefined)
    assert.equal(job.uses, `./.gitea/workflows/release-${name}.yml`)
    assert.deepEqual(Object.keys(workflow(`release-${name}`).on), [
      "workflow_call",
    ])
    assert.match(job.if, /startsWith\(github.head_ref, 'release\/'\)/)
    assert.match(job.if, /head.repo.full_name == github.repository/)
  }
  assert.match(release.jobs.candidate.if, /github.event.action != 'closed'/)
  assert.match(
    release.jobs.promote.if,
    /github.event.action == 'closed' && github.event.pull_request.merged/,
  )
  const candidate = workflow("release-candidate").jobs
  const promote = workflow("release-promote").jobs
  assert.equal(candidate.windows.needs, "verify")
  assert.equal(candidate.windows.uses, "./.gitea/workflows/desktop-build.yml")
  assert.equal(promote["submit-ios"].needs, "stage")
  assert.deepEqual(promote.publish.needs, ["stage", "submit-ios"])
  assert.ok(
    !Object.values({ ...candidate, ...promote }).some((j) =>
      j.uses?.includes("mobile-build"),
    ),
  )
  assert.equal(workflow("desktop-build").jobs.windows["runs-on"], "windows-11")
  const steps = promote.publish.steps
  const publish = steps.findIndex((step) =>
    step.run?.includes("publish.mjs publish"),
  )
  const schedule = steps.findIndex((step) =>
    step.run?.includes("post-release.mjs dispatch"),
  )
  assert.ok(publish >= 0 && schedule > publish)
  assert.equal(steps[schedule]["continue-on-error"], true)
  for (const name of [
    "quality",
    "release",
    "release-candidate",
    "release-promote",
    "mobile-build",
    "desktop-build",
  ]) {
    assert.doesNotMatch(
      JSON.stringify(workflow(name).jobs),
      /test:e2e|advisory\.sh|simulator\.tar|build:e2e|workflow.*-e2e\.yml/,
    )
  }
  const verifyRun = candidate.verify.steps.find((s) =>
    s.run?.includes("CHANGELOG.md"),
  )?.run
  assert.match(verifyRun, /CHANGELOG\.md/)
  assert.match(verifyRun, /CHANGELOG_EN\.md/)
})
test("automated desktop tests keep native windows off development machines", () => {
  const post = workflow("post-release")
  assert.deepEqual(Object.keys(post.on), ["workflow_dispatch"])
  const desktop = post.jobs.suites
  assert.match(desktop.if, /refs\/tags\/v/)
  assert.match(desktop["runs-on"], /'macmini' .*'windows-11'/)
  assert.doesNotMatch(desktop["runs-on"], /latest|mbpm5m/)
  assert.match(desktop.steps[0].run, /wen-work-pc-windows/)
  assert.ok(
    desktop.steps.some((s) => s.run?.includes("post-release.mjs verify")),
  )
  assert.equal(post.jobs.warn.needs, "suites")
  assert.match(post.jobs.warn.if, /needs.suites.result == 'failure'/)
  assert.equal(post.jobs.watch.needs, undefined)
  assert.equal(post.jobs.watch["runs-on"], "mbpm5m")
  const pkg = JSON.parse(
    readFileSync(
      new URL("../../my-reader/package.json", import.meta.url),
      "utf8",
    ),
  )
  for (const name of ["test", "test:e2e"]) {
    assert.doesNotMatch(pkg.scripts[name], /test:e2e:native|e2e-native\//)
  }
  assert.ok(desktop.steps.some((step) => step.run?.includes("test:e2e:native")))
})

test("native image tests need a dedicated desktop and explicit Cargo opt-in", () => {
  const manifest = readFileSync(
    new URL("../../my-reader/src-tauri/Cargo.toml", import.meta.url),
    "utf8",
  )
  const imageTest = manifest
    .split("[[test]]")
    .find((target) => target.includes('name = "reader_images_native"'))
  assert.match(imageTest, /required-features\s*=\s*\["e2e"\]/)
  assert.doesNotMatch(
    JSON.stringify(workflow("quality").jobs),
    /MYREADER_NATIVE_DESKTOP/,
  )
  const images = workflow("post-release").jobs.suites.steps.find((step) =>
    step.run?.includes("--test reader_images_native"),
  )
  assert.equal(images.env.MYREADER_NATIVE_DESKTOP, "1")
})

test("persistent runners keep their Cargo binaries and default toolchain", () => {
  for (const name of [
    "desktop-build",
    "post-release",
    "mobile-build",
    "quality",
  ]) {
    for (const job of Object.values(workflow(name).jobs)) {
      if (job["runs-on"] === "ubuntu-24.04") continue
      for (const step of job.steps ?? []) {
        if (
          /^(Swatinem\/rust-cache|dtolnay\/rust-toolchain)@/i.test(step.uses)
        ) {
          assert.equal(
            step.if,
            "runner.os == 'Linux'",
            `${name} / ${step.uses}`,
          )
        }
        assert.doesNotMatch(step.run ?? "", /\brustup\s+default\b/)
      }
    }
  }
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
