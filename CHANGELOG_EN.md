<div align="right"><a href="./CHANGELOG.md">简体中文</a></div>

# Changelog

All notable changes to MyReader are documented here.
Format based on [Keep a Changelog](https://keepachangelog.com/).
Versioning follows [Semantic Versioning](https://semver.org/).

## [0.24.1] - 2026-12-22

### Added

- Added 8 global age-by-gender voice archetype slots (`childMale`, `childFemale`, `youthMale`, `youthFemale`, `adultMale`, `adultFemale`, `elderMale`, `elderFemale`) for multi-character narration so characters can map either to a global archetype or a concrete voice, with automatic TTS reading instructions generated for archetype-cast roles ([#2](https://gitea.mini.ryoumon.fun/public/MyReader/pulls/2)).
- Added a tree multi-select provider, model, and voice catalog for batch character auto-casting alongside chapter reading plan inspection and reassignment on desktop and mobile ([#2](https://gitea.mini.ryoumon.fun/public/MyReader/pulls/2)).
- Added `/api/voice-profiles` fallback voice discovery for OpenAI-compatible TTS servers ([#2](https://gitea.mini.ryoumon.fun/public/MyReader/pulls/2)).

### Changed

- Redesigned mobile and desktop TTS settings and provider navigation into grouped section cards for engine selection, default voice, global archetype bindings, and playback controls, with a dedicated archetype voice picker sheet and live per-voice preview ([#2](https://gitea.mini.ryoumon.fun/public/MyReader/pulls/2)).
- Unified book character extraction, preserved historical chapter reading plans by default, and added sliding-window streaming analysis for faster multi-character playback startup ([#2](https://gitea.mini.ryoumon.fun/public/MyReader/pulls/2)).
- Migrated CI quality gates, E2E suites, and release automation to self-hosted Gitea Actions while mirroring only `main` and stable release tags to GitHub ([#1](https://gitea.mini.ryoumon.fun/public/MyReader/pulls/1)).

### Fixed

- Split quoted dialogue precisely from surrounding narration so only spoken lines use character voices while narrative clauses stay with the narrator, and improved character matching for single surnames and CJK transliteration variants ([#2](https://gitea.mini.ryoumon.fun/public/MyReader/pulls/2)).
- Embedded JSON schemas in prompts and added automatic fallback when LLM endpoints reject `response_format`, preventing character extraction and reading-plan failures ([#2](https://gitea.mini.ryoumon.fun/public/MyReader/pulls/2)).

## [0.24.0] - 2026-11-30

### Added

- Added five native cloud TTS providers (MiniMax, Volcengine / Doubao, ElevenLabs, Fish Audio, and Google Gemini) across Rust Core, desktop, and mobile, with region-aware default endpoints, blank-field endpoint suggestions, model/voice discovery, inline credential validation, and provider monogram icons ([#158](https://github.com/RyouMon/MyReader/pull/158)).
- Added reader format support for TXT/TXTZ, Markdown, HTML/HTM/XHTML/HTMLZ, FB2/FBZ/FB2.ZIP, MOBI/AZW/AZW3/KF8/PRC, and KEPUB/KEPUB.EPUB while preserving shared Readium locators, bookmarks, annotations, search highlights, and TTS flows ([#154](https://github.com/RyouMon/MyReader/pull/154)).

### Changed

- Unified mobile library and data-source management under the Resources section in Settings with native modal source setup, moved mobile model discovery to a native `formSheet` route, and removed the persistent inline save banner from desktop TTS provider settings ([#151](https://github.com/RyouMon/MyReader/pull/151), [#158](https://github.com/RyouMon/MyReader/pull/158)).
- Removed provider default voice fields from TTS configuration to streamline voice catalogs and model management ([#153](https://github.com/RyouMon/MyReader/pull/153)).

### Performance and Internals

- Added automatic full-sync compaction for backlogs of 256+ small sync objects to reduce initial download counts on new devices ([#152](https://github.com/RyouMon/MyReader/pull/152)).
- Virtualized the mobile TTS provider voice form with `FlatList` and memoized inputs so catalogs with 100+ voices open and edit smoothly ([#158](https://github.com/RyouMon/MyReader/pull/158)).

### Fixed

- Enabled view-controller-based status bar appearance (`UIViewControllerBasedStatusBarAppearance`) on iOS, fixing status bar synchronization across navigation and reader chrome visibility changes ([#157](https://github.com/RyouMon/MyReader/pull/157)).
- Fixed mobile TTS previews stalling or staying silent in silent mode, iOS single-line URL truncation, repeated password-save prompts, and Windows SQLite file URL normalization ([#158](https://github.com/RyouMon/MyReader/pull/158)).
- Hardened local and CI release verification: support pinned Maestro 2.12.1 iOS driver packaging, isolate desktop E2E ports, verify non-empty Chinese and English changelog entries before merge, and clean up temporary release worktrees.

### Security

- Updated `cookie`, `url`, and `i18next` dependencies to patched releases ([#158](https://github.com/RyouMon/MyReader/pull/158)).

## [0.23.1] - 2026-11-20

- Linux AppImage, DEB and RPM packages are discontinued starting with this version. Previously published packages are available from their original GitHub Releases.
- Adds Google Drive, Dropbox and S3 libraries and includes the desktop long-path and mobile reader toolbar fixes from 0.23.0. Guards Android callbacks after a WebView is destroyed and updates the Rust ZIP dependency with a security fix.

## [0.23.0] - 2026-11-20

### Added

- Added Google Drive, Dropbox and S3 data sources with OAuth/PKCE authorization, folder browsing, folder creation and library setup on desktop and mobile ([#145](https://github.com/RyouMon/MyReader/pull/145)).

### Fixed

- Fixed desktop downloads for libraries with long paths ([#142](https://github.com/RyouMon/MyReader/pull/142)).
- Stabilized safe-area and reader-toolbar layout across iOS and Android, fixing reader control placement and availability on different devices ([#146](https://github.com/RyouMon/MyReader/pull/146)).

## [0.22.0] - 2026-11-10

### Added

- Added mouse-wheel, arrow-key and Page Up/Page Down page turns to the desktop EPUB reader, with left and right arrows following the reading direction ([#140](https://github.com/RyouMon/MyReader/pull/140)).

### Fixed

- Fixed reader menus continuing to intercept keyboard page turns after they close ([#140](https://github.com/RyouMon/MyReader/pull/140)).

## [0.21.0] - 2026-11-04

### Added

- Added LLM providers and multiple models alongside TTS providers in AI provider settings, with connection testing, model discovery and credentials stored in platform secure storage ([#133](https://github.com/RyouMon/MyReader/pull/133))
- Added character narration for EPUB, with individual model, voice and reading instructions. Books in a series share characters, which can be entered manually, imported from book introductions or Wikipedia, or organized from a user prompt ([#133](https://github.com/RyouMon/MyReader/pull/133))
- Added reading plans that can be inspected, cleared, previewed and used to navigate, plus optional character annotations on the page. Character import and plan analysis stream progress and support cancellation; duplicate names are recognized across simplified/traditional Chinese and formatting differences ([#133](https://github.com/RyouMon/MyReader/pull/133))
- Added optional voice display names and previews inside voice lists. Deleting models or voices identifies affected references and restores the current default narration configuration ([#133](https://github.com/RyouMon/MyReader/pull/133))

### Changed

- Unified desktop and mobile forms, field errors and settings components, and refined reading configuration, character editing, bookmark/note navigation and bulk selection ([#133](https://github.com/RyouMon/MyReader/pull/133))
- Consolidated Qwen into one configurable entry. Supported models and account-created voices are discovered through the configured API endpoint; system voices are entered and edited by the user ([#133](https://github.com/RyouMon/MyReader/pull/133))
- Reorganized the Chinese and English architecture documents around component and runtime diagrams covering system boundaries, data authority, synchronization and AI narration.

### Performance and Internals

- Analyze chapter text in batches within model budgets, retaining history, summaries and voice-independent analysis caches. Resolve existing plans against current character voice settings to avoid repeated analysis ([#133](https://github.com/RyouMon/MyReader/pull/133))
- Adapt remote TTS chunk size and prefetching from measured synthesis time and audio duration, balancing startup latency with continuous playback. Cache hits do not affect performance estimates ([#133](https://github.com/RyouMon/MyReader/pull/133))

### Fixed

- Fixed central taps failing to reveal the reader toolbar in the iOS EPUB reader.
- Fixed the production CSP blocking text selection actions in the Windows reader, restoring highlight and note creation ([#139](https://github.com/RyouMon/MyReader/pull/139)).
- Fixed cancelled iOS narration tasks still requesting audio and replacing the paused state with a loading indicator.
- Fixed Qwen pay-as-you-go endpoint routing and character extraction timing out under a fixed total deadline despite a successful LLM connection test ([#133](https://github.com/RyouMon/MyReader/pull/133))
- Aligned Core and cross-platform bridge synthesis deadlines to accommodate slow model cold starts. Stop and configuration changes cancel obsolete requests and prevent late playback ([#133](https://github.com/RyouMon/MyReader/pull/133))
- Fixed paused remote narration failing to follow paragraph navigation on iOS, Android form fields hidden by the keyboard, blank data-source lists and nested scrolling errors in mobile voice selection ([#133](https://github.com/RyouMon/MyReader/pull/133))
- Select an available desktop development port when the default is occupied, and fix verification after uploading assets to a draft GitHub Release ([#133](https://github.com/RyouMon/MyReader/pull/133), [#128](https://github.com/RyouMon/MyReader/pull/128))

### Security

- Updated vulnerable transitive dependencies and repaired cross-platform component dependency resolution ([#133](https://github.com/RyouMon/MyReader/pull/133))

## [0.19.0] - 2026-10-24

### Added

- Added update checks, release notes, and installer downloads on Windows, macOS, Linux, and Android. Check daily by default, with manual checks and optional automatic downloads. Select installers by platform, architecture, and installation format, verify their size and SHA-256, and let users open the installer explicitly; downloads never trigger automatic installation or restarts. iOS continues to update through the App Store ([#127](https://github.com/RyouMon/MyReader/pull/127))

### Changed

- Made desktop settings pages use the full content width, show Android release notes in a separate native sheet, and provide translations in 11 languages ([#127](https://github.com/RyouMon/MyReader/pull/127))
- Match Android tab press ripples, selected backgrounds, icons, and labels to the app theme, preserving the warm palette and readability in light and dark modes ([#118](https://github.com/RyouMon/MyReader/pull/118))

### Fixed

- Initialize the iOS reader at the latest saved position while preserving precise cross-device anchors. Avoid opening EPUB and PDF files at page one before jumping, extra navigation history, and treating remote positions already present at opening as new history entries ([#119](https://github.com/RyouMon/MyReader/pull/119))
- Fixed blank readers after reopening books on Android, reading positions not being saved promptly on exit, and HTTP WebDAV access in Release builds. Fixed iOS loading in zero-sized containers, initial pagination, font changes, and safe-area handling ([#125](https://github.com/RyouMon/MyReader/pull/125))
- Fixed delayed page callbacks interfering with narration navigation, stale caches restoring deleted books, and desktop errors when the Web Speech API is unavailable ([#125](https://github.com/RyouMon/MyReader/pull/125))

### Security

- Updated Rust TLS certificate verification, root certificates, and Zod dependencies, and removed unused TLS features to resolve dependency audit findings without adding audit exemptions ([#119](https://github.com/RyouMon/MyReader/pull/119), [#125](https://github.com/RyouMon/MyReader/pull/125))

### Build and Distribution

- Automated multiplatform Release builds, quality checks, complete mobile and Windows/macOS E2E suites, artifact verification, TestFlight submission, and publication. Failed E2E runs retain reports and candidate artifacts; the same artifacts can be published after review confirms a non-functional cause. Quality checks, builds, and artifact integrity remain mandatory. Linux installers still build, with Release E2E temporarily paused ([#125](https://github.com/RyouMon/MyReader/pull/125))

## [0.18.0] - 2026-10-21

### Added

- Added copying and saving EPUB and CBZ images, plus system sharing of visible EPUB, PDF, and CBZ pages on macOS, Windows, iOS, and Android. Single-page views share one image and spreads share two; EPUB/CBZ image actions preserve original assets, with files named “Author-Title-N”. Desktop PDF also supports copying and saving images; mobile PDF supports page sharing only, and these features are not yet available on Linux ([#117](https://github.com/RyouMon/MyReader/pull/117))

### Changed

- Unified mobile Home and Library root titlebars with library switching, sync status, and search. Android navigation titles, back buttons, and actions now follow a consistent native layout; iOS toolbar buttons use separate backgrounds ([#112](https://github.com/RyouMon/MyReader/pull/112))

### Fixed

- Fixed search intermittently failing to focus or show the keyboard when opened from Home or the Library root, and incorrect back navigation after repeated searches. Search can reopen after being closed without reopening unexpectedly when returning from the reader ([#112](https://github.com/RyouMon/MyReader/pull/112))
- Fixed slow syncs becoming stale immediately after completion and queued checks triggering repeated pulls. Freshness now starts at pull completion, and automatic checks wait for an active sync of the same library before deciding whether to pull again ([#120](https://github.com/RyouMon/MyReader/pull/120))

### Performance and Internals

- Reuse downloaded or published Automerge storage chunks on desktop and mobile, including after restart, and download only new remote chunks or replacements for damaged local copies. This avoids repeatedly downloading all OneDrive objects when the remote data is unchanged; parallel directory listing and up to four concurrent downloads also speed up sync preparation ([#120](https://github.com/RyouMon/MyReader/pull/120))

### Security

- Updated ZIP dependencies to 9.0.4 and rbook to 0.7.12 to address RUSTSEC-2026-0367, RUSTSEC-2026-0368, and RUSTSEC-2026-0369, with regression coverage for CBZ extraction directory boundaries ([#120](https://github.com/RyouMon/MyReader/pull/120))

### Build and Distribution

- Extended PR coverage reports to JS/TS, Rust, Swift, and Java/Kotlin, enforcing 80% changed-line coverage independently for each language and using the same counts in reports and gates ([#117](https://github.com/RyouMon/MyReader/pull/117))

## [0.17.0] - 2026-10-16

### Added

- Added author, tag, and series browsing on desktop and mobile, with alphabetical indexes for authors and tags and up to four cover images per series. Author, tag, and series links in book details open related books ([#103](https://github.com/RyouMon/MyReader/pull/103))
- Added search suggestions that turn selected authors, tags, and series into filter tokens. All selected filters apply together while preserving text search, sorting, pagination, and the current collection scope; each token can be removed individually ([#103](https://github.com/RyouMon/MyReader/pull/103))

### Fixed

- Fixed Android failing to restore the last reading position when reopening EPUB, PDF, and CBZ books. Pass the resume location when creating the native reader without adding extra back/forward history entries ([#104](https://github.com/RyouMon/MyReader/pull/104))

### Security

- Updated rustls to 0.23.46 to address RUSTSEC-2026-0346 through RUSTSEC-2026-0349 found by the dependency audit ([#103](https://github.com/RyouMon/MyReader/pull/103))

### Build and Distribution

- Pinned the iOS Readium Swift Toolkit to the available 3.11.0 release, fixing clean builds that failed because an older version's Git tag was missing. Added an uncached dependency installation check to the QA gate ([#101](https://github.com/RyouMon/MyReader/pull/101))

## [0.16.1] - 2026-10-13

### Changed

- Added 20-second deadlines for speech generation, credential and bridge waits, and desktop audio startup. Cancel or discard expired requests to prevent narration from remaining stuck, and remove the redundant desktop “Generating next speech” message ([#99](https://github.com/RyouMon/MyReader/pull/99))
- Preserve original provider errors and causes in narration and preview failures, redact credentials, and separate localized explanations from raw errors with a blank line ([#99](https://github.com/RyouMon/MyReader/pull/99))

### Fixed

- Fixed mobile playback immediately failing with `TypeError: undefined is not a function`, and desktop narration failing to start with the same configuration after reopening the reader ([#99](https://github.com/RyouMon/MyReader/pull/99))
- Fixed stalled Qwen Token Plan WebSocket connections, filter available models by endpoint, and retain editing support for existing profiles ([#99](https://github.com/RyouMon/MyReader/pull/99))
- Fixed missing narration highlights and unreliable return-to-playback detection after page turns. Improve anchors for sentences spanning pages, special element IDs, and whitespace, and prevent stale callbacks from replacing the current viewport state ([#99](https://github.com/RyouMon/MyReader/pull/99))

## [0.16.0] - 2026-10-13

### Added

- Added session navigation history to desktop and mobile EPUB, PDF, and CBZ readers. Go back and forward through explicit jumps such as table-of-contents entries and links; ordinary page turns update the current stop. Closing a book clears navigation history while preserving normal reading progress for resume ([#96](https://github.com/RyouMon/MyReader/pull/96))
- Offer incoming reading positions from other devices as optional forward stops without moving the current page or discarding existing history. The temporary hint hides after a page turn, and available controls return when the reader toolbar opens ([#96](https://github.com/RyouMon/MyReader/pull/96))

### Changed

- Consolidated desktop library search, view selection, sorting, and detail actions into the main window title bar, with compact search in narrow windows. Retained native macOS traffic lights, placed Windows controls on the right, and refined cover backgrounds and alignment in wide detail layouts ([#95](https://github.com/RyouMon/MyReader/pull/95))
- Automatically resolve resume positions after concurrent reading on multiple devices. Ordinary progress saves continue to sync without requiring manual conflict resolution first ([#96](https://github.com/RyouMon/MyReader/pull/96))

### Fixed

- Fixed duplicate Windows title bars when restoring older window state, and inconsistent cross-platform catalog paths caused by native path separators ([#95](https://github.com/RyouMon/MyReader/pull/95))
- Fixed desktop EPUB navigation to positions from other devices when their position numbers exceed the local navigator's range. Preserve precise location anchors and retain incoming remote navigation stops after a local autosave ([#96](https://github.com/RyouMon/MyReader/pull/96))

### Performance and Internals

- Moved remote sync validation, merge, and projection computation into separate background tasks, checking for concurrent local changes before committing to reduce startup sync blocking cached-book access and reading-progress saves ([#96](https://github.com/RyouMon/MyReader/pull/96))

### Build and Distribution

- Extended Rust quality gates to full workspace tests on Linux and Windows, and fixed Windows test-process startup and database-fixture cleanup ([#95](https://github.com/RyouMon/MyReader/pull/95))

## [0.15.0] - 2026-10-11

### Added

- Added desktop actions to copy a local book file's path, reveal it in the file manager, and save a copy ([#81](https://github.com/RyouMon/MyReader/pull/81))

### Changed

- Unified desktop and mobile error messages for sync, transfers, libraries, data sources, and narration. Localized titles and details now follow structured error categories, with copyable original error types, messages, and causes. Sync errors appear below the status icon, and recovery no longer parses diagnostic text ([#83](https://github.com/RyouMon/MyReader/pull/83), [#84](https://github.com/RyouMon/MyReader/pull/84), [#85](https://github.com/RyouMon/MyReader/pull/85))
- Mobile remote-book downloads now leave the library open; tap the book again to start reading ([#82](https://github.com/RyouMon/MyReader/issues/82), [#92](https://github.com/RyouMon/MyReader/pull/92))

### Fixed

- Kept the desktop EPUB search panel, query, and selected result open after navigating to a match ([#69](https://github.com/RyouMon/MyReader/issues/69), [#90](https://github.com/RyouMon/MyReader/pull/90))
- Explicitly restore minimized reader windows and focus them when opening an already open book ([#70](https://github.com/RyouMon/MyReader/issues/70), [#91](https://github.com/RyouMon/MyReader/pull/91))
- Use right-aligned minimize, maximize/restore, and close controls in the Windows reader. Double-clicking the title bar toggles maximization, and the controls follow the native window state ([#68](https://github.com/RyouMon/MyReader/issues/68), [#93](https://github.com/RyouMon/MyReader/pull/93))
- Release desktop library database connections before removal and preserve library records when deletion fails ([#77](https://github.com/RyouMon/MyReader/pull/77))

### Performance and Internals

- Move synchronous SQLite, Automerge, and lock waits into bounded blocking tasks with per-library queues to improve async executor responsiveness ([#86](https://github.com/RyouMon/MyReader/pull/86))
- Update only the affected database projection domains for reading positions, favorites, bookmarks, annotations, and reading records. Small reading changes no longer rebuild the entire catalog; local Core benchmarks with 1,000 books reduced reading-write time by about 84%–85%, which does not represent mobile-device or real-network performance ([#87](https://github.com/RyouMon/MyReader/pull/87))
- Centralize library identity, paths, and database lifecycles, remove circular service dependencies, and strengthen file-state, library-source, and sync-identity types while preserving existing database, sync, and platform serialization formats ([#88](https://github.com/RyouMon/MyReader/pull/88), [#89](https://github.com/RyouMon/MyReader/pull/89))

## [0.14.0] - 2026-10-10

### Added

- Expanded desktop and mobile interfaces to 11 languages: English, Simplified Chinese, Traditional Chinese, Japanese, Korean, Spanish, French, German, Brazilian Portuguese, Italian, and Russian ([#79](https://github.com/RyouMon/MyReader/pull/79))
- Match system language preferences or choose a language manually; dates, relative times, book counts, and narration previews follow the selected language, with English fallback for unsupported languages and missing translations ([#79](https://github.com/RyouMon/MyReader/pull/79))
- Adapt Calibre libraries to the fields available in each database, covering schemas 25–28; compatible unknown versions remain readable, with clear diagnostics when required fields are missing ([#78](https://github.com/RyouMon/MyReader/pull/78))

### Fixed

- Fixed Calibre sync failures caused by removed fields such as `books.isbn`; failed validation of a remote database now preserves the existing cache ([#76](https://github.com/RyouMon/MyReader/pull/76), [#78](https://github.com/RyouMon/MyReader/pull/78))
- Fixed EPUB position drift on reopening, lost final progress when closing the reader, and bookmarks pointing outside the current page
- Fixed unresponsive edge taps in the iOS reader and header action buttons on Android
- Fixed Android PDF restoration being overridden by the initial layout, inaccurate page indices, and missing final-page progress
- Fixed late narration callbacks changing playback state after stopping, stale desktop upload progress, and download cancellation being unavailable during startup

### Build and Distribution

- Upgraded mobile to Expo 57 for Xcode 27 compatibility, updated dependencies and quality gates, and aligned release builds with the repository's declared pnpm version
- Fixed missing workspace package manifests in EAS archives causing frozen dependency installation to fail in mobile builds

## [0.13.0] - 2026-10-07

### Added

- EPUB narration on desktop and mobile with system voices, OpenAI-compatible services, and Qwen TTS, including Token Plan, Qianwen pay-as-you-go, and Alibaba Cloud DashScope
- Spoken-sentence highlighting, playback controls, sentence navigation, speech-rate adjustment, and Read from Here for selected text
- Independent page browsing during narration, with contextual controls to return to playback or start from the first visible text, including sentences continued from the previous page
- Speech preferences, in-reader narration settings, and unified previews with provider management, voice selection, and custom OpenAI-compatible voice IDs
- Remote-speech prefetching, audio caching, cancellation of obsolete requests, generation indicators, and error feedback

## [0.12.4] - 2026-09-08

### Fixed

- Fixed EPUB font, font size, page margin, and line-height settings not applying to reading content in production builds ([#51](https://github.com/RyouMon/MyReader/issues/51), [#74](https://github.com/RyouMon/MyReader/pull/74))

## [0.12.3] - 2026-09-07

### Fixed

- Fixed inline forced colors and backgrounds in some EPUBs overriding the selected reading theme and leaving
  content black on white under dark themes ([#51](https://github.com/RyouMon/MyReader/issues/51),
  [#71](https://github.com/RyouMon/MyReader/pull/71))

### Build and Distribution

- Fixed desktop Release uploads when downloaded Windows or Linux artifacts retain format subdirectories

## [0.12.2] - 2026-08-19

### Fixed

- Fixed a sync-compaction race that could omit concurrent Automerge changes and leave devices repeatedly
  reporting `DATA_INTEGRITY_ERROR`; a full sync can now publish a repair snapshot when one device still
  retains the complete history ([#66](https://github.com/RyouMon/MyReader/issues/66),
  [#67](https://github.com/RyouMon/MyReader/pull/67))
- Fixed paths in desktop WebDAV server addresses being split into malformed URLs, preventing connections
  to services hosted under a subpath ([#62](https://github.com/RyouMon/MyReader/issues/62),
  [#65](https://github.com/RyouMon/MyReader/pull/65))
- Fixed deleted books remaining in Recently Read on mobile
  ([#57](https://github.com/RyouMon/MyReader/issues/57),
  [#63](https://github.com/RyouMon/MyReader/pull/63))

### Upgrade Notes

- If an existing library already reports `DATA_INTEGRITY_ERROR`, first run a manual sync after upgrading
  on the device most likely to retain the complete sync history, then retry on other devices. If every
  device and backup lacks the required change, restore from a complete backup

### Build and Distribution

- Fixed GitHub Release asset uploads from artifact-only jobs without a repository checkout
  ([#60](https://github.com/RyouMon/MyReader/pull/60))

## [0.12.1] - 2026-08-15

### Fixed

- Fixed reader assets failing to load when opening a OneDrive book on Windows
  ([#49](https://github.com/RyouMon/MyReader/issues/49), [#52](https://github.com/RyouMon/MyReader/pull/52),
  [#55](https://github.com/RyouMon/MyReader/pull/55))
- Fixed the selected EPUB reading theme not being applied to book content on macOS
  ([#51](https://github.com/RyouMon/MyReader/issues/51), [#54](https://github.com/RyouMon/MyReader/pull/54),
  [#55](https://github.com/RyouMon/MyReader/pull/55))
- Fixed the post-add library prompt sometimes not appearing on mobile and switching not reliably opening the
  new library ([#50](https://github.com/RyouMon/MyReader/issues/50),
  [#58](https://github.com/RyouMon/MyReader/pull/58))

### Privacy

- Mobile diagnostics are now off by default and collect new error diagnostics only after the user opts in from
  Settings

### Build and Distribution

- A single `v*` tag workflow now builds desktop and mobile releases. Separate manual desktop and mobile
  candidate workflows remain available for quick artifact validation. Production builds run in parallel and
  archive each platform independently as it completes; the draft GitHub Release is published manually after
  review

## [0.12.0] - 2026-08-12

### Highlights

- Added editable MyReader libraries for importing, reading, and managing EPUB, PDF, and CBZ through local storage, WebDAV, or OneDrive; Calibre libraries remain read-only.
- Completed cross-platform delivery through internal iOS TestFlight, a signed Android APK, and macOS, Windows, and Linux desktop installers.

### Breaking Changes

- Upgraded the MyReader catalog to schema v2. Only users of early 0.12.0 development builds need to delete and recreate MyReader libraries created with those builds.
- Android no longer supports SAF external-directory libraries from early development builds and now uses app-internal storage. iOS external-local directories retain authorization through security-scoped bookmarks.

> Calibre libraries upgraded normally from 0.11.0 are unaffected and do not need to be converted into MyReader libraries.

### Managed MyReader Libraries

- Create or open multiple MyReader libraries on local storage, WebDAV, or OneDrive, and import, edit, or delete EPUB, PDF, and CBZ books.
- Extract book metadata and covers automatically; added consistent cross-platform series, remote downloads, background uploads, progress, and failure retry.
- Sync catalog and reading data through Automerge. Content uses stable paths and SHA-256 verification; remote import is local-first and publishes only after confirmation.
- Sync a tombstone before deleting a remote book. Deleting an app-internal library removes the complete container, while removing an external or remote library preserves source files.
- Fixed missing upload scheduling, OneDrive large-file retry conflicts, and concurrent import overwrites.

### Mobile

- iOS and Android support app-internal MyReader libraries. iOS additionally supports external MyReader and Calibre directories with retained authorization.
- Added the iOS Share Extension, Android system sharing and file-picker import, metadata editing, deletion, series, transfer state, and sync state.
- Added manual sync and credential-recovery entry points; fixed Android file import and overwrite, sync lifecycle, and add-library issues.

### Desktop

- Create or open libraries on local storage, WebDAV, and OneDrive with local-first import, editing, deletion, upload, and retry.
- Added series, transfer state, and sync panels; improved path and credential recovery, download state, form overlays, and accessibility.

### Branding and Shared Core

- Unified desktop, mobile, installer, and window display names as `MyReader`, with updated platform icons and launch screens.
- The shared Rust core now unifies library validation, catalog, content transfer, and sync scheduling, with expanded cross-platform contracts and Chinese/English copy.

### Build and Distribution

- Added a GitHub Actions release pipeline that builds in parallel after the complete test suite passes. Manual runs validate a candidate; only `v*` tags create a GitHub Release.
- macOS produces signed and notarized Intel / Apple Silicon DMGs; Windows produces MSI / NSIS; Linux produces AppImage, DEB, and RPM.
- Android produces a signed APK and SHA-256 checksum through EAS; iOS uploads automatically to internal TestFlight through EAS Build / Submit.

## [0.11.0] - 2026-07-31

### Breaking Changes

- App configuration moved to the single `config.json` managed by `my-reader-core`. Legacy mobile Zustand configuration and development-time `device-registry.json` / `device-library-state.json` are not migrated; re-add or reauthorize data sources and libraries after upgrading, then review local preferences.
- Remote sidecars now use the `.myreader/automerge/<document_id>/<kind>/<hash>` StorageKey layout. Legacy remote sidecars and local transfer state are not read or migrated, and old directories are not deleted automatically. Existing local Automerge documents and business data are retained and publish a complete snapshot on the first sync to the new space.

### Mobile

#### Changed

- Moved library registration, Calibre catalog, content state, reading data, downloads, and sync to the shared Rust core through generated typed UniFFI/JSI bindings.
- Removed the TypeScript database, repositories, and legacy sync backend; core now owns SQLite migrations, transactions, and connection lifecycle.
- Reading completion, format selection, progress conversion, locator normalization, and reading-session batching now use consistent cross-platform rules.

#### Fixed

- Fixed OneDrive root browsing, library registration, and current sandbox path resolution.
- Fixed the home empty state without reading history, cover-cache reuse, and state convergence after deleting libraries or data sources.

#### Build

- Fixed Rust targets, Cargo NDK, core bindings, MMKV Pod configuration, and Sentry uploads required by EAS iOS/Android production builds.

### Desktop

#### Changed

- Reduced Tauri commands to a shared-core platform adapter, unifying data-source, library, catalog, reading, download, and sync semantics.
- Moved application databases, configuration persistence, and sidecar sync under core ownership.

### Shared

#### Added

- Added modular `my-reader-core` to centralize cross-platform databases, libraries, Calibre catalogs, content, reading, and sync business logic.
- Added shared `@my-reader/i18n` resources for consistent desktop/mobile Chinese and English copy.
- Established acceptance baselines for the core runtime, generated bindings, and cross-platform contracts.

#### Changed

- Moved MyReader database schema and migration authority to Rust / SeaORM, with a one-time handoff for legacy mobile Drizzle migration state.
- Adopted automerge-repo StorageKeys, content-addressed snapshots/incrementals, and concurrency-safe compaction for sidecar sync.
- Unified automatic sync timing, remote target resolution, download coordination, and reading-data projection in core.

## [0.10.0] - 2026-07-27

### Breaking Changes

- Switched library sidecar sync to Automerge; legacy `.myreader/changes/` and `.myreader/changes-v4/` are no longer read.
- Upgrades preserve existing local business data but do not migrate legacy sync state or remote changes. Existing records enter Automerge sync only after their next modification.

### Mobile

#### Added

- Automatically schedule uploads after sidecar changes and continue them after the app enters the background.

#### Changed

- Run Automerge on Hermes through the native UniFFI/JSI bridge.
- Atomically update reading progress, favorites, bookmarks, annotations, and reading statistics through the Automerge document and local SQLite projection.
- Execute database migrations transactionally, with complete rollback and retry after failure.

### Desktop

#### Added

- Schedule sidecar sync automatically on app start, library switch, reader close, and local writes.
- Sync reading statistics across devices and retain concurrent reading positions for later selection.

### Shared

#### Added

- Added Automerge-based cross-device sync for progress, favorites, bookmarks, annotations, reading sessions, and completion records.
- Persist documents, immutable incrementals, outbox, receipts, and projection metadata for crash recovery and idempotent replay.
- Added sync diagnostic snapshots and interoperability fixtures across Rust, TypeScript, and native bridges.

#### Changed

- Replaced custom HLC/JSON segment merging with Automerge causal history and conflict retention.
- Moved sync to event-driven scheduling with debounce, single-flight, retry, and pull/push mode upgrades.
- Trigger pull from app lifecycle, library context, and network state, and poll the active library for remote changes every minute.

## [0.9.0] - 2026-07-23

### Breaking Changes

- Legacy desktop remote caches and Entity-First databases are no longer migrated; affected local state must be recreated.
- Desktop OneDrive refresh tokens now use data-source IDs in their names; existing sources must be reauthorized or recreated.
- Bookmarks now use text-range anchors. Legacy bookmark keys and sync cursors are no longer read; existing remote libraries must be removed and added again.

### Mobile

#### Added

- Reading statistics: duration, trends, annual heatmap, and completion records.
- Recently read shelf and card-style settings on Home.
- Book favorites and filtering, format-file sharing, and persistent default reading format.
- Fixed-layout reading preferences, progress scrubbing, and more natural native book-open/book-close transitions.

#### Changed

- Moved Readium integration from an external fork to a maintained Expo module, exposing publications, parsers, and future extension points.
- Redesigned book details and the adaptive cover hero; migrated reader panels to native sheets.
- Optimized cover-thumbnail caching, skeletons, and list rendering to reduce cold-start and scrolling cost.

#### Fixed

- Fixed preview EAS builds, Android detail-page buttons, and home menu interaction.
- Fixed nested-directory resolution, iOS PDF zoom and scrollbars, and stuck sheet state.
- Apply the saved language immediately on startup; sync reading progress when adding a remote library.

### Desktop

#### Added

- OneDrive data sources, directory browsing, and remote libraries.
- Adaptive list-detail workspace, recent reading, favorites, default format, and per-format download state.
- Light, dark, and system themes plus interface-language settings.
- Immersive EPUB/PDF/CBZ reading windows; PDF/CBZ support trackpad, wheel, pinch, drag, and double-click zoom.

#### Changed

- Unified remote-storage and sync orchestration, moved Tauri commands into the service layer, and migrated application database queries to SeaORM.
- Reworked Settings, Sidebar, book details, and cover-loading flows.
- Batch-cache covers, file state, and paginated catalogs to improve large-library loading and window-resize performance.

#### Fixed

- Fixed EPUB images splitting across pages, PDF page scale/rotation errors, and Windows reader chrome.
- Preserve the library scroll anchor across detail changes and window resizing.
- Fixed duplicate downloads, missing remote cover caches, and concurrent OneDrive credential reads.

### Shared

#### Added

- Cross-desktop/mobile bookmarks, full-text search, highlights, and notes.
- Reading-font options based on content language.

#### Changed

- Unified cross-platform reading themes, table-of-contents navigation, and visible text anchors; restore the original reading position after font or layout changes.
- Separated displayed reading progress from the Readium locator so short books show consistent percentages based on actual position.
- Reduced the design system to color tokens and updated it with warm neutrals and a terracotta accent.

#### Fixed

- Bookmarks now use exact DOM ranges, preventing adjacent-page mismatches and improving positioning after reflow.
- Sort annotations by whole-book position and support XHTML note markers.

## [0.8.0] - 2026-06-13

### Mobile

#### Added

- Upgraded Expo SDK 55 → 56.
- Added SettingsRow icons and add-library notifications.
- Moved library search into the native header.
- Separated the OneDrive OAuth scheme and added post-sign-in progress feedback.

#### Changed

- Unified screen-header strategy across Android and iOS.
- Consolidated the remote directory browser and simplified Settings sections.

#### Fixed

- Fixed Readium NDK27 C++ compilation.
- Fixed Dynamic Type layout drift and SettingsRow press/separator behavior.
- Hid the local-library option on Android and fixed native `onTap` for reader chrome.

### Shared

#### Build

- `react-native-readium` git submodule

#### Fixed

- Fixed reversed light-background hierarchy tokens.

## [0.7.0] - 2026-05-30

### Mobile

#### Added

- OneDrive remote libraries with OAuth, directory browsing, and book downloads.
- Chinese/English localization.
- Unified `RemoteBackend` interface for WebDAV and OneDrive.
- `AuthCache`, `CoverMirror`, and etag-based incremental metadata detection.
- Three-layer ESLint boundaries for domain/features/services.
- Animated download progress ring.

#### Changed

- Migrated server data from Zustand to React Query.
- Refactored architecture to domain → repos → services.
- Centralized credentials in SecureStore.
- Switched covers to remote URLs and per-library data directories to `libraries/{id}`.

#### Fixed

- Fixed OneDrive book downloads and duplicate path prefixes causing `metadata.db` 404s.
- Fixed blocked library switching and React 19 `ReactNode` type errors.

### Desktop

#### Changed

- Migrated server data from Zustand to React Query.
- Migrated credential storage to macOS Keychain.

### Shared

#### Added

- Added OneDrive data-source type definitions in `packages/tools`; Desktop had query-layer mappings only, not a complete integration.

## [0.6.0] - 2026-05-17

### Desktop

#### Added

- WebDAV Calibre library import.

#### Changed

- Added Rust backend tracing and structured errors; reduced IPC surface.
- Added RTL-safe layouts through logical CSS.

### Shared

#### Added

- Added a pnpm workspaces monorepo for `my-reader`, `my-reader-mobile`, and `packages/*`.
- Added a shared Calibre `metadata.db` schema in `packages/db` using SeaORM.
- Added per-library reading-progress databases and LWW sync.

#### Changed

- Moved shared types into `@my-reader/tools`.

#### Build

- Husky + lint-staged

## [0.5.0] - 2026-05-13

### Mobile

#### Added

- Fully migrated EPUB/PDF/CBZ reading to Readium.

#### Changed

- Migrated to feature-based directories and NativeWind.

#### Fixed

- Fixed Android Readium desugaring, `networkSecurityConfig`, and `abiFilters`.

#### Test

- Added Maestro reader-chrome E2E coverage.

### Desktop

#### Added

- Integrated Readium publication/manifest/locator progress.
- Added reader scrolling mode, theme presets, and settings controls.
- Added localization infrastructure, ARIA, and reduced-motion support.

#### Changed

- Introduced repository/service backend layers.
- Unified the frontend around the generated tauri-specta API.

#### Test

- Added the Playwright + Gherkin BDD test framework.

### Shared

#### Changed

- Removed the legacy custom reader-core / foliate-js engine.
- Standardized reading progress on Readium locators.

## [0.4.0] - 2026-04-23

### Mobile

#### Added

- Added WebDAV remote libraries, a native transfer queue, and direct format downloads.
- Added swipe pagination in the book-details modal and native menu actions.

#### Test

- Added Maestro/Jest test pipelines.

#### Fixed

- Fixed WebDAV connection probing, sync lifecycle, and connection-test UX.

### Desktop

#### Added

- Added WebDAV data-source management with TanStack Form.
- Completed the Sync Phase 2 rollout.
- Added library grid/list views, skeletons, and download menus.

#### Fixed

- Fixed WebDAV form deadlocks, add-library deadlocks, and Chinese mojibake.

### Shared

#### Added

- Fully aligned design-system tokens and added an automatic sync script.

## [0.3.0] - 2026-04-12

### Mobile

#### Added

- Added the Expo mobile app using SDK 55 and NativeWind.
- Added local Calibre library browsing, library details, and library deletion.
- iOS Security-Scoped Bookmarks
- Added a fixed-layout reader and mobile EPUB/PDF/CBZ reading.
- Added reader chrome UI and a native comic reader.
- Added the development-client / EAS build chain.

#### Changed

- Replaced pdf.js with `react-native-pdf`.
- Limited mobile targets to iOS/Android and removed web support.

#### Fixed

- Fixed route hierarchy, PDF/CBZ readers, and black screens after iOS CBZ extraction.
- Fixed accidental fixed-layout pinch/tap gesture activation.
- Fixed Metro/RN prebuilt issues in EAS iOS archives.

### Shared

#### Added

- Extracted the shared `@my-reader/tools` package.

#### Changed

- Completed the six-stage Reader V2 architecture migration (A–F) and removed ArrayBuffer book sources.

## [0.2.0] - 2026-04-08

### Desktop

#### Added

- Added a separate-window reading mode.
- Added reading-position restoration and weighted whole-book progress.
- Added scroll/pagination anchor synchronization.
- Persisted reading preferences with Zustand.
- Added two-column rendering, debounced window resizing, and skeletons.
- Added synchronized frontend/backend logging.

#### Changed

- Refactored reader components behind a shared TextReader/ComicReader interface.
- Adjusted table-of-contents and bookmark placement.

#### Fixed

- Fixed chapter parsing and in-book hyperlink navigation.
- Fixed height clipping in comic scrolling mode.

### Shared

#### Added

- Added the initial design document and semantic tokens.

## [0.1.0] - 2026-04-01

### Desktop

#### Added

- Initialized the project with Tauri 2, React, and Vite.
- Added the Calibre library home, Settings, and book details.
- Added backend pagination and frontend virtual scrolling.
- Added the first custom EPUB/PDF/CBZ reader implementation.
- Added progressive pagination and a benchmark page.

#### Fixed

- Fixed horizontal scrolling in the sidebar.
