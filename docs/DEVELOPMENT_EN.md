<div align="right"><a href="./DEVELOPMENT.md">简体中文</a></div>

# Development Guide

## Prerequisites

| Tool | Version | Notes |
|---|---|---|
| Node.js | Root `package.json` `engines` | LTS recommended |
| pnpm | Root `package.json` `packageManager` | Use the pinned version through Corepack |
| Rust | stable | Edition 2021; install with [rustup](https://rustup.rs) |
| JDK | 17 | Android builds; matches CI |
| Android Studio | Latest | Android SDK/NDK and emulator |
| Xcode | ≥ 26.4 | Expo SDK 57; scene lifecycle support is enabled for Xcode 27 |

## First-Time Setup

```bash
git clone https://gitea.mini.ryoumon.fun/public/MyReader.git
cd MyReader
corepack enable
pnpm install
```

This installs the desktop, mobile, fonts and tools workspaces and prepares the Git hooks.

## Project Structure

```text
MyReader/
├── my-reader-core/                Shared Rust backend
├── my-reader/                     Tauri 2 + React desktop app
├── my-reader-mobile/              Expo 57 + React Native 0.86 app
│   └── modules/my-reader-core/    Core UniFFI/JSI mobile adapter
├── packages/
│   ├── i18n/                      Shared localization resources
│   ├── fonts/                     Shared reading font catalog
│   └── tools/                     Shared TypeScript types and reader algorithms
├── docs/                           ADR and protocol documentation
└── scripts/                        Code generation and design-token scripts
```

See [ARCHITECTURE_EN.md](./ARCHITECTURE_EN.md) for ownership and dependency boundaries.

## Desktop (Tauri)

### Development

```bash
pnpm dev:desktop
```

This starts Vite on the first available port starting at 1420 and connects Tauri to its actual URL.
Running `pnpm tauri dev` in `my-reader/` behaves the same way. Exiting also stops that Vite server.
The first Rust build takes longer.

### Tests

```bash
pnpm --filter my-reader run test:unit
pnpm --filter my-reader run test:unit:watch
pnpm --filter my-reader run test:unit:coverage

pnpm --filter my-reader run test:e2e:frontend
pnpm --filter my-reader run test:e2e:frontend:ui

(cd my-reader/src-tauri && cargo test)
```

The desktop package runs `test` and `test:e2e` headlessly. Gitea runs `test:e2e:native` on dedicated desktops. Running it manually opens native windows.
Playwright covers the browser frontend with IPC mocks. Validate native reading, windows, and file
dialogs separately in the running Tauri app; debug builds include Tauri MCP Bridge. The obsolete
WebDriver browser-launch example has been removed.
The debug bridge listens only on `127.0.0.1`; use the `0.13` series for both the MCP server and Rust plugin.
Keep the Mac unlocked for native visual checks; hidden-window state does not prove rendered output.

### Formatting

```bash
pnpm format
cargo fmt --all
```

## Mobile (Expo)

### Development

```bash
pnpm dev:mobile
pnpm --filter my-reader-mobile ios
pnpm --filter my-reader-mobile android
```

`ios` and `android` build and install the development client. JS/TS-only changes normally need only a running
Metro server; native module, dependency or app-config changes require a native rebuild.

Both commands pass `--device` and show a device picker. You can also run `pnpm run ios` from
`my-reader-mobile/` and select a paired iPhone with Developer Mode enabled. The project enables
the scene lifecycle required by Xcode 27 / iOS 27 through SDK 57's
`expo-build-properties.ios.enableSceneSupport` option.
Keep `expo-build-properties` last in the plugin list so scene migration runs before OAuth and other
AppDelegate extensions.

After changing `app.json`, config plugins or other generated native configuration:

```bash
pnpm --filter my-reader-mobile expo prebuild --clean
```

### Tests

```bash
pnpm --filter my-reader-mobile exec jest --runInBand
pnpm --filter my-reader-mobile test:e2e:ios /absolute/path/MyReader.app <simulator-udid>
pnpm --filter my-reader-mobile test:e2e:android /absolute/path/app-release.apk emulator-5554
```

Use a dev build and direct simulator/device interaction during everyday development.
E2E development, releases and risk-driven checks use standalone Release packages with Maestro.
See the [Release E2E runbook](../my-reader-mobile/e2e/README.md); Metro is not required.

### Shared Rust native verification

Declare ordinary shared methods once in [exports.rs](../my-reader-core/bindings/src/exports.rs).
The generator reads Rust signatures and updates the UniFFI string enum section using Core Serde values.
Core exports shared records and plain functions. Mobile-specific adapters live in
`modules/my-reader-core/rust`. See [ADR-0025](./adr/0025-shared-rust-api-bindings.md).
On macOS or Linux with clang-format 23.1.5, regenerate and commit the sources when contracts change.
The comparison is read-only. Use `desktop:generate-bindings` or `core:generate-bindings` for one side.
Platform builds consume the checked-in sources and rebuild the native binaries locally.

```bash
pnpm bindings:generate
pnpm bindings:check
cargo test --locked -p my-reader-bindings -p my-reader-core -p my-reader-core-ffi
pnpm core:build-bindings:ios
pnpm core:build-bindings:android
```

To compile the iOS app against the generated bridge:

```bash
cd my-reader-mobile/ios
pod install
xcodebuild \
  -workspace MyReader.xcworkspace \
  -scheme MyReader \
  -configuration Debug \
  -sdk iphonesimulator \
  -destination 'generic/platform=iOS Simulator' \
  CODE_SIGN_IDENTITY=- \
  build
```

Keep ad-hoc signing enabled for simulator runs so Keychain / SecureStore can identify the app.

The generated TypeScript/C++ bindings and platform integration are derived from Rust source. Personal machine
build output, XCFrameworks and Android shared libraries do not belong in Git.

### Environment variables

Copy `my-reader-mobile/.env.example` to `my-reader-mobile/.env`:

```text
EXPO_PUBLIC_SENTRY_DSN=<your Sentry DSN>
SENTRY_AUTH_TOKEN=<your Sentry auth token>
```

Sentry is optional.

## Release Builds

Open a PR from `release/<version>` to `main`. Run `pnpm release:local --pr <number>` on the release Mac. Gitea Actions builds Windows. The Mac builds and uploads macOS, Android and iOS candidates. Post E2E failures on the PR as warnings. After quality and artifact checks pass, merge the PR and publish the verified candidate at the merge commit. See the [release runbook](./RELEASE.md).

## Shared Packages

```bash
pnpm --filter @my-reader/fonts test
pnpm --filter @my-reader/tools test
```

`packages/tools` contains stable TypeScript contracts and Reader-side pure algorithms. Cross-platform backend
business belongs in `my-reader-core`, not in a new TypeScript service package.

## Database and Migration Ownership

### MyReader sidecar

Each library has an independent `.myreader/myreader.db`. Both desktop and mobile open it through
`my-reader-core`; TypeScript does not own a SQLite connection or run migrations.

```text
my-reader-core/
├── migrations/legacy/        Immutable imported migration history
├── src/migration.rs          Ordered SeaORM Migrator
├── src/database.rs           Open, handoff and migration lifecycle
├── src/entities/app/         SeaORM query mappings
└── src/repositories/         Database access hidden behind core services
```

The first core open of an older mobile database recognizes the historical `__drizzle_migrations` state, records
the equivalent SeaORM versions, applies later migrations, and removes the obsolete metadata table. This is a
one-time compatibility handoff, not a second active migration system.

### Calibre database

Calibre `metadata.db` is external and read-only. Its checked-in query mappings live under
`my-reader-core/src/entities/calibre/`. They are not registered with the MyReader Migrator and must never
be used to alter a Calibre library.

When support for a Calibre table or column changes:

1. Verify the field against a real supported Calibre schema.
2. Update the read-only entity mapping and repository query together.
3. Add or update a query test using a Calibre fixture.
4. Do not create a MyReader migration for the Calibre change.

### MyReader schema changes

1. Add an ordered migration to the Rust-owned `my-reader-core` Migrator. Existing migration files are immutable.
2. Update repository/service behavior and migration tests.
3. Run the complete Migrator against a new database and relevant upgrade fixtures.
4. Regenerate and review SeaORM query mappings:

   ```bash
   pnpm db:generate
   ```

5. Commit the migration, generated entities and behavior changes together.

`pnpm db:generate` creates a temporary database by executing the same `my-reader-core` Migrator used at runtime,
then runs `sea-orm-cli generate entity`. It does not use Drizzle or an Entity-First schema synchronizer.

Prerequisites for entity generation:

```bash
cargo install sea-orm-cli
```

### Database verification

At minimum, schema changes must cover:

- complete migration replay on a new SQLite database;
- upgrade from the applicable prior SeaORM version;
- one-time handoff when an older mobile Drizzle metadata table is relevant;
- repository behavior against the resulting real schema;
- no generated entity drift after `pnpm db:generate`.

## Design Tokens

After changing `../.agents/skills/myreader-design-system/colors_and_type.css` or [the design system](./DESIGN_EN.md):

```bash
pnpm sync:design-tokens
```

This propagates colors to desktop and mobile implementations.

## Monorepo Notes

- `node-linker=hoisted` is required for Metro compatibility.
- Internal pnpm packages use `workspace:*`.
- Desktop uses React 18; mobile uses React 19.
- Mobile dependency patches are registered in `pnpm-workspace.yaml` and stored under repository patch folders.
- Cargo packages share dependency versions from the root `Cargo.toml`.

## VS Code Setup

Recommended extensions:

- Tauri (`tauri-apps.tauri-vscode`)
- rust-analyzer (`rust-lang.rust-analyzer`)
- Expo Tools (`expo.vscode-expo-tools`)

Repository VS Code settings configure Biome formatting and import organization.

## Quality automation

See [QUALITY.md](./QUALITY.md) for static gates, coverage, mutation testing and debt policy.
