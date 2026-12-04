<p align="center">
  <img src="./assets/logo.png" width="160" alt="PaperMoon Lord Logres Logo" />
</p>

<h1 align="center">PaperMoon</h1>

<p align="center">
  <a href="./README.md">简体中文</a> | English | <a href="./README.ja.md">日本語</a>
</p>

**PaperMoon** is a native macOS (Apple Silicon and Intel) ADB background automation studio for *Fate/Grand Order* (FGO), built with **Tauri v2, React 19, TypeScript, and Rust**.

It drives Android emulators through in-memory ADB screen capture and touch injection, so farming runs in the background without taking over your mouse cursor or window focus. The interface pairs a cobalt-paper light theme with a midnight-cobalt dark theme, keeping daily controls on the main canvas and moving rare parameters into secondary drawers.

---

## Features

### 1. Battle Script Planner
- **Party & Slot Binding**: Maps directly to in-game slots 1 to 6 and the support slot, with fuzzy search across Chinese names, Japanese names, and common community nicknames.
- **Dynamic Turn Timeline (Turn 1..N)**: Add or remove turns freely without locking scripts to 3 waves. Sequence Servant skills, single-target buffs, branching skills, Mystic Code skills, Order Change swaps (with live frontline tracking), and Command Spells. Configure overflow turns to auto-cleanup or pause for takeover.
- **Sacrifice & Guts Tracking**: Automatically handles Arash and Chen Gong frontline exits, including Guts checks, so replacement Servants inherit the right skill slots.
- **NP Chains & Color + Character Card Picking**: Reads NP gauges, configures NP firing order, and picks follow-up command cards by Color (Buster, Arts, Quick) plus frontline Servant slot priority and optional Brave Chain preference.
- **AP Refill & Saint Quartz Safety Lock**: Stop after a target run count or event CE drop count, refill AP with Gold, Silver, Bronze, or Blue Apples, and drain remaining natural AP. Saint Quartz refills stay locked by default and require explicit confirmation in Settings.
- **Built-in Presets & JSON I/O**: Ships with 3 ready-to-use 3-turn presets plus JSON import (with automatic migration for legacy `waves` files), export, and duplication.

### 2. Decoupled Support Matcher
- Covers all 10 class tabs (`ALL`, the seven standard classes, `Extra`, and `Mix`), including right-shifted recommended support buttons in main story quests.
- Maintains separate ordered candidate queues for Servants and Craft Essences and matches their combinations during runs. Each candidate can use its synced official face icon or a custom cropped PNG template override.
- Supports MLB green star detection, `10/10/10` active skill verification, Append skills 1 to 5 checks, friend-only filtering, and refresh cooldown retries.

### 3. Emulator Connection & Dual-Channel Vision Workbench
- Auto-detects MuMu Player Pro (`16384+`), BlueStacks (`5555+` and `hd-adb`), Homebrew `android-platform-tools`, and Android SDK paths, with automatic TCP port probing.
- Streams frames via raw RGBA `adb exec-out screencap` (falling back to PNG automatically) with zero emulator disk writes, paired with a dual-channel classifier: fast HSV anchors inside combat, and native macOS Apple Vision OCR for CN/JP menus and popups.
- Includes live frame preview, 90-degree rotation correction, ultrawide/notch black-bar cropping, 16:9 coordinate normalization, a visual coordinate & ROI calibration overlay, and local screenshot upload for offline verification.
- Interactive ROI cropper lets you drag directly on a live capture to save Servant portrait or Craft Essence templates.

### 4. Lottery & FP / CE Bomb Pipelines
- **Lottery Automation**: Fast 10x/100x spins, automatic box reset when empty, and automatic stop when the present box fills up (real-device calibration slated for M2).
- **FP Gacha & CE Bomb**: Continuous Friend Point 10-pulls plus press-and-drag multi-row CE Bomb feeding.

### 5. CN / JP Full Catalog Sync & Drop Rates
- One-click sync with Atlas Academy CN and JP exports for full Servants (including real skill targeting metadata and official faces) and Craft Essences, with optional HTTP / SOCKS5 proxy support.
- Quick lookup for optimal Free Quest drop rates and AP efficiency across common bronze, silver, and gold ascension materials.

### 6. Engine Settings & Zip Patch Bundles
- Configure first-run speed-up, tap delays, disconnect recovery, crash restart, and randomized tap jitter.
- Import or export `.zip` bundles containing presets and Craft Essence templates without manual extraction.

---

## Download

