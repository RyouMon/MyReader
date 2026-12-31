import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { readFileSync } from "node:fs"
import test from "node:test"
import { parse } from "yaml"
import { qualityPlan, testCommands } from "./ci.mjs"

const { on, jobs } = parse(
  readFileSync(
    new URL("../../.gitea/workflows/quality.yml", import.meta.url),
    "utf8",
  ),
)
const planFor = (...paths) => qualityPlan({ paths })

test("ordinary reviews use one checkout on mbpm5m, with no duplicate push or UI tests", () => {
  assert.deepEqual(Object.keys(on).sort(), [
    "pull_request",
    "workflow_dispatch",
  ])
  const steps = Object.values(jobs).flatMap((job) => {
    assert.equal(job["runs-on"], "mbpm5m")
    return job.steps
  })
  assert.equal(
    steps.filter((s) => s.uses?.startsWith("actions/checkout")).length,
    1,
  )
  assert.doesNotMatch(
    JSON.stringify(steps),
    /setup-node|rustup install|actions\/cache|test:e2e/,
  )
  assert.match(
    jobs.checks.steps.find((s) => s.id === "deep").if,
    /outputs.heavy == 'true'/,
  )
  assert.equal(jobs["qa-gate"].name, "QA")
  assert.equal(jobs["unit-gate"].name, "Unit tests")
  assert.match(jobs["changed-coverage-gate"].name, /Changed-line coverage/)
})

test("JS changes select the owning package and transitive consumers, including shared webview resources", () => {
  assert.deepEqual(planFor("my-reader/src/toolbar.tsx").packages, ["my-reader"])
  assert.deepEqual(
    planFor("my-reader-mobile/modules/readium/src/view.tsx").packages,
    ["my-reader-mobile"],
  )
  assert.deepEqual(
    planFor(
      "my-reader-mobile/modules/readium/ios/Resources/reader-image-actions.js",
    ).packages,
    ["my-reader"],
  )
  assert.deepEqual(planFor("packages/tools/src/file.ts").packages, [
    "packages/i18n",
    "packages/tools",
    "my-reader",
    "my-reader-mobile",
  ])
  const deps = planFor("pnpm-lock.yaml")
  assert.equal(deps.packages.length, 6)
  assert.deepEqual(deps.groups, ["js"])
  const docs = planFor("docs/QUALITY.md", ".gitea/workflows/quality.yml")
  assert.ok(docs.docs)
  assert.deepEqual(testCommands(docs), [])
})

test("mixed native changes keep compiler coverage, including changes next to a lockfile", () => {
  const plan = planFor(
    "my-reader/src-tauri/src/lib.rs",
    "my-reader-mobile/modules/readium/ios/Reader.swift",
    "my-reader-mobile/modules/readium/android/src/main/java/Reader.kt",
    "pnpm-lock.yaml",
  )
  assert.deepEqual(plan.groups, ["js", "rust", "swift", "android"])
  assert.deepEqual(
    testCommands(plan)
      .filter(([command]) => command === "bash")
      .map((cmd) => cmd.at(-1)),
    ["swift", "android"],
  )
  assert.deepEqual(planFor("my-reader/src-tauri/src/lib.rs").rust, [
    "-p",
    "my-reader",
  ])
  assert.deepEqual(
    planFor("my-reader-mobile/modules/my-reader-core/rust/src/lib.rs").rust,
    ["-p", "my-reader-core-ffi"],
  )
  assert.deepEqual(planFor("my-reader-core/src/lib.rs").rust, ["--workspace"])
})

test("release and manual runs cover the full workspace once and keep native evidence fresh", () => {
  const plan = qualityPlan(null)
  assert.equal(plan.heavy, true)
  assert.equal(plan.packages.length, 6)
  assert.deepEqual(plan.groups, ["js", "rust", "swift", "android"])
  const commands = testCommands(plan)
  for (const dir of plan.packages) {
    const tests = commands.filter((cmd) => cmd.includes(dir))
    assert.equal(tests.length, 1)
    assert.match(tests[0].join(" "), /coverage/)
  }
  const rust = commands.filter(([cmd]) => cmd === "cargo")
  assert.equal(rust.length, 1)
  assert.ok(rust[0].includes("llvm-cov") && rust[0].includes("--workspace"))
  const native = readFileSync(
    new URL("./native-tests.sh", import.meta.url),
    "utf8",
  )
  assert.match(native, /pod install/)
  assert.match(native, /rm -rf .*ProfileData[\s\S]*xcodebuild test/)
  assert.match(native, /REACT_NATIVE_PATH="\$READER_REACT_NATIVE_PATH"/)
  assert.match(native, /ONLY_ACTIVE_ARCH=YES/)
})

for (const [heavy, coverage] of [
  [false, false],
  [false, true],
  [true, true],
]) {
  test(`required checks reject missing results, failures and unexpected skips (heavy=${heavy}, coverage=${coverage})`, () => {
    const outputs = {
      plan: "success",
      unit: "success",
      static: "success",
      heavy: String(heavy),
      coverage: String(coverage),
      deep: heavy ? "success" : "skipped",
      report: coverage ? "success" : "skipped",
      threshold: coverage ? "success" : "skipped",
    }
    for (const gate of ["qa-gate", "unit-gate", "changed-coverage-gate"]) {
      const job = jobs[gate]
      assert.equal(job.needs, "checks")
      assert.match(job.if, /!cancelled/)
      const execute = (override = {}) => {
        const values = { ...outputs, ...override }
        const script = job.steps[0].run.replace(
          /\$\{\{ needs.checks.outputs\.(\w+) \}\}/g,
          (_, key) => values[key],
        )
        execFileSync("bash", ["-e", "-c", script], { stdio: "pipe" })
      }
      execute()
      const fields = {
        "qa-gate": ["plan", "static", "deep", "heavy"],
        "unit-gate": ["plan", "unit"],
        "changed-coverage-gate": [
          "plan",
          "unit",
          "coverage",
          "report",
          "threshold",
        ],
      }
      for (const field of fields[gate]) {
        for (const result of [
          "",
          "failure",
          "cancelled",
          "skipped",
          "success",
        ]) {
          if (outputs[field] !== result)
            assert.throws(
              () => execute({ [field]: result }),
              gate + " " + field + " " + result,
            )
        }
      }
    }
  })
}
