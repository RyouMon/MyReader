# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

MyReader serves heavy, long-session digital book readers and personal library collectors working across desktop (macOS, Windows) and mobile (iOS, iPadOS, Android):

- **Existing Calibre library owners** who curate large ebook collections on desktop or NAS/cloud storage and want to browse, read, annotate, and listen across devices without manual file exports, format re-imports, or operating a self-hosted Calibre-Web server.
- **Self-managed personal library readers** who want a calm, local-first multi-device reading client backed by their own folders or cloud storage without installing Calibre or registering for a centralized reading platform.

## Product Purpose

MyReader enables sustained, distraction-free reading, multi-character AI audiobook narration, and cross-device reading continuity over libraries that the user owns and controls. Success means opening any book from a local or remote library, resuming at the exact saved locator offline or online, capturing highlights and notes, and switching between desktop and mobile without data loss, server maintenance, or mutation of upstream Calibre databases.

## Positioning

MyReader is an in-process, serverless local-first reading client powered by a shared Rust core (`my-reader-core`) that combines two capabilities neighboring apps separate:

1. **Strict read-only Calibre compatibility alongside native CRDT sync:** It reads Calibre `metadata.db` (schemas 25–28) across local folders, WebDAV, OneDrive, Google Drive, Dropbox, and S3 without ever writing to or altering `metadata.db`, while syncing reading progress, bookmarks, highlights, notes, favorites, and reading sessions across devices via per-library Automerge CRDT objects stored in the user's own storage.
2. **Multi-format native reading plus AI cast narration:** It pairs native format engines (Readium Web and PDF.js on desktop; native Readium Swift and Kotlin toolkits on mobile) across EPUB/KEPUB, PDF, CBZ, DRM-free Kindle (MOBI/AZW3/KF8), FB2, TXT/Markdown, and HTML with optional LLM-assisted character extraction and per-character cloud or system TTS voice assignment in EPUB books.

## Operating Context

- **Desktop workspace (`my-reader`):** Tauri 2 + React 18 application used at a desk for scanning multi-thousand-book catalogs, filtering by author/series/tag/collection, reading long-form texts or fixed-layout PDFs/comics in dedicated reader windows, and configuring multi-provider AI narration casts.
- **Companion mobile workspace (`my-reader-mobile`):** Expo + React Native adaptive iOS/iPadOS and Android client (documented in [my-reader-mobile/PRODUCT.md](./my-reader-mobile/PRODUCT.md)) sharing the same Rust core and Automerge sync protocol for commuting, bedside reading, and listening on the go.
- **Storage & external services:** Local directories, WebDAV servers, OneDrive, Google Drive, Dropbox, S3-compatible buckets (such as Cloudflare R2 and MinIO), OS system voices, seven cloud TTS providers (OpenAI-compatible, Qwen, MiniMax, Volcengine/Doubao, ElevenLabs, Fish Audio, Google Gemini), and OpenAI-compatible LLM endpoints.

## Capabilities and Constraints

- **Library ownership separation:** Library ownership (`Calibre` read-only catalog vs. `MyReader` self-managed catalog) is orthogonal to data source transport. MyReader never writes to Calibre's `metadata.db` and explicitly does not convert or map between Calibre libraries and MyReader-managed libraries.
- **Single backend authority:** All SQLite queries, SeaORM migrations, Automerge CRDT merges/compaction, OpenDAL storage transports, and AI orchestration live in `my-reader-core`. Frontend packages (`my-reader`, `my-reader-mobile`) own platform UI, reader rendering, TanStack Query cache invalidation, and Zustand UI state.
- **Credential isolation:** Cloud storage OAuth tokens, WebDAV/S3 secrets, and TTS/LLM API keys reside exclusively in platform secure storage (OS keychain/keystore). Core receives only short-lived credentials per request; secrets never enter Automerge documents, SQLite sync payloads, or persisted frontend state.
- **Offline-first execution:** Cached books, covers, reading locators, annotations, and local system TTS operate completely offline; network access is used on demand for remote catalog refresh, CRDT object sync, and cloud AI inference.
- **Localization breadth:** Ships with 11 UI locales (`@my-reader/i18n`: Simplified Chinese, Traditional Chinese, English, Japanese, Korean, Spanish, French, German, Portuguese, Italian, Russian) and bundled CJK/Latin reader fonts (`@my-reader/fonts`).
- **Experimental and planned boundaries:** Multi-device Automerge sync remains labeled experimental while long-horizon recovery hardening continues (users are instructed to keep independent backups). CBR archive support and ComfyUI passage illustration remain planned roadmap items, not shipped capabilities.

## Brand Commitments

- **Name:** MyReader.
- **Voice and copy posture:** Calm, accurate, literal, and respectful. Microcopy stays concise and direct; error and sync states focus on concrete recovery actions without alarmist phrasing.
- **Identity and visual boundary:** Content-led editorial reading environment where navigation and reader chrome always recede behind book covers and text. The shared design system intentionally governs semantic colors only (canonical source in `.agents/skills/myreader-design-system/colors_and_type.css`, documented in [docs/DESIGN.md](./docs/DESIGN.md)).
- **Trademark independence:** Calibre, OneDrive, Google Drive, Dropbox, and third-party AI provider names belong to their respective owners; MyReader is an independent MIT-licensed open-source project.

## Evidence on Hand

- **Application icons:** `assets/app-icon/c4-pilot-macos.png` and platform bundle icons under `my-reader/src-tauri/icons/` and `my-reader-mobile/assets/`.
- **Product screenshots (fictional test catalog):** `assets/screenshots/zh/` (`desktop-library-light.png`, `desktop-library-dark.png`, `desktop-reader.png`, `desktop-narration.png`, `desktop-ai-providers.png`, `mobile-home.png`, `mobile-library.png`, `mobile-reader.png`) and localized counterparts under `assets/screenshots/`.
- **Canonical architecture, privacy, and roadmap docs:** [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md), [docs/PRIVACY.md](./docs/PRIVACY.md), [docs/ROADMAP.md](./docs/ROADMAP.md), and [docs/DESIGN.md](./docs/DESIGN.md).
- **Explicit absences (do not fabricate):** No customer testimonials, user-count metrics, commercial pricing tiers, SaaS hosting claims, or third-party endorsement badges exist. Sample libraries used in screenshots are synthetic fixtures and are not distributed with the repository.

## Product Principles

1. **Protect user library sovereignty:** Treat external Calibre libraries as sacrosanct read-only sources and keep every sync artifact inside storage the reader already owns.
2. **Reading content leads, tool chrome recedes:** Prioritize long-session legibility and effortless resumption; controls appear when summoned and yield space to prose, pages, and cover art.
3. **Offline reliability before cloud enhancement:** Core reading, progress persistence, annotations, and local speech must work without an account or network connection; cloud sync and AI narration layer on top gracefully.
4. **Shared domain truth, native platform ergonomics:** Centralize data integrity and business invariants in `my-reader-core` while letting desktop and mobile interfaces honor their respective OS interaction idioms.

## Accessibility & Inclusion

- Body text must meet at least WCAG AA contrast across light, dark, and reader themes, targeting stronger-than-AA contrast on primary interactive controls (plus dedicated high-contrast reader themes `contrast1` and `contrast2`).
- Every interactive surface on desktop must remain keyboard-focusable with visible focus rings and semantic ARIA roles/labels.
- Non-essential transitions and entrance animations must respect `prefers-reduced-motion: reduce`.
- UI layouts and copy must accommodate expansion, CJK line-breaking, and localization across all 11 supported languages without clipping critical actions.
