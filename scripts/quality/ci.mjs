import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import {
  appendFileSync,
  copyFileSync,
  mkdirSync,
  readFileSync,
  rmSync,
} from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { changedContext, classifyChangedPaths } from "./changed-areas.mjs"
import {
  coverageGroupKeys,
  inputs,
  prepareReports,
  requireChangedCoverage,
} from "./coverage-reports.mjs"

const packages = inputs
  .filter(([group]) => group === "js")
  .map(([, file, dir]) => {
    const manifest = JSON.parse(
      readFileSync(new URL(`../../${dir}/package.json`, import.meta.url)),
    )
    return {
      dir,
      file,
      name: manifest.name,
      dependencies: { ...manifest.dependencies, ...manifest.devDependencies },
    }
  })

function affectedPackages(paths) {
  const selected = new Set()
  for (const file of paths) {
    if (
      file ===
      "my-reader-mobile/modules/readium/ios/Resources/reader-image-actions.js"
    ) {
      selected.add("my-reader")
      continue
    }
    if (!classifyChangedPaths([file]).js) continue
    const owner = packages.find(({ dir }) => file.startsWith(dir + "/"))
    if (!owner) return packages
    selected.add(owner.name)
  }
  // Include all transitive consumers, even when their own sources did not change.
  for (const name of selected) {
    for (const pkg of packages) {
      if (Object.hasOwn(pkg.dependencies, name)) selected.add(pkg.name)
    }
  }
  return packages.filter(({ name }) => selected.has(name))
}

export function qualityPlan(context) {
  const heavy = !context
  const paths = context?.paths ?? []
  const js = heavy ? packages : affectedPackages(paths)
  // A JS dependency refresh alone does not change native source lines. The
  // release lane still exercises clean resolution and every native target.
  const nativePaths = paths.filter(
    (file) =>
      ![
        "pnpm-lock.yaml",
        "package.json",
        "pnpm-workspace.yaml",
        ".npmrc",
      ].includes(file),
  )
  const native = classifyChangedPaths(nativePaths, context ?? {})
  const groups = coverageGroupKeys.filter(
    (key) => heavy || (key === "js" ? js.length : native[key]),
  )
  const rustFiles = nativePaths.filter(
    (file) => classifyChangedPaths([file]).rust,
  )
  const rust =
    heavy || !rustFiles.length
      ? ["--workspace"]
      : rustFiles.every((file) => file.startsWith("my-reader/"))
        ? ["-p", "my-reader"]
        : rustFiles.every((file) => file.startsWith("my-reader-mobile/"))
          ? ["-p", "my-reader-core-ffi"]
          : ["--workspace"]
  return {
    heavy,
    packages: js.map((pkg) => pkg.dir),
    groups,
    rust,
    docs:
      heavy ||
      paths.some(
        (file) =>
          /\.(?:md|mdc)$/.test(file) ||
          /(?:lychee|markdownlint|scripts\/quality\/docs)/.test(file),
      ),
  }
}

function run(command, ...args) {
  console.log("+", command, ...args)
  execFileSync(command, args, { stdio: "inherit" })
}

function staticChecks(plan) {
  const base = process.env.BASE_SHA
  if (base)
    run(
      "pnpm",
      "exec",
      "biome",
      "format",
      "--changed",
      "--since=" + base,
      "--no-errors-on-unmatched",
    )
  run("pnpm", "qa:workflows")
  if (plan.heavy) {
    run("pnpm", "qa")
  } else {
    run("pnpm", "test:qa")
    if (plan.docs) run("pnpm", "qa:docs")
    const lint = ["eslint.config.cjs", ".dependency-cruiser.cjs", "scripts"]
    for (const dir of plan.packages) {
      if (dir === "my-reader-mobile") lint.push(dir + "/modules")
      lint.push(dir.startsWith("packages/") ? dir : dir + "/src")
      run("pnpm", "--dir", dir, "exec", "tsc", "--noEmit")
    }
    run(
      "pnpm",
      "exec",
      "eslint",
      ...lint,
      "--max-warnings",
      "0",
      "--cache",
      "--cache-strategy",
      "content",
    )
    if (plan.packages.length) run("pnpm", "qa:architecture")
    run("pnpm", "qa:generated")
  }
  if (plan.groups.includes("rust")) {
    run("cargo", "fmt", "--all", "--check")
    if (!plan.rust.includes("my-reader")) {
      run(
        "bash",
        "my-reader-mobile/modules/my-reader-core/scripts/generate-bindings.sh",
        "--check-jsi",
      )
    }
  }
}

const input = "reports/coverage-input"
const output = "reports/coverage"

export function testCommands(plan) {
  const commands = []
  for (const dir of plan.packages) {
    const mobile = dir === "my-reader-mobile"
    const args = mobile
      ? [
          "exec",
          "jest",
          "--coverage",
          "--maxWorkers=2",
          "--coverageReporters=lcovonly",
          "--coverageThreshold={}",
        ]
      : [
          dir === "my-reader" ? "test:unit:coverage" : "test:coverage",
          "--maxWorkers=6",
          "--coverage.reporter=lcovonly",
          ...["lines", "statements", "functions", "branches"].map(
            (key) => "--coverage.thresholds." + key + "=0",
          ),
        ]
    commands.push(["pnpm", "--dir", dir, ...args])
  }
  if (plan.groups.includes("rust"))
    commands.push([
      "cargo",
      "llvm-cov",
      "--locked",
      ...plan.rust,
      "--lcov",
      "--output-path",
      input + "/rust-coverage-report/lcov.info",
    ])
  for (const group of ["swift", "android"]) {
    if (plan.groups.includes(group))
      commands.push(["bash", "scripts/quality/native-tests.sh", group])
  }
  return commands
}

function unitTests(plan) {
  for (const dir of [
    input,
    output,
    ...plan.packages.map((dir) => dir + "/coverage"),
  ])
    rmSync(dir, { recursive: true, force: true })
  mkdirSync(input + "/rust-coverage-report", { recursive: true })
  for (const cmd of testCommands(plan)) run(...cmd)
  for (const { dir, file } of packages) {
    if (!plan.packages.includes(dir)) continue
    const dest = path.join(input, file)
    mkdirSync(path.dirname(dest), { recursive: true })
    copyFileSync(dir + "/coverage/lcov.info", dest)
  }
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const plan = qualityPlan(changedContext())
  console.log(plan)
  switch (process.argv[2]) {
    case "plan":
      appendFileSync(
        process.env.GITHUB_OUTPUT,
        `heavy=${plan.heavy}\ngroups=${plan.groups.join(",")}\ncoverage=${!!plan.groups.length}\n`,
      )
      break
    case "static":
      staticChecks(plan)
      break
    case "test":
      unitTests(plan)
      break
    case "normalize":
      assert.ok(plan.groups.length)
      prepareReports(
        input,
        output,
        process.cwd(),
        new Set(plan.groups),
        plan.packages,
        plan.rust.at(-1),
      )
      break
    case "enforce":
      assert.ok(plan.groups.length)
      requireChangedCoverage(
        JSON.parse(readFileSync(output + "/summary.json")),
        plan.groups,
      )
      break
    default:
      throw new Error("Expected plan, static, test, normalize or enforce")
  }
}
