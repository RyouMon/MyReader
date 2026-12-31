# Product

<!-- impeccable:product-schema 1 -->

## Platform

adaptive

## Users

MyReader Mobile serves heavy readers and personal ebook collectors on iOS, iPadOS, and Android who want continuous, long-session reading and audiobook narration away from their desk:

- **Calibre and cloud library readers on mobile** who browse and download books from WebDAV, OneDrive, Google Drive, Dropbox, S3, or authorized local folders and expect seamless locator, highlight, and bookmark continuity with the desktop app.
- **Mobile-first readers and listeners** who manage a lightweight personal library directly on their phone or tablet and switch fluidly between visual reading and system or AI multi-character TTS narration.

## Product Purpose

MyReader Mobile delivers a calm, native-grade iOS and Android reading and listening experience backed by the shared local-first `my-reader-core` engine. Success means fast one-handed library browsing, instant offline resumption at the exact saved Readium locator, native page/scroll/fixed-layout fidelity, and conflict-free Automerge sync whenever connectivity returns.

## Positioning

Unlike web-wrapped mobile ebook viewers or account-locked cloud readers, MyReader Mobile pairs **native Readium Swift and Readium Kotlin rendering toolkits** (`modules/readium`) with an **in-process Rust business core** (`modules/my-reader-core` via UniFFI/JSI):

1. **Zero-server Calibre & CRDT continuity:** Reads Calibre `metadata.db` strictly read-only and syncs reading progress, bookmarks, highlights, notes, favorites, and reading statistics incrementally through Automerge CRDT objects on the user's own cloud storage.
2. **True per-OS adaptive UX with shared domain guarantees:** Honors iOS Human Interface Guidelines (native stack headers, `IosSelectMenu`, SF Symbols) and Android Material conventions (left-aligned `ANDROID_HEADER_TITLE_STYLE`, `AndroidHeaderActions`, Material Icons) without duplicating SQLite, sync, or AI orchestration logic in TypeScript.

## Operating Context

- **Usage scenes:** One-handed phone reading on transit, bedside dark-mode reading, tablet fixed-layout PDF/CBZ reading, and eyes-free TTS / multi-character EPUB narration.
- **Platform storage boundaries:** iOS and iPadOS support both app-internal libraries and security-scoped external folders; Android currently supports app-internal local libraries alongside full remote access across WebDAV, OneDrive, Google Drive, Dropbox, and S3.
- **Companion desktop app:** Shares libraries, Automerge sync documents, localization (`@my-reader/i18n`), and semantic color tokens ([docs/DESIGN.md](../docs/DESIGN.md)) with the Tauri desktop app ([PRODUCT.md](../PRODUCT.md)).

## Capabilities and Constraints

- **Strict architectural layering:** Expo Router owns `src/app/` (no tests or fixtures inside route directories); `features/` own product screens; `domain/` owns cross-feature mobile workflows; `services/core/` adapts paths and temporary credentials to generated UniFFI bindings and invalidates TanStack Query caches. SQLite, migrations, CRDT merges, and shared business rules live solely in `my-reader-core`.
- **Separate native bridges:** `modules/my-reader-core` handles business/data operations, while `modules/readium` owns native Publication, Navigator, Locator, text selection, decorations, and native playback/audio focus integration.
- **Credential security:** OAuth tokens, storage passwords, and AI provider keys remain in iOS Keychain / Android Keystore secure storage and are passed to Rust Core only as short-lived per-request values.
- **Adaptive header and form invariants:** Android headers left-align titles via shared header hooks and group custom toolbar actions in `AndroidHeaderActions` (`useLibraryRootHeader` exposes sync status only on Home, Library roots, and Settings, never nested catalog screens). Mobile forms keep a two-surface hierarchy (page canvas + `FormTextField` controls) without wrapping inputs in extra colored cards.
- **Distribution status:** Android ships signed Release APKs with in-app SHA-256 update checks; iOS / iPadOS builds target external TestFlight review.

## Brand Commitments

- **Name:** MyReader.
- **Voice and copy posture:** Calm, concise, literal, and recovery-oriented across all 11 supported UI languages.
- **Visual and ergonomic boundary:** Warm editorial palette shared via [docs/DESIGN.md](../docs/DESIGN.md) and `src/design/tokens.tsx`, paired with receding dark reader chrome (`src/design/reader-tokens.ts`) so pages, covers, and typography always dominate.

## Evidence on Hand

- **Mobile screenshots (fictional test catalog):** `../assets/screenshots/zh/mobile-home.png`, `../assets/screenshots/zh/mobile-library.png`, and `../assets/screenshots/zh/mobile-reader.png`.
- **App icons and native module docs:** `assets/`, [modules/readium/README.md](./modules/readium/README.md), [e2e/README.md](./e2e/README.md), and [docs/ARCHITECTURE.md](../docs/ARCHITECTURE.md).
- **Explicit absences (do not fabricate):** No App Store ratings, user-count claims, testimonials, paid subscription tiers, or hosted sync service claims.

## Product Principles

1. **Respect native OS muscle memory:** Never port iOS controls onto Android or desktop idioms onto touch screens; express brand identity through warm semantic color and editorial restraint while preserving native navigation, menus, and gestures.
2. **Keep the reading viewport sovereign:** During reading, toolbars and overlays stay tucked away or quietly dimmed so prose, comics, and PDFs command full attention.
3. **Offline-first, user-owned data:** Local reading, locators, annotations, and system voice playback work immediately offline, while remote storage and AI providers remain user-configured and replaceable.
4. **Generous touch ergonomics without visual clutter:** Maintain 44–48pt touch targets, clear press feedback, and two-surface form simplicity rather than nested cards and competing action buttons.

## Accessibility & Inclusion

- Meet or exceed WCAG AA text contrast across light mode, dark mode, and all eight reading themes, with dedicated high-contrast reading presets.
- Provide explicit `accessibilityRole`, `accessibilityLabel`, and `accessibilityState` across touch controls, icon buttons, full-row native select triggers, and inline form alerts.
- Maintain minimum 44×44pt (iOS) / 48×48dp (Android) touch targets on interactive controls and honor system dark-mode and reduced-motion preferences.
- Support dynamic localization across 11 languages without truncating primary navigation or recovery actions.
