# PaperMoon — Hermes Agent Cobalt × Astryx Design System (`DESIGN.md`)

## 1. Brand & Aesthetic DNA
- **Reference**: Nous Research **Hermes Agent** official website (`https://hermes-agent.nousresearch.com/`) & embedded Hermes Desktop UI — Swiss editorial brutalism anchored by Electric Cobalt (`#0000f2`), archival cool paper (`#f2f2f2`) + studio white (`#ffffff`), condensed `Oswald` display headings paired with `Mona Sans` neo-grotesque UI typography, razor-crisp `2px`–`4px` architectural radii, cobalt-tinted hairline rules, and a deep cobalt-navy terminal console (`#0c0d36`).
- **Dark Companion**: Hermes Agent Dark Mode (`html[data-marketing-theme="dark"]`) — deep midnight obsidian-indigo (`#111226` rail, `#181931` workspace), crisp `#f2f2f2` white headings, silver-lavender `#a4a8cb` secondary ink, and electric cobalt `#334bff` / `#809bff` signal accents.
- **Anti-patterns banned**: No black-purple gradients, no glassmorphic blur cards, no nested card-in-card boxes, no rounded bubbly pills, no marketing hero banners inside workspace views.

## 2. Typography
- **Font Pairing (100% local via `@fontsource`, matching `hermes-agent.nousresearch.com`)**:
  - Display / Headings / Wordmark: `"Oswald", "PingFang SC", "Hiragino Sans GB", sans-serif` (weights `300`, `400`, `500`, upright condensed, tight tracking `-0.01em`).
  - UI Body & Controls: `"Mona Sans Variable", "Mona Sans", "PingFang SC", -apple-system, BlinkMacSystemFont, sans-serif`.
  - Section Eyebrows: `11px`, uppercase, `letter-spacing: 0.11em`, colored with `--color-text-accent` (`#0000f2` light / `#809bff` dark) like `#1 CONNECT` / `PINNED` / `RECENTS`.
  - Technical / Monospace / Counters: `"SF Mono", ui-monospace, Menlo, Monaco, monospace` + `font-variant-numeric: tabular-nums`.

## 3. Astryx Custom Theme Tokens (`src/themes/hermes-theme.css`)
Scoped via `@layer astryx-theme` on `[data-astryx-theme="hermes"]`, switching cleanly between `html[data-theme="light"]` and `html[data-theme="dark"]` using `light-dark(...)`:
- `--color-background-body`: `light-dark(#f2f2f2, #111226)`
- `--color-background-surface`: `light-dark(#ffffff, #181931)`
- `--color-background-muted`: `light-dark(#ebedf7, #212345)`
- `--color-text-primary`: `light-dark(#0b0c2a, #f2f2f2)`
- `--color-text-secondary`: `light-dark(#53577a, #a4a8cb)`
- `--color-accent` (Hermes Electric Cobalt): `light-dark(#0000f2, #334bff)`
- `--color-text-accent`: `light-dark(#0000f2, #809bff)`
- `--color-on-accent`: `#f2f2f2`
- `--color-border`: `light-dark(rgba(0, 0, 242, 0.12), rgba(255, 255, 255, 0.10))`
- `--hermes-console`: `light-dark(#0c0d36, #0a0b1e)` (dark cobalt terminal footer, matching `.hw-install-terminal-body`)
- `--hermes-signal`: `#edff45` (Hermes chartreuse accent, strictly <1% live running dot on dark console)
- Sharp radii: `--radius-sm: 2px`, `--radius-md: 2px`, `--radius-lg: 4px`, `--radius-xl: 6px`.

## 4. Component Architecture (Astryx L1 + Level-1 → Level-2 Distillation)
- **Primary L1 Component Library**: `@astryxdesign/core` (`Button`, `Drawer`, `DrawerHeader`, `DropdownMenu`, `Collapsible`, `Switch`, `Divider`).
- **Level-1 Main Canvas Rule**: Every panel surfaces ONLY primary daily workflow controls in clean hairline-separated editorial rows; secondary CRUD, calibration, templates, advanced policies, and diagnostics live inside Astryx `Drawer`, `DropdownMenu`, and `Collapsible` disclosures.
