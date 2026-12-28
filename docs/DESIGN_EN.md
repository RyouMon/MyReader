---
name: MyReader
description: >
  Local-first cross-platform reading product rooted in Calibre workflows.
  Content-first, quiet editorial study aesthetic designed for sustained
  long-session reading and calm library management across desktop and mobile.
components:
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.ink-inverse}"
    rounded: "6px"
    height: "36px"
    padding: "8px 16px"
  button-secondary:
    backgroundColor: "{colors.secondary}"
    textColor: "{colors.ink-inverse}"
    rounded: "6px"
    height: "36px"
    padding: "8px 16px"
  button-destructive:
    backgroundColor: "{colors.danger}"
    textColor: "{colors.ink-inverse}"
    rounded: "6px"
    height: "36px"
    padding: "8px 16px"
  input-default:
    backgroundColor: "{colors.bg}"
    textColor: "{colors.ink-1}"
    rounded: "6px"
    height: "36px"
    padding: "4px 12px"
  badge-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.ink-inverse}"
    rounded: "9999px"
    padding: "2px 8px"
  mobile-button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.ink-inverse}"
    rounded: "9999px"
    height: "48px"
    padding: "8px 16px"
  mobile-form-field:
    backgroundColor: "{colors.bg-secondary}"
    textColor: "{colors.ink-1}"
    rounded: "24px"
    padding: "0px 16px"
colors:
  primary: "#b5651d"
  secondary: "#A87E62"
  bg: "#f5efe6"
  bg-secondary: "#f0e8db"
  ink-1: "#3b2f2f"
  ink-2: "#7a6b5d"
  ink-inverse: "#faf5ef"
  success: "#3A7D5A"
  warning: "#C4922D"
  danger: "#b44a3a"
  border: "#ddd2c0"
  border-strong: "#d9cebb"
  brand-onedrive: "#0078d4"
  data-source-local: "#64748b"
  data-source-webdav: "#0f766e"
  window-close-background: "#c42b1c"
  window-close-foreground: "#ffffff"

---

<div align="right"><a href="./DESIGN.md">简体中文</a></div>

# Design System: MyReader

## Overview

**Creative North Star: "The Quiet Editorial Study"**

MyReader is a **quiet editorial reading environment** — local-first, Calibre-compatible, and cross-platform. Modeled after a calm private study and layered rag paper, the UI feels like a composed room for unhurried reading first and library or narration tooling second. Cards and sidebars sit slightly deeper than the canvas like stacked sheets so covers and prose command the eye.

Microcopy is calm, literal, and recovery-oriented. MyReader rejects high-glare pure-white/pure-black SaaS dashboards, multi-accent badge clutter, heavy drop-shadow card nesting, and reader toolbars that compete with the book.

**Key Characteristics:**

- **Layered warm-paper surfaces:** Low-glare warm paper ground (`#f5efe6`) paired with deeper parchment surfaces (`#f0e8db`), shifting to warm charcoal (`#1f1b17` / `#2a2520`) in dark mode.
- **Single terracotta voice:** Warm terracotta (`#b5651d`) is reserved for one primary action per view, reading progress, and focus states.
- **Colors-only shared scope:** The design system governs **semantic colors only**; spacing, radii, shadows, and UI type scales use Tailwind v4 / NativeWind v5 defaults.
- **Independent reader typography:** App chrome uses system sans-serif while book prose is governed by eight reader themes and `@my-reader/fonts`.
- **Native platform ergonomics:** Compact shadcn/Radix keyboard primitives on desktop; authentic iOS HIG and Android Material patterns on mobile.

### Code sources of truth

- `.agents/skills/myreader-design-system/colors_and_type.css` — canonical machine-readable color tokens.
- `my-reader/src/design-tokens.css` & `my-reader/src/index.css` — desktop CSS variables and Tailwind `@theme inline` bindings.
- `my-reader/src/reader.css` — desktop eight reader themes and `--reader-chrome-*` variables.
- `my-reader-mobile/src/design/tokens.tsx` & `my-reader-mobile/src/design/reader-tokens.ts` — mobile palette and receding dark reader-chrome tokens.

---

## Colors

Warm paper neutrals with a single terracotta accent, two ink tiers, and restrained semantic feedback tokens.

### Primary & Secondary

