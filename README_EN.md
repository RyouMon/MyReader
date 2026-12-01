<div align="right"><a href="./README.md">简体中文</a></div>

<div align="center">
  <img src="./assets/app-icon/c4-pilot-macos.png" width="116" alt="MyReader icon" />
  <h1>MyReader</h1>
  <p><strong>A Local-First, Cross-Platform E-Book Reader for Calibre &amp; Personal Libraries</strong></p>
  <p>No Central Server · Multi-Cloud Libraries · Native Multi-Format Reading · AI Cast Narration · Automerge Sync</p>

  <p>
    <a href="https://github.com/RyouMon/MyReader/releases/latest"><img src="https://img.shields.io/github/v/release/RyouMon/MyReader?style=flat-square&color=C4622D&label=Release" alt="Latest Release" /></a>
    <a href="./LICENSE"><img src="https://img.shields.io/github/license/RyouMon/MyReader?style=flat-square&color=5C5349&label=License" alt="MIT License" /></a>
    <img src="https://img.shields.io/badge/Platforms-macOS%20%7C%20Windows%20%7C%20Android%20%7C%20iOS-5C5349?style=flat-square" alt="Supported Platforms" />
    <img src="https://img.shields.io/badge/Languages-11%20Locales-5C5349?style=flat-square" alt="11 UI Languages" />
  </p>

  <p>
    <a href="#key-features">Features</a>
    · <a href="#screenshots">Screenshots</a>
    · <a href="#support-matrix">Support Matrix</a>
    · <a href="#installation">Install</a>
    · <a href="#architecture">Architecture</a>
    · <a href="./docs/ROADMAP_EN.md">Roadmap</a>
    · <a href="./docs/README_EN.md">Docs</a>
  </p>
</div>

<div align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./assets/screenshots/en/desktop-library-dark.png" />
    <source media="(prefers-color-scheme: light)" srcset="./assets/screenshots/en/desktop-library-light.png" />
    <img src="./assets/screenshots/en/desktop-library-light.png" alt="MyReader desktop library workspace adapting to light and dark mode" width="100%" />
  </picture>
  <p><sub>Desktop library adapts automatically to light and dark themes. All books, covers, and excerpts shown are original fictional mock data.</sub></p>
</div>

> [!WARNING]
> MyReader is under active development and may introduce breaking data migrations. Keep independent backups of your original library and remote storage; do not rely on a preview build as the sole copy of your books.
>
> Cross-device sync is experimental and not yet stable. Unknown sync, merge, or recovery issues may occur.

## Why MyReader

Calibre excels at managing large e-book libraries, yet continuing the same book between a computer and a phone often means manually downloading files, switching reader apps, and hunting for your place again. Calibre-Web bridges part of that gap, but requires self-hosting a web service and reading inside a browser rather than native apps.

MyReader is built around **local-first ownership** and **cross-device continuity**. Connect your existing Calibre library (strictly read-only—`metadata.db` is never modified) or create a lightweight **MyReader-managed library** for standalone use, and enjoy calm, native reading, annotations, and audio narration across desktop and mobile without a central server or account.

## Key Features

