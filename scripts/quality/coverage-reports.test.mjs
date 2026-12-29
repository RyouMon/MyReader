import assert from "node:assert/strict"
import {
  mkdtempSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs"
import os from "node:os"
import path from "node:path"
import test from "node:test"
import {
  changedLines,
  inputs,
  mergeCoverage,
  normalizeCoverage,
  parseCoverageGroups,
  parseLcov,
  patchLineMap,
  prepareReports,
  requireChangedCoverage,
  requireChangedSources,
  summarizeChanges,
  writeLcov,
} from "./coverage-reports.mjs"

test("changed-line coverage rejects any language below 80%, without rounding or averaging", () => {
  const passing = Object.fromEntries(
    ["js", "rust", "swift", "android"].map((key) => [
      key,
      { changed: 10, covered: 8 },
    ]),
  )
  assert.doesNotThrow(() => requireChangedCoverage(passing))
  for (const key of Object.keys(passing)) {
    assert.throws(
      () =>
        requireChangedCoverage({
          ...passing,
          [key]: { changed: 10000, covered: 7999 },
        }),
      new RegExp(key),
    )
    assert.throws(
      () => requireChangedCoverage({ ...passing, [key]: undefined }),
      /missing/i,
    )
  }
  assert.doesNotThrow(() =>
    requireChangedCoverage({ ...passing, rust: { changed: 0, covered: 0 } }),
  )
  assert.doesNotThrow(() => requireChangedCoverage({ js: passing.js }, ["js"]))
  assert.throws(
    () => requireChangedCoverage({ js: passing.js }, ["rust"]),
    /rust/,
  )
})

test("coverage group selection rejects empty and unknown CI output", () => {
  assert.deepEqual(parseCoverageGroups("swift, js"), new Set(["swift", "js"]))
  assert.throws(() => parseCoverageGroups(""), /at least one group/)
  assert.throws(() => parseCoverageGroups("ios"), /Unknown coverage group: ios/)
})

test("unreported changed product sources fail instead of silently becoming N/A", () => {
  const files = new Set(["my-reader/src/lib/reader-image.ts"])
  const changes = new Map([
    ["my-reader/src/lib/reader-image.ts", new Set([1])],
    [
      "my-reader-mobile/modules/book-transition/ios/Transition.swift",
      new Set([1]),
    ],
  ])
  assert.throws(
    () => requireChangedSources(files, changes, () => "func exportImage() {}"),
    /Transition.swift/,
  )
  changes.delete(
    "my-reader-mobile/modules/book-transition/ios/Transition.swift",
  )
  changes.set("my-reader/src-tauri/src/commands/mod.rs", new Set([1]))
  changes.set("my-reader/src/lib/reader-image.test.ts", new Set([1]))
  assert.doesNotThrow(() =>
    requireChangedSources(files, changes, () => "pub mod reader_image;"),
  )
  assert.throws(
    () =>
      requireChangedSources(files, changes, () => "pub fn export_image() {}"),
    /mod.rs/,
  )
})

test("UniFFI scaffolding is declarative while generator and adapter code require coverage", () => {
  const root = "my-reader-core/src/lib.rs"
  const declarations = `#[cfg(feature = "mobile-bindings")]
uniffi::setup_scaffolding!();
pub mod services;`
  const changes = new Map([[root, new Set([2])]])
  assert.doesNotThrow(() =>
    requireChangedSources(new Set(), changes, () => declarations),
  )
  for (const file of [root, "my-reader-core/bindings/src/mobile.rs"]) {
    assert.throws(
      () =>
        requireChangedSources(
          new Set(),
          new Map([[file, new Set([4])]]),
          () => `${declarations}\npub fn generate() {}`,
        ),
      /no coverage report/,
    )
  }
})

test("multiline declarations need no counters but executable code still requires a report", () => {
  const fixtures = new Map([
    [
      "my-reader-core/src/models/mod.rs",
      "mod model;\npub use model::{\n  Model, OtherModel,\n};",
    ],
    [
      "my-reader-mobile/src/components/ui/index.ts",
      'export {\n  Button, type ButtonProps,\n} from "./button"\nexport * as icons from "./icons"',
    ],
    [
      "my-reader-mobile/src/app/tts-providers/form.tsx",
      'export { default } from "@/src/features/settings/form"',
    ],
  ])
  for (const [file, source] of fixtures) {
    const changes = new Map([[file, new Set([2])]])
    assert.doesNotThrow(() =>
      requireChangedSources(new Set(), changes, () => source),
    )
    const implementation = file.endsWith(".rs")
      ? "\npub fn load() {}"
      : "\nexport function load() {}"
    changes.get(file).add((source + implementation).split("\n").length)
    assert.throws(
      () =>
        requireChangedSources(
          new Set(),
          changes,
          () => source + implementation,
        ),
      /no coverage report/,
    )
  }
})

test("route wrappers that import and re-export a screen need no counters", () => {
  const file =
    "my-reader-mobile/src/app/(add-library)/settings/add-library/onedrive.tsx"
  const changes = new Map([[file, new Set([1, 3])]])
  assert.doesNotThrow(() =>
    requireChangedSources(
      new Set(),
      changes,
      () =>
        'import OneDriveAddDataSourceScreen from "@/src/features/onedrive/onedrive-add-data-source-screen"\n\nexport default OneDriveAddDataSourceScreen',
    ),
  )
  assert.throws(
    () =>
      requireChangedSources(
        new Set(),
        changes,
        () =>
          'import OneDriveAddDataSourceScreen from "@/src/features/onedrive/onedrive-add-data-source-screen"\n\nexport default function Route() { return <OneDriveAddDataSourceScreen /> }',
      ),
    /no coverage report/,
  )
})

test("TypeScript type-only modules need no counters but runtime declarations do", () => {
  const file = "my-reader-mobile/src/services/remote/backend.ts"
  const changes = new Map([[file, new Set([1, 3])]])
  const declarations = `import type { File as ExpoFile } from "expo-file-system"

export type DownloadRequest = { remotePath: string }
export interface RemoteBackend { readBytes(path: string): Promise<Uint8Array> }`
  assert.doesNotThrow(() =>
    requireChangedSources(new Set(), changes, () => declarations),
  )
  assert.throws(
    () =>
      requireChangedSources(
        new Set(),
        changes,
        () => `${declarations}\n\nexport const backendVersion = 1`,
      ),
    /no coverage report/,
  )
})

test("Rust module-only changes beside existing types need no executable counters", () => {
  const file = "my-reader/src-tauri/src/commands/mod.rs"
  assert.doesNotThrow(() =>
    requireChangedSources(
      new Set(),
      new Map([[file, new Set([3])]]),
      () => "pub struct Source { pub path: String }\n\npub mod narration;",
    ),
  )

  const models = "my-reader-core/src/models/storage.rs"
  const declarations = `use serde::{Deserialize, Serialize};

#[derive(Debug)]
pub struct RemoteFileStat {
  pub etag: String,
  pub size: u64,
}

pub enum RemoteCredential {
  Webdav { password: String },
  S3 { access_key_id: String },
}`
  assert.doesNotThrow(() =>
    requireChangedSources(
      new Set(),
      new Map([[models, new Set([5, 10])]]),
      () => declarations,
    ),
  )
  assert.throws(
    () =>
      requireChangedSources(
        new Set(),
        new Map([[models, new Set([5, 10, 15])]]),
        () => `${declarations}\n\npub fn load() {}`,
      ),
    /no coverage report/,
  )

  const nested = "my-reader/src-tauri/src/auth/mod.rs"
  assert.doesNotThrow(() =>
    requireChangedSources(
      new Set(),
      new Map([[nested, new Set([1, 3])]]),
      () =>
        `pub(crate) mod cloud;\npub mod test_support {\n  pub use super::credentials::MemoryBackend;\n}`,
    ),
  )
  assert.throws(
    () =>
      requireChangedSources(
        new Set(),
        new Map([[nested, new Set([1, 3])]]),
        () =>
          `pub(crate) mod cloud;\npub mod test_support {\n  pub fn runtime() {}\n}`,
      ),
    /no coverage report/,
  )
})

test("Rust test modules are excluded while similarly named product modules remain required", () => {
  const root = "my-reader-core/src/services/tts/"
  const tests = root + "provider_tests.rs"
  const product = root + "provider.rs"
  assert.doesNotThrow(() =>
    requireChangedSources(
      new Set(),
      new Map([[tests, new Set([1])]]),
      () => "fn fixture() {}",
    ),
  )
  assert.throws(
    () =>
      requireChangedSources(
        new Set(),
        new Map([[product, new Set([1])]]),
        () => "fn synthesize() {}",
      ),
    /no coverage report/,
  )
  const normalized = normalizeCoverage(
    parseLcov(record(tests) + record(product)),
    "rust",
    "",
    sharingPatch,
  )
  assert.deepEqual([...normalized.keys()], [product])
})

const record = (file, lines = "DA:10,0\nDA:11,1") =>
  `SF:${file}\n${lines}\nend_of_record\n`
const patch =
  "diff --git a/ios/Sharing.swift b/ios/Sharing.swift\n--- a/ios/Sharing.swift\n+++ b/ios/Sharing.swift\n@@ -8,2 +8,3 @@\n context\n-old\n+new\n+added\n"
const sharingPatch = {
  file: "patches/expo-sharing@57.0.22.patch",
  lines: patchLineMap(patch),
}

test("coverage reports retain uncovered instructions and merge unit/device hits without double counting", () => {
  const coverage = parseLcov(record("reader.kt"))
  mergeCoverage(
    coverage,
    parseLcov(record("reader.kt", "DA:10,1\nDA:11,0\nDA:12,0")),
  )
  const report = writeLcov(coverage)
  assert.match(report, /DA:10,1\nDA:11,1\nDA:12,0\nLF:3\nLH:2/)
  assert.deepEqual(parseLcov(report), coverage)
})

test("missing, empty, truncated and invalid compiler reports fail instead of reporting 100%", () => {
  for (const text of [
    "",
    "SF:test.kt\nend_of_record\n",
    "SF:test.kt\nDA:1,0",
    record("a", "DA:0,2"),
    record("a", "DA:1,-1"),
    record("a", "DA:1,NaN"),
  ]) {
    assert.throws(() => parseLcov(text))
  }
})

test("runner-specific paths normalize to the same repository source", () => {
  const source =
    "my-reader-mobile/modules/readium/ios/Reader/ReaderImageExport.swift"
  for (const prefix of [
    "/Users/runner/work/MyReader/",
    "D:\\a\\MyReader\\",
    "",
  ]) {
    const file = prefix.includes("\\") ? source.replaceAll("/", "\\") : source
    const normalized = normalizeCoverage(
      parseLcov(record(prefix + file)),
      "swift",
      "",
      sharingPatch,
    )
    assert.deepEqual([...normalized.keys()], [source])
  }
  const js = normalizeCoverage(
    parseLcov(record("src/index.ts")),
    "js",
    "packages/fonts",
    sharingPatch,
  )
  assert.deepEqual([...js.keys()], ["packages/fonts/src/index.ts"])
  const moduleEntry = "modules/my-reader-core/src/index.ts"
  const mobile = normalizeCoverage(
    parseLcov(record(moduleEntry)),
    "js",
    "my-reader-mobile",
    sharingPatch,
  )
  assert.deepEqual([...mobile.keys()], [`my-reader-mobile/${moduleEntry}`])
})

test("patched native dependency coverage maps only authored additions to reviewable patch lines", () => {
  const report = record(
    "/workspace/node_modules/.pnpm/expo-sharing/node_modules/expo-sharing/ios/Sharing.swift",
    "DA:8,100\nDA:9,0\nDA:10,1\nDA:20,100",
  )
  const normalized = normalizeCoverage(
    parseLcov(report),
    "swift",
    "",
    sharingPatch,
  )
  assert.deepEqual(
    [...normalized],
    [
      [
        sharingPatch.file,
        new Map([
          [7, 0],
          [8, 1],
        ]),
      ],
    ],
  )
})

test("multiple files in one dependency patch retain both sets of covered and missed instructions", () => {
  const more = `${patch}\ndiff --git a/ios/Options.swift b/ios/Options.swift\n--- a/ios/Options.swift\n+++ b/ios/Options.swift\n@@ -1,0 +2,1 @@\n+option\n`
  const mapping = { ...sharingPatch, lines: patchLineMap(more) }
  const reports =
    record("/node_modules/expo-sharing/ios/Sharing.swift", "DA:9,0") +
    record("/node_modules/expo-sharing/ios/Options.swift", "DA:2,1")
  const combined = normalizeCoverage(parseLcov(reports), "swift", "", mapping)
  assert.equal(combined.get(sharingPatch.file).size, 2)
  assert.deepEqual([...combined.get(sharingPatch.file).values()], [0, 1])
})

test("no measured executable changes are distinguishable from 100% coverage", () => {
  const changes = changedLines(
    "--- a/reader.kt\n+++ b/reader.kt\n@@ -9,2 +9,3 @@\n context\n-old\n+new\n+comment\n",
  )
  assert.deepEqual([...changes.get("reader.kt")], [10, 11])
  assert.equal(
    summarizeChanges(parseLcov(record("reader.kt", "DA:10,0")), changes)
      .changed,
    1,
  )
  assert.equal(
    summarizeChanges(parseLcov(record("other.kt")), changes).changed,
    0,
  )
})

test("native reports exclude generated code, tests and upstream libraries", () => {
  const root = "my-reader-mobile/modules/readium/ios/"
  const report = [
    "Tests/ReaderTests.swift",
    "Reader/EPUB/GeneratedReaderViewportAnchorScript.swift",
    "Reader/ReaderImageExport.swift",
  ]
    .map((name) => record(root + name))
    .join("")
  const result = normalizeCoverage(parseLcov(report), "swift", "", sharingPatch)
  assert.deepEqual(
    [...result.keys()],
    [`${root}Reader/ReaderImageExport.swift`],
  )
  assert.throws(
    () =>
      normalizeCoverage(
        parseLcov(record("/Pods/ReadiumNavigator/Reader.swift")),
        "swift",
        "",
        sharingPatch,
      ),
    /No swift source/,
  )
})

test("Android authorization instructions contribute to the native coverage gate", () => {
  const file =
    "my-reader-mobile/modules/google-authorization/android/src/main/java/GoogleAuthorizationModule.kt"
  const normalized = normalizeCoverage(
    parseLcov(record(file)),
    "android",
    "",
    sharingPatch,
  )
  assert.deepEqual([...normalized.keys()], [file])
  assert.deepEqual(
    summarizeChanges(normalized, new Map([[file, new Set([10, 11])]])),
    { changed: 2, covered: 1 },
  )
  assert.ok(
    inputs.some(
      ([, path]) =>
        path === "android-coverage-report/google-authorization.info",
    ),
  )
})

test("the report bundle requires every producer, including Android device and patched sharing reports", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "myreader-coverage-"))
  try {
    mkdirSync(path.join(dir, "patches"))
    writeFileSync(path.join(dir, sharingPatch.file), patch)
    const input = path.join(dir, "input")
    const output = path.join(dir, "output")
    for (const [group, file] of inputs) {
      const source =
        group === "swift"
          ? "my-reader-mobile/modules/readium/ios/Reader/ReaderImageExport.swift"
          : group === "android"
            ? "my-reader-mobile/modules/readium/android/src/main/java/Reader.kt"
            : group === "rust"
              ? "my-reader-core/src/lib.rs"
              : "src/index.ts"
      mkdirSync(path.dirname(path.join(input, file)), { recursive: true })
      writeFileSync(path.join(input, file), record(source))
    }
    prepareReports(input, output, dir)
    for (const group of ["js", "rust", "swift", "android"])
      assert.ok(
        parseLcov(readFileSync(path.join(output, `${group}.info`), "utf8"))
          .size,
      )
    const swiftOnly = path.join(dir, "swift-only")
    rmSync(path.join(input, "android-coverage-report/readium-device.info"))
    prepareReports(input, swiftOnly, dir, new Set(["swift"]))
    assert.deepEqual(readdirSync(swiftOnly).sort(), [
      "summary.json",
      "swift.info",
    ])
    assert.throws(() => prepareReports(input, output, dir), /ENOENT/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