- **Warm Terracotta — `primary`** (`#b5651d`, dark `#d4803a`): Primary CTAs, reading progress, focus rings, active indicators, and links.
- **Warm Taupe — `secondary`** (`#A87E62`, dark `#B8895A`): Supporting badges, secondary actions, and mobile primary button press underlay.

### Neutral & Semantic

- **Warm Paper — `bg`** (`#f5efe6`, dark `#1f1b17`): Page-level ground canvas.
- **Layered Parchment — `bg-secondary`** (`#f0e8db`, dark `#2a2520`): Cards, secondary panels, and mobile form controls; desktop bridge surfaces (`--sidebar: #ebe3d3`, `--popover: #f7f1e8`, `--accent: #e2d8c8`) share the same warm paper family.
- **Espresso Ink — `ink-1`** (`#3b2f2f`, dark `#f5efe6`) / **Muted Umber — `ink-2`** (`#7a6b5d`, dark `#b8afa6`) / **Warm Ivory — `ink-inverse`** (`#faf5ef`, dark `#3b2f2f`): Primary copy, weak-emphasis metadata, and foreground text on dark/accent fills.
- **Paper Hairline — `border`** (`#ddd2c0`, dark `rgba(245, 239, 230, 0.12)`) / **Deckle Edge — `border-strong`** (`#d9cebb`, dark `rgba(245, 239, 230, 0.22)`): Default and high-emphasis dividers.
- **Feedback & Identity:** `success` (`#3A7D5A` / `#5AAD7E`), `warning` (`#C4922D` / `#D4A844`), `danger` (`#b44a3a` / `#d46a5a`) with 14%–18% alpha soft backgrounds; `brand-onedrive` (`#0078d4`), `data-source-local` (`#64748b` / `#a8b3c1`), `data-source-webdav` (`#0f766e` / `#5cc8be`); `window-close-*` (`#c42b1c` / `#ffffff`) for Windows caption controls.

### Named Rules

**The Single Terracotta Voice Rule.** Spend solid `primary` fill on only one primary action per screen; secondary actions and chrome stay on neutral paper or ghost treatments.

**The Layered Paper Rule.** Light-mode cards step gently from `bg` (`#f5efe6`) to `bg-secondary` (`#f0e8db`) instead of stark `#ffffff` stacks; dark mode steps up from `#1f1b17` to `#2a2520`.

**The Semantic-Only Color Rule.** Consume colors exclusively via semantic tokens and `color-mix()` tints — never raw Tailwind palette classes or hardcoded hex values in components.

---

## Typography

**UI Sans Stack:** App surfaces use platform and Tailwind default sans-serif stacks (`"Segoe UI Variable", "Segoe UI", system-ui, sans-serif` on the Windows titlebar); reader prose uses reader-theme fonts independently.

### Hierarchy

- **Headline** (`font-semibold`, `20px`+, tight line-height `1.14`–`1.25`): Book detail titles and top-level headings.
- **Section Title** (`font-semibold` / `font-medium`, `16px`–`18px`): Settings groups, dialog titles, and mobile primary button labels.
- **Body & Controls** (`400` / `500`, desktop `14px` `text-sm`, mobile inputs `16px` `text-base`): Lists, form inputs, and body copy.
- **Label & Metadata** (`400` / `500`, `12px` `text-xs`, `ink-2`): Authors, format pills, progress percentages, and badges.

**The Two-Register Typography Rule.** Non-reading screens use calm system sans-serif with at most two font weights per view; literary serifs belong strictly inside the reading viewport.

---

## Layout

- **Grid & rhythm:** Desktop 4pt grid / 8pt major rhythm; mobile 8pt grid / 4pt micro-adjustments with 44pt–48pt touch targets using standard Tailwind spacing utilities (`p-4`, `gap-2`).
- **Desktop container queries:** Toolbar collapses sort labels at `540px` and search input at `360px`; book-detail hero stacks side extras at `900px`, compacts to two columns at `760px`, and switches to cover-backdrop header at `559px`; format table compacts progress bars at `440px`.
- **Reading surface:** `66ch` measure with `clamp(24px, 8vw, 96px)` horizontal margins; chrome never squeezes prose width.

---

## Elevation & Depth

Hierarchy relies on **tonal paper layering + hairlines**, reserving shadows for detached floating layers.

### Shadow Vocabulary