- **Multi-Library & Multi-Cloud Access**: Manage multiple read-only Calibre libraries (schema 25–28 compatible) alongside editable MyReader-managed libraries. Connect local folders, WebDAV, OneDrive, Google Drive, Dropbox, and S3-compatible object storage, with fast browsing by author, tag, series, favorites, and combined filters.
- **Native Multi-Format Reading**: Read EPUB / KEPUB, PDF, CBZ comics, DRM-free Kindle (MOBI / AZW3 / KF8), FB2, TXT, Markdown, and HTML / HTMLZ. Includes 8 curated reading themes, bundled fonts, typography controls (size, line height, margins, alignment, columns, paginated/scroll modes), bookmarks, multi-color highlights & notes, full-text search, session back/forward navigation history, image saving, and page sharing.
- **AI Text-to-Speech & Multi-Character Narration**: Supports built-in system voices and 7 cloud TTS providers (OpenAI-compatible, Qwen, MiniMax, Volcengine / Doubao, ElevenLabs, Fish Audio, and Google Gemini) with model/voice discovery, inline previews, sentence highlighting, and adaptive pre-synthesis buffering. Connect an LLM provider to enable **character-cast narration** in EPUBs—share character sheets across a series, assign distinct voices and delivery instructions per character, and inspect or jump through the generated reading plan.
- **Local-First with Automerge CRDT Sync**: No central server and no account required; cached books and annotations work fully offline. Reading progress, bookmarks, highlights, notes, favorites, reading sessions, and MyReader-managed catalogs sync incrementally through your own remote storage via **Automerge**, with automatic snapshot compaction.
- **Quiet Editorial Design & 11 Locales**: Powered by a shared Rust core (`my-reader-core`) with native platform UIs, light/dark themes, reading streaks & yearly heatmaps, SHA-256 verified in-app update downloads, and 11 interface languages (English, Simplified & Traditional Chinese, Japanese, Korean, Spanish, French, German, Brazilian Portuguese, Italian, and Russian).

## Screenshots

### Desktop: Immersive Reading & AI Cast Narration

<table>
  <tr>
    <td width="50%" align="center">
      <img src="./assets/screenshots/en/desktop-reader.png" alt="MyReader desktop EPUB reader with themes and typography controls" />
      <br />
      <sub><b>Calm Reading &amp; Typography</b> · 8 reading themes, custom fonts, and highlights with notes</sub>
    </td>
    <td width="50%" align="center">
      <img src="./assets/screenshots/en/desktop-narration.png" alt="MyReader desktop AI multi-character narration panel" />
      <br />
      <sub><b>AI Cast Narration</b> · Series-shared characters with per-role cloud voices</sub>
    </td>
  </tr>
</table>

### Mobile: Continue Reading, Library & Native Reader

<table>
  <tr>
    <td width="33%" align="center">
      <img src="./assets/screenshots/en/mobile-home.png" alt="MyReader mobile home with continue reading and yearly reading heatmap" />
      <br />
      <sub><b>Home &amp; Reading Stats</b> · Instant resume &amp; activity heatmap</sub>
    </td>
    <td width="33%" align="center">
      <img src="./assets/screenshots/en/mobile-library.png" alt="MyReader mobile library cover grid" />
      <br />
      <sub><b>Library Grid</b> · Covers, progress, and catalog filters</sub>
    </td>
    <td width="33%" align="center">
      <img src="./assets/screenshots/en/mobile-reader.png" alt="MyReader mobile native Readium EPUB reader" />
      <br />
      <sub><b>Native Reader</b> · Powered by Readium mobile toolkits</sub>
    </td>
  </tr>
</table>

<details>
<summary>View more screenshots (Dark Mode Library &amp; AI Providers Settings)</summary>

<table>
  <tr>
    <td width="50%" align="center">
      <img src="./assets/screenshots/en/desktop-library-dark.png" alt="MyReader desktop library in dark mode" />
      <br />
      <sub><b>Warm Dark Mode</b> · Low-glare browsing for evening reading</sub>
    </td>
    <td width="50%" align="center">
      <img src="./assets/screenshots/en/desktop-ai-providers.png" alt="MyReader unified AI TTS and LLM provider settings" />
      <br />
      <sub><b>Unified AI Providers</b> · Native cloud TTS engines and custom LLMs</sub>
    </td>
  </tr>
</table>

</details>

## Support Matrix

### Data Sources

