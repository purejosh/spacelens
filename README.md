# Canopy

A fast, calm, frosted-glass disk space analyzer inspired by WizTree — built with **Tauri v2**, **Rust**, and **React / TypeScript**.

## Highlights

- **Blazing-fast NTFS `$MFT` scanner (`canopy-core`)**:
  - Direct Win32 raw volume access (`\\.\C:` + `FSCTL_GET_NTFS_VOLUME_DATA`) with 4 MiB sequential reads across `$MFT` data runs.
  - Full Update Sequence Array (USA) fixup verification, signed delta data-run decoding, Win32 vs. DOS 8.3 namespace selection, resident & non-resident `$DATA` parsing, and O(n) arena tree reconstruction.
  - Transparent parallel directory walker fallback (`rayon`) for non-NTFS volumes or non-elevated runs.
- **Frosted-glass macOS / Arc-inspired UI**:
  - Clean **Light** & **Dark** mode toggle (`T` key or toolbar pill) with translucent surfaces, hairline borders, and harmonious HSL category tones.
  - **HiDPI Squarified Treemap** with soft rounded cushion tiles, nested folder frames, hover elevation, rich floating tooltip, smooth zoom/drill-down, and right-click context menu.
  - **Bidirectionally synced Folder Tree Table**: hovering or clicking any treemap tile highlights, expands, and scrolls the matching row into view (and vice versa), with sortable columns and inline proportional usage bars.
  - **File Type Breakdown & Instant Search**: click any category or `.ext` to cross-filter the entire treemap, or search with globs and size thresholds (`*.iso`, `>1gb`, `ext:vhdx`).

## Project Structure

```text
canopy/
├── canopy-core/          # Pure-Rust NTFS MFT parser + parallel walker + tree builder
│   └── src/
│       ├── ntfs_mft.rs   # Real NTFS $MFT binary parser & Win32 volume reader
│       ├── walk_fallback.rs
│       ├── tree_builder.rs
│       ├── drives.rs
│       ├── categories.rs
│       └── models.rs
├── src-tauri/            # Tauri v2 Windows desktop shell wired to canopy-core
└── src/                  # React 19 + TypeScript + Vanilla CSS frontend
    ├── components/       # TopBar, CapacityBar, Treemap, TreeTable, InspectorRail, ContextMenu
    ├── lib/              # Squarified layout engine, categories, tree/search utils, IPC adapter
    ├── data/             # Realistic NTFS preview datasets for browser dev mode
    └── styles/           # Light/dark frosted-glass design tokens & layout CSS
```

## Running Locally

### Frontend Preview (macOS / Linux / Windows)
```bash
npm install
npm run dev
```
Outside of Tauri, Canopy automatically loads three realistic Windows NTFS preview volumes (`C:`, `D:`, `E:`) so you can explore the treemap, sorting, search, filtering, and themes right in the browser.

### Rust Scanner Core Tests
```bash
cd canopy-core
cargo test
```

### Windows Desktop Build (Tauri v2)
1. Ensure Rust, Node 20+, and WebView2 / Visual Studio Build Tools are installed on Windows.
2. Add app icons under `src-tauri/icons/` (or run `npx @tauri-apps/cli icon <your-icon.png>`).
3. Run:
   ```bash
   npx @tauri-apps/cli dev     # Development window
   npx @tauri-apps/cli build   # Production Windows installer (.msi / .exe)
   ```
   > **Tip**: Run Canopy as **Administrator** on Windows to enable direct raw `\\.\X:` NTFS `$MFT` scanning. Without elevation, Canopy automatically falls back to its multi-threaded `rayon` directory walker.

## Keyboard Shortcuts

| Key | Action |
| --- | --- |
| `/` or `Ctrl+K` | Focus search (`*.iso`, `>1gb`, `ext:mp4`) |
| `Backspace` | Go up one folder |
| `Alt + ←` | Go back in zoom history |
| `T` | Toggle light / dark theme |
| `Esc` | Clear search / filter / close menu |
