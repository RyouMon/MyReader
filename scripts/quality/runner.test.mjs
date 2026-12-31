import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import { fileURLToPath } from "node:url"

test("the host cache reuses only matching installs and never serves previous reports or local changes", {
  skip: process.platform !== "darwin",
}, (t) => {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "myreader-runner-")))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  const dev = join(home, "Projects/MyReader")
  const cache = join(home, "Library/Caches/MyReader-ci/quality")
  const bin = join(home, "bin")
  mkdirSync(bin)
  writeFileSync(join(bin, "rustc"), "#!/bin/bash\necho fixture\n", {
    mode: 0o755,
  })
  mkdirSync(join(dev, "target"), { recursive: true })
  mkdirSync(join(dev, "my-reader-mobile/scripts"), { recursive: true })
  writeFileSync(
    join(dev, "my-reader-mobile/scripts/prepare-reader-fonts.mjs"),
    "",
  )
  writeFileSync(join(dev, "pnpm-lock.yaml"), "one")
  writeFileSync(
    join(bin, "pnpm"),
    `#!/bin/bash
set -eu
if [[ "$1" == --version ]]; then echo 11; exit; fi
test "$*" = 'install --frozen-lockfile --prefer-offline'
echo install >> "$HOME/log"
for tool in node_modules/.bin/eslint my-reader/node_modules/.bin/vitest my-reader-mobile/node_modules/.bin/jest; do
  mkdir -p "$(dirname "$tool")"
  touch "$tool"
  chmod +x "$tool"
done
`,
    { mode: 0o755 },
  )
  const env = {
    ...process.env,
    HOME: home,
    PATH: bin + ":" + process.env.PATH,
    GITHUB_ENV: join(home, "env"),
    GITHUB_PATH: join(home, "paths"),
    RUNNER_NAME: "mbpm5m",
  }
  delete env.BASE_SHA
  delete env.CARGO_TARGET_DIR
  delete env.MYREADER_DEV_ROOT
  const run = (cmd, ...args) =>
    execFileSync(cmd, args, {
      cwd: dev,
      env,
      encoding: "utf8",
      stdio: "pipe",
    }).trim()
  run("git", "init", "-b", "main")
  const commit = () => {
    run("git", "add", "-A")
    run(
      "git",
      "-c",
      "user.name=CI",
      "-c",
      "user.email=test@example.invalid",
      "commit",
      "-m",
      "fixture",
    )
    env.HEAD_SHA = run("git", "rev-parse", "HEAD")
  }
  const prepare = () =>
    run("bash", fileURLToPath(new URL("./runner.sh", import.meta.url)))
  commit()
  prepare()
  const stale = join(cache, "reports", "stale")
  mkdirSync(join(cache, "reports"))
  writeFileSync(stale, "stale")
  writeFileSync(join(dev, "pnpm-lock.yaml"), "uncommitted")
  prepare()
  assert.equal(readFileSync(join(home, "log"), "utf8"), "install\n")
  assert.equal(existsSync(stale), false)
  assert.equal(readFileSync(join(cache, "pnpm-lock.yaml"), "utf8"), "one")
  assert.equal(readFileSync(join(dev, "pnpm-lock.yaml"), "utf8"), "uncommitted")
  assert.ok(
    readFileSync(env.GITHUB_ENV, "utf8").includes(
      "CARGO_TARGET_DIR=" + join(dev, "target"),
    ),
  )
  commit()
  prepare()
  assert.equal(readFileSync(join(home, "log"), "utf8"), "install\ninstall\n")
  env.HEAD_SHA = "0".repeat(40)
  assert.throws(prepare)
})