| Data Source | Status | Platform Scope & Notes |
|---|---|---|
| Local directory | Available | Desktop supports local folders; iOS / iPadOS supports app-internal libraries and persisted external directory access; Android currently supports app-internal libraries |
| WebDAV | Available | Desktop, iOS / iPadOS, and Android; supports subpaths and Automerge sync |
| OneDrive | Available | Desktop, iOS / iPadOS, and Android; OAuth login and incremental sync |
| Google Drive | Available | Desktop, iOS / iPadOS, and Android; OAuth / PKCE login and folder browsing |
| Dropbox | Available | Desktop, iOS / iPadOS, and Android; OAuth / PKCE login and folder browsing |
| S3-compatible storage | Available | Desktop, iOS / iPadOS, and Android; path-style or virtual-host-style endpoints (e.g. R2, MinIO) |

### Reading Formats

| Format | Status | Notes |
|---|---|---|
| EPUB / KEPUB | Available | Native Readium across all platforms with full themes, fonts, annotations, search, and AI narration |
| PDF | Available | PDF.js on desktop; Readium PDF Navigator on mobile |
| CBZ | Available | Fixed-layout / comic reading with spread modes, reading direction, image saving, and page sharing |
| Kindle | Available | DRM-free MOBI, combination MOBI, and KF8 / AZW3 (AZW / PRC matched by content); KFX and AZW4 unsupported |
| FictionBook | Available | FB2, FBZ, and FB2.ZIP |
| Text & Markdown | Available | TXT, TXTZ, MD, and MARKDOWN |
| HTML | Available | HTML, HTM, XHTML, and HTMLZ (including linked images and styles) |
| CBR | Planned | Not implemented; archive parsing design under evaluation |

### AI Speech & Analysis Providers

| Category | Supported Providers | Capabilities |
|---|---|---|
| System TTS | Built-in on desktop & mobile | Zero-setup offline speech, speed controls, sentence highlight, and Locator jump |
| Cloud TTS | OpenAI-compatible, Qwen, MiniMax, Volcengine / Doubao, ElevenLabs, Fish Audio, Google Gemini | Region-aware default endpoints, model & voice discovery, previews, audio cache, and adaptive pre-buffering |
| LLM Analysis | OpenAI Chat Completions / Responses compatible endpoints | Streaming EPUB chapter analysis, character import/drafting (book intros, Wikipedia, prompts), and cast reading plans |

> [!NOTE]
> Credentials (cloud tokens and TTS / LLM API keys) are stored strictly in each platform's secure credential store and never written to library sync documents. See the [roadmap](./docs/ROADMAP_EN.md) for the full feature matrix and [privacy notes](./docs/PRIVACY_EN.md) for data boundaries.

## Installation