- **Micro-Lift (`shadow-xs`):** Subtle boundary definition on desktop outlined buttons and inputs.
- **Floating (`shadow-sm` / `shadow-md` / `shadow-lg`):** Dropdowns, popovers, dialogs, and sheets.
- **Focus & Scrims:** 3px translucent `primary` focus halo; backdrop `--overlay` (`0.22` / dark `0.38`) and `--overlay-strong` (`0.50` / dark `0.65`); on-cover dark scrims `--cover-scrim-rest` (`0.15`) and `--cover-scrim-hover` (`0.45`).

**The Receding Chrome Rule.** Controls recede while reading: desktop reflowable chrome adapts to the eight reader themes, while mobile overlays and fixed-layout PDF/CBZ viewers stay dark (`#110D0A` / `rgba(17, 13, 10, 0.82)`).

---

## Shapes

**Architectural softness** without mixing sharp corners and heavy pills in one view: desktop controls `6px` (`rounded-md`, `4px` `rounded-sm` in Windows caption bar), book cards `8px` (`rounded-lg`), badges `rounded-full`; mobile buttons and chips `rounded-full`, `FormTextField` and large round icon buttons `24px` (`rounded-3xl`).

---

## Components

- **Buttons (`my-reader/src/components/ui/button.tsx`, `my-reader-mobile/src/components/ui/button.tsx`):** Desktop `36px` height (`32px` compact toolbar) across `default`, `secondary`, `outline`, `ghost`, `destructive`; mobile `48px` pill `TouchableHighlight` (`44px`–`48px` icon targets), text-only `danger` in mobile forms, confirmation required for irreversible actions.
- **Inputs & Mobile Forms (`my-reader/src/components/ui/input.tsx`, `my-reader-mobile/src/components/ui/form-text-field.tsx`):** Desktop `36px` input with `--input` border and 3px focus ring; mobile `24px`-radius `surface` floating-label `FormTextField` on a strict **two-surface form layout** (no outer colored card wrappers), section-header add/fetch actions, and anchored native menus (`IosSelectMenu` on iOS).
- **Badges & Status (`my-reader/src/components/ui/badge.tsx`):** Pill badges and `FilterChip`; status banners pair semantic colors with `*-soft` tints.
- **Navigation & Headers:** Desktop `--sidebar` (`#ebe3d3` / `#2a2520`) and `0.6` unfocused Windows titlebar dimming; Android left-aligned `ANDROID_HEADER_TITLE_STYLE` with single `AndroidHeaderActions` per side and root-only sync toolbar entry.
- **Book Card & Reader Chrome:** `2:3` cover cards with dark gradient scrims and `#faf5ef` text; eight Thorium-aligned reader themes with receding controls.

---

## Do's and Don'ts

### Do:

- **Do** reserve `primary` (`#b5651d` / `#d4803a`) for the single primary action, progress indicator, or focus state per view.
- **Do** use semantic color tokens exclusively and run `pnpm sync:design-tokens` after editing `colors_and_type.css`.
- **Do** meet WCAG AA body text contrast and provide `prefers-reduced-motion: reduce` fallbacks for non-essential motion.
- **Do** keep mobile forms to two surfaces (page ground + `FormTextField`) composed with shared `Button` and native menus.

### Don't:

- **Don't** use raw Tailwind palette utilities (`bg-black`, `text-white`, `emerald-500`) or hardcoded hex values in components.
- **Don't** stack bright `#ffffff` cards in light mode or wrap mobile inputs in extra colored cards.
- **Don't** use more than two font weights per non-reading screen or apply serif/novelty fonts to app UI.
- **Don't** let reader chrome, sync indicators, or secondary delete actions visually compete with prose.

---

## Decision Log

| Date | Decision | Rationale |
| --- | --- | --- |
| 2026-04-07 | Quiet editorial direction with split platform layers | Long-session readability plus native OS ergonomics |
| 2026-04-23 | YAML frontmatter synced from `colors_and_type.css` | Single machine-readable color source of truth |
| 2026-06-27 | Scope design system strictly to semantic colors | Delegate spacing, radii, type scale, and shadows to Tailwind / NativeWind |
| 2026-12-23 | Align with Impeccable spec and `.impeccable/design.json` | Establish `"The Quiet Editorial Study"` North Star and resolve prose color drift |
