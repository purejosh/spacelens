# SpaceLens

**A fast, calm, frosted-glass disk space analyzer.**

<img width="1702" height="1113" alt="SpaceLens screenshot" src="https://github.com/user-attachments/assets/861ef982-3a71-45b1-9836-a29419d84897" />

SpaceLens shows you what's eating your drive — quickly — and lets you clean up or offload files without the cluttered, dated look of traditional disk analyzers.

## Features

### Fast & Responsive
- **Direct NTFS MFT scanning on Windows** — reads the Master File Table directly instead of walking folders one by one, so full-volume scans finish in seconds.
- **Accurate on large, fragmented files** — properly accounts for heavily fragmented files (such as modern game installs), sparse files, and compressed files, plus 4K-sector NVMe drives.
- **Automatic fallback** — non-NTFS drives and non-elevated runs seamlessly switch to a fast parallel directory scan, with a clear status indicator in the bottom bar.
- **Never freezes on launch** — the window opens and responds immediately while scanning runs in the background. Results stream into the treemap and folder tree as they arrive, and you can cancel a scan anytime without leaving partial data behind.

### Clean & Visual
- **Interactive squarified treemap** — crisp HiDPI rounded tiles with nested folder frames, dominant-category coloring, hover tooltips, smooth zoom/drill-down, and breadcrumb history.
- **Synced folder tree & resizable split view** — hovering or selecting in the treemap highlights, expands, and scrolls the matching row in the sortable tree (and vice versa). Switch between **Split**, **Treemap**, and **Tree** layouts whenever you need focus.
- **File types, top files & instant search** — click any category or extension in the inspector rail to cross-filter everything on screen, jump straight to your largest files, or search with wildcards and size filters (`*.iso`, `>1gb`, `ext:vhdx`).
- **Light, Dark & Cyberpunk themes** — switch between Light, Dark, and Cyberpunk 2077 themes or Split/Treemap/Tree layouts anytime from **Settings** in the top right. On Windows, SpaceLens reads your desktop accent color once at startup for Light/Dark modes and adjusts contrast automatically so highlights stay legible.

### Safe Deletion
- **OS-native Trash / Recycle Bin** — right-click → **Delete**, or select one or more items (`Ctrl+Click` for multi-select) and press **`Del`**.
- **Safe by default** — the confirmation dialog shows the exact item count and total size and keeps **Cancel** focused by default.
- **Resilient batch handling** — locked files or permission errors are reported per item without aborting the rest of your cleanup, and the treemap updates immediately with reclaimed space. Permanent deletion is only offered after an explicit second prompt if Trash is unavailable.

### Archive & Restore
- **Multiple archive targets** — configure external drives, secondary disks, or SMB/NFS network shares from **Targets** inside the **Archived** tab with friendly labels.
- **One-click archiving** — right-click any file or folder → **Archive to →** (single click when one target is set; submenu when multiple are configured). SpaceLens mirrors the original folder structure inside your target (for example, `D:\Games\Title` → `<target>\D\Games\Title`).
- **Verified cross-volume moves** — copies stream to a temporary file first, verify exact file count and byte size, finalize the move, and only then remove the original. Any failure cleans up the temporary copy and leaves your original untouched.
- **Dedicated Archived view** — tracks only items archived through SpaceLens (it never scans unrelated files on your archive drives), with live transfer progress, original path, target label, size, date, and status.
- **Safe Restore & conflict handling** — restore items back to their original location with automatic verification. If something already exists there, SpaceLens prompts you to **Overwrite**, **Merge** (for folders), **Restore Elsewhere**, or **Cancel**.
- **Health checks for offline & missing archives** — automatically refreshes when you open the **Archived** tab (or via **Refresh Health**). Clearly separates **Offline Root** (disconnected drive or share — safely disables Restore and Break Association) from **Missing** items, grouped in a collapsible **Missing / Broken** section where you can remove stale tracking records with **Break Association**.

## Right-Click Actions

- **Explorer view**: Zoom into folder, Copy full path, Reveal in Explorer / file manager, Archive to…, Filter by extension, and Delete.
- **Archived view**: Restore, Break Association (for missing items), Copy original path, and Copy target path.

## Requirements

- **Windows 10 / 11** or **Linux** (X11 / Wayland).
- On Windows, **Run as Administrator** to enable the fastest direct NTFS MFT scan. Non-elevated runs still work using the automatic fallback scanner.

## Install

Download the latest installer from the **Releases** section of this repository.

> On Windows, because official builds may not be code-signed yet, SmartScreen may show *"More info → Run anyway"*.

## Keyboard Shortcuts

| Key | Action |
| --- | --- |
| `Del` | Move selected item(s) to OS Trash (with confirmation) |
| `Ctrl+Click` | Toggle multi-select |
| `/` or `Ctrl+K` | Focus search (`*.iso`, `>1gb`, `ext:mp4`) |
| `Backspace` | Go up one folder |
| `Alt + ←` / `Mouse Back` | Go back in folder history (or return from Archived) |
| `Alt + →` / `Mouse Forward` | Go forward in folder history |
| `Esc` | Clear search / filter / close dialog |

Click the **SpaceLens** logo in the top-left corner anytime to view version info in the **About** dialog.

## License

Copyright © 2027 purejosh. All rights reserved.

SpaceLens is distributed under the **SpaceLens Proprietary Source-Available License (All Rights Reserved)** — see [LICENSE](LICENSE) for full terms.