Download installers for the latest release from [GitHub Releases](https://github.com/RyouMon/MyReader/releases/latest) (each asset includes a SHA-256 checksum):

| Platform | Status | Package & Updates |
|---|---|---|
| macOS | Available | Apple Silicon (`aarch64.dmg`) / Intel (`x64.dmg`) with built-in SHA-256 verified update checks |
| Windows | Available | x64 NSIS (`x64-setup.exe`) / MSI (`x64_en-US.msi`) with built-in update checks |
| Android | Available | Signed Release APK (with SHA-256) and built-in update checks |
| iOS / iPadOS | Preparing for review | External TestFlight will open following review |

Linux installers are discontinued starting with v0.23.1. Previously published Linux packages remain available in their original Releases.

> [!NOTE]
> Release asset filenames include the version number. Open the latest Release page first, then pick the installer matching your platform and architecture.

## Architecture

MyReader combines a **shared in-process Rust core** with **platform-native rendering and UI**. Catalog queries, persistence, OpenDAL cloud transports, Automerge CRDT sync, format conversion, and AI orchestration live in `my-reader-core`, while each platform delivers an authentic native experience.

```mermaid
flowchart TB
    subgraph Desktop["Desktop · Tauri 2 + React"]
        DUI["React / Tailwind CSS 4"]
        DReader["Readium Web · PDF.js"]
        DUI <--> DReader
    end
    subgraph Mobile["Mobile · Expo / React Native"]
        MUI["Expo Router / NativeWind 5"]
        MReader["Readium Swift / Kotlin"]
        MUI <--> MReader
    end
    Core["Shared Rust Core · my-reader-core<br/>SeaORM · SQLite · Automerge · OpenDAL"]
    Local[("Local Storage & Cache")]
    Sources["Library Data Sources<br/>Local · WebDAV · OneDrive · Google Drive · Dropbox · S3"]
    AI["TTS / LLM Providers"]
    Desktop --> Core
    Mobile --> Core
    Core --> Local
    Core <--> Sources
    Core <--> AI
```

| Layer | Technologies | Responsibilities |
|---|---|---|
| Desktop (`my-reader`) | Tauri 2, React 18, TypeScript, Vite 6, Tailwind CSS 4 | Desktop UI, window integration, Readium Web & PDF.js |
| iOS / iPadOS (`my-reader-mobile`) | Expo 57, React Native 0.86, Expo Router, NativeWind 5, Swift | Mobile UI, native Readium Swift Toolkit & system integration |
| Android (`my-reader-mobile`) | Expo 57, React Native 0.86, Expo Router, NativeWind 5, Kotlin | Mobile UI, native Readium Kotlin Toolkit & system integration |
| Shared Core (`my-reader-core`) | Rust, SeaORM, SQLite, Automerge, OpenDAL | Catalog queries, reading state, format conversion, CRDT sync, cloud transport, and AI narration |
| Shared Packages (`packages/*`) | TypeScript | Stable cross-platform types & algorithms (`tools`), 11 locales (`i18n`), reader fonts (`fonts`), and format adapters (`reader-formats`) |

For system boundaries, data ownership, and sync sequence diagrams, see the [architecture guide](./docs/ARCHITECTURE_EN.md).

## Building from Source

Full prerequisites, Rust/mobile binding setup, and quality checks are documented in the [development guide](./docs/DEVELOPMENT_EN.md):

```bash
git clone https://github.com/RyouMon/MyReader.git
cd MyReader
pnpm install

# Launch the desktop app in development mode
pnpm dev:desktop

# Run static quality gates and full unit tests
pnpm qa && pnpm test:unit
```

## Roadmap & Non-Goals

**Upcoming directions:**

- Hardening multi-device Automerge sync compatibility and recovery flows
- Background cloud TTS playback and narration support for additional reading formats
- ComfyUI creative integration (illustrations and visual references from passages)
- Additional data sources and reading formats (including CBR)

**Explicit non-goals:** MyReader will not write to or replace Calibre's `metadata.db`, does not promise conversion or identity mapping between Calibre and MyReader-managed libraries, and does not aim to replicate Calibre's full metadata management suite.

See [CHANGELOG_EN.md](./CHANGELOG_EN.md) and the [roadmap](./docs/ROADMAP_EN.md) for release history and detailed platform coverage.

## Contributing

MyReader is maintained by one person, and focused issues and pull requests are welcome. Before getting started, please read:

- [Contributing Guide](./.github/CONTRIBUTING_EN.md)
- [Code of Conduct](./.github/CODE_OF_CONDUCT_EN.md)
- [Development Guide](./docs/DEVELOPMENT_EN.md) · [Quality Engineering](./docs/QUALITY.md) · [Design System](./docs/DESIGN_EN.md)

Please report security vulnerabilities privately as described in the [security policy](./.github/SECURITY_EN.md).

## License & Third-Party Notices

MyReader's own code and assets are licensed under the [MIT License](./LICENSE). Third-party notices for the mobile Readium integration and bundled fonts are in [my-reader-mobile/modules/readium/NOTICE](./my-reader-mobile/modules/readium/NOTICE). The local example library has been removed from version control and is not distributed with the repository.

Calibre, OneDrive, Google Drive, Dropbox, and AI provider names and marks belong to their respective owners. MyReader is an independent open-source project and is not endorsed by or affiliated with those projects or vendors.