### Option 1: Prebuilt macOS Installer (Recommended)
1. Download the latest `PaperMoon_<version>_aarch64.dmg` (Apple Silicon) or `x64.dmg` (Intel) from [Releases](https://github.com/COLORSN-99/PaperMoon/releases).
2. Open the `.dmg` and drag `PaperMoon.app` into your `Applications` folder.
3. Because community builds are not Apple-notarized, clear macOS quarantine if Gatekeeper blocks the first launch:
   ```bash
   xattr -cr /Applications/PaperMoon.app
   ```

### Option 2: Build from Source
```bash
git clone https://github.com/COLORSN-99/PaperMoon.git
cd PaperMoon
pnpm install
pnpm release
```
Release bundles are written to `src-tauri/target/release/bundle/macos/PaperMoon.app` and `src-tauri/target/release/bundle/dmg/`.

---

## Quick Start

1. **Set up ADB**
   - If you use **MuMu Player Pro**, PaperMoon detects its bundled `adb` automatically.
   - For other Android emulators, install Android platform tools via Homebrew:
     ```bash
     brew install --cask android-platform-tools
     ```
2. **Connect an Emulator**
   - Open **Emulator & Vision** in the sidebar, enable ADB debugging in MuMu Player Pro (`127.0.0.1:16384`) or BlueStacks (`127.0.0.1:5555`), and click **Refresh Devices** or connect directly.
3. **Verify Capture, Overlay Calibration & Templates**
   - Click **Test Capture** and rotate 90 degrees if needed. Toggle **Coordinate & ROI Overlay** or upload a local PNG screenshot to verify button crosshairs and OCR recognition.
   - Sync the CN or JP catalog in **Archive & Drops**, then configure separate Servant and Craft Essence candidate queues in **Support Filter** (or crop custom PNG overrides).
4. **Configure a Script & Run**
   - Open **Battle Script Planner**, pick a built-in 3T preset or build your own `Turn 1..N` sequence with Color + Character card priority, and save.
   - Turn off in-game battle voice subtitles so captions do not cover frontline NP bars.
   - Click **Start Farming** in the top bar and monitor live engine logs in the bottom terminal bar.

---

## Development

### Prerequisites
- macOS 13 or later
- Node.js >= 20 and `pnpm`
- Rust toolchain (`rustup` / `cargo`)

### Common Commands

| Command | Purpose |
| --- | --- |
| `pnpm dev:app` | Launches an isolated `PaperMoon Dev.app` (`com.papermoon.app.dev`) connected to Vite HMR. Edits under `src/` hot-reload without rebuilding the app bundle; edits under `src-tauri/` trigger incremental Rust rebuilds and relaunch automatically. |
| `pnpm dev:app:ui` | Launches `PaperMoon Dev.app` with frontend HMR only (no Rust file watcher). |
| `pnpm dev:web` | Runs the Vite frontend alone at `http://127.0.0.1:1421` with browser mock data. |
| `pnpm release` | Builds production `.app` and `.dmg` installers. |
| `pnpm build` | Runs TypeScript checks and Vite production build. |
| `pnpm test` | Runs Vitest frontend unit tests. |
| `cargo test --manifest-path src-tauri/Cargo.toml` | Runs Rust backend unit tests. |

### Project Layout

```text
PaperMoon/
├── assets/                     # Project logo artwork (Lord Logres)
├── src/                        # React 19 + TypeScript frontend
│   ├── App.tsx                 # Main window shell, navigation rail, and state
│   ├── bridge.ts               # Tauri IPC wrapper with browser mock fallback
│   ├── types.ts                # Shared domain types
│   ├── theme.ts                # Light / Dark theme controller
│   ├── themes/hermes-theme.css # Astryx custom cobalt theme & material tokens
│   ├── index.css               # Surface textures, hardware tabs, and base styles
│   └── components/             # 7 feature panels, top bar, stage plate, and log terminal
├── src-tauri/                  # Rust + Tauri v2 backend
│   ├── tauri.conf.json         # Production bundle config
│   ├── tauri.dev.conf.json     # Isolated dev bundle config (points at local Vite HMR)
│   ├── swift/papermoon_ocr.swift # Native macOS Apple Vision OCR helper compiled at build time
│   └── src/
│       ├── lib.rs              # Tauri entry point and registered IPC commands
│       ├── adb.rs              # MuMu / BlueStacks ADB discovery, raw RGBA capture, touch input
│       ├── catalog.rs          # Atlas Academy CN / JP Servant & CE sync and face cache
│       ├── ocr.rs              # Pluggable OcrEngine trait and CN/JP screen classifier
│       ├── vision.rs           # 16:9 normalization, dual-channel classifier, card picking, overlay
│       ├── engine.rs           # GUI-decoupled Turn 1..N, support, and Saint Quartz lock engine
│       ├── storage.rs          # Local persistence with isolated dev/release directories
│       ├── data.rs             # Static Servant, Mystic Code, and drop rate data
│       └── models.rs           # Backend domain structs
└── scripts/
    └── dev-desktop.mjs         # Split frontend HMR + automatic Rust incremental dev daemon
```

### Extension Points
- **Styling & Themes**: Edit design tokens in `src/themes/hermes-theme.css` and texture classes in `src/index.css`; prefer `@astryxdesign/core` components for interactive controls.
- **IPC Commands**: Register new `#[tauri::command]` handlers in `src-tauri/src/lib.rs` and mirror them with browser fallbacks in `src/bridge.ts`.
- **Vision & Automation**: Extend image matching in `src-tauri/src/vision.rs` and state-machine routines in `src-tauri/src/engine.rs`.

---

## Notice & License

- PaperMoon is intended for personal study and macOS desktop automation research. Use responsibly and comply with the game's terms of service.
- Licensed under the [MIT License](./LICENSE).
