# SpaceLens

A fast, calm, frosted-glass disk space analyzer — built with **Tauri v2**, **Rust**, and **React / TypeScript**.

## Highlights

- **Blazing-fast NTFS `$MFT` scanner (`spacelens-core`)**:
  - Direct Win32 raw volume access (`\\.\X:` + `FSCTL_GET_NTFS_VOLUME_DATA`) with 4 MiB sequential reads across `$MFT` data runs.
  - Merges MFT extension records (`base_ref != 0`) so heavily fragmented AAA game archives keep their true sizes, applies 512-byte USA fixups properly on 4K-native SSDs, and handles sparse/compressed allocated sizes.
  - Transparent parallel directory walker fallback (`rayon`) for non-NTFS volumes or non-elevated runs.
- **Non-blocking, cancellable streaming scans**:
  - First paint completes immediately with a skeleton layout before drive scanning begins on a background worker thread.
  - Partial results stream incrementally into the treemap and tree view, with an explicit `Scanning…` status pill and **Cancel** button (cancelling cleanly discards partial state).
- **Safe OS-native Trash Delete**:
  - Right-click → **Delete**, or select (`Ctrl+Click` for multi-select) + **`Del`**.
  - Confirmation dialog (`Delete N items (X GB)? [Cancel][Delete]`) keeps **Cancel** focused by default.
  - Moves to Windows **Recycle Bin** (`SHFileOperationW` + `FOF_ALLOWUNDO`) or Linux **FreeDesktop Trash** (`gio trash` / `~/.local/share/Trash/{files,info}` + mount `.Trash-$uid`). Reports errors per-item without aborting the batch, and only offers permanent deletion after an explicit second prompt if trash is unavailable.
- **Startup Windows accent color sync**:
  - Reads `HKCU\Software\Microsoft\Windows\DWM\AccentColor` (falling back to `ColorizationColor`) once asynchronously at launch and applies it with WCAG contrast adjustment against light/dark surfaces. No-op on non-Windows.
- **Frosted-glass Light & Dark UI**:
  - HiDPI squarified treemap with rounded cushion tiles, nested folder frames, dominant-category tinting, synced sortable folder tree table, file-type cross-filtering, and glob/size search (`*.iso`, `>1gb`, `ext:vhdx`).

## Project Structure

```text
spacelens/
├── spacelens-core/       # Pure-Rust NTFS MFT parser, parallel walker, OS trash, theme reader
├── src-tauri/            # Tauri v2 desktop shell wired to spacelens-core
└── src/                  # React 19 + TypeScript + Vanilla CSS frontend
```

## Keyboard Shortcuts

| Key | Action |
| --- | --- |
| `Del` | Move selected item(s) to OS Trash (with confirmation) |
| `Ctrl+Click` | Toggle multi-select |
| `/` or `Ctrl+K` | Focus search (`*.iso`, `>1gb`, `ext:mp4`) |
| `Backspace` | Go up one folder |
| `Alt + ←` | Go back in zoom history |
| `T` | Toggle light / dark theme |
| `Esc` | Clear search / filter / close dialog |

## Development

```bash
npm install
npm run dev
cd spacelens-core && cargo test
```
