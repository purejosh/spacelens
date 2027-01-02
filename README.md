# SpaceLens

**A fast, calm, frosted-glass disk space analyzer.**

<img width="2383" height="1508" alt="image" src="https://github.com/user-attachments/assets/ec7cd054-825b-45e3-bd3c-0734d15403ef" />

SpaceLens shows you what's eating your drive — quickly — and lets you clean up or offload files without the cluttered, dated look of traditional disk analyzers.

## Features

### Fast & Responsive
- **Direct NTFS MFT scanning on Windows** — reads the Master File Table directly instead of walking folders one by one, so full-volume scans finish in seconds.
- **Accurate on large, fragmented files** — properly accounts for heavily fragmented files (such as modern game installs), sparse files, and compressed files, plus 4K-sector NVMe drives.
- **Automatic fallback** — non-NTFS drives and non-elevated runs seamlessly switch to a fast parallel directory scan, with a clear status indicator in the bottom bar.
- **Never freezes on launch** — the window opens and responds immediately while scanning runs in the background. Results stream into the treemap and folder tree as they arrive, and you can cancel a scan anytime without leaving partial data behind.
- **Live drive awareness** — detects newly connected drives (such as USB drives) with a bottom-right quick-scan notification. If a drive you're viewing is unplugged, SpaceLens keeps your current scan on screen with a read-only snapshot banner instead of kicking you out.

### Clean, Visual & Customizable
- **Interactive squarified treemap** — crisp HiDPI rounded tiles with nested folder frames, dominant-category coloring (including **AI & Models**, **System & Cache**, games, media, archives, and more), hover tooltips, smooth zoom/drill-down, and breadcrumb history.
- **Synced folder tree & resizable split view** — hovering or selecting in the treemap highlights, expands, and scrolls the matching row in the sortable tree (and vice versa). Switch between **Split**, **Treemap**, and **Tree** layouts from **Settings**.
- **Instant search & unified filtering** — press `/` or `Ctrl+K` to open the search overlay with built-in syntax help (`*.iso`, `>1gb`, `ext:vhdx`). Results narrow smoothly with zero lag and stay in sync with the **File Types** inspector tab.
- **Customizable themes** — choose from a selection of Light, Dark, and special themes via the swatch picker in **Settings**. On Windows, the default **Light** and **Dark** themes read your desktop accent color once at startup and adjust contrast automatically for legibility.
- **Frameless window & flexible UI scaling** — integrated **Settings, Minimize, Maximize, Close** controls, automatic window sizing on first launch to fit your display, and an internal **60%–200% UI scale** multiplier slider (on top of your OS scaling) with quick zoom shortcuts.

### Safe Deletion
- **OS-native Trash / Recycle Bin** — right-click → **Delete**, or select one or more items (`Ctrl+Click` for multi-select) and press **`Del`**.
- **Safe by default** — the confirmation dialog shows the exact item count and total size and keeps **Cancel** focused by default.
- **Resilient batch handling** — locked files or permission errors are reported per item without aborting the rest of your cleanup, and the treemap updates immediately with reclaimed space. Permanent deletion is only offered after an explicit second prompt if Trash is unavailable.

### Archive & Restore
- **Multiple archive targets** — configure external drives, secondary disks, or SMB/NFS network shares from **Targets** inside the **Archived** tab with friendly labels. SpaceLens initializes a managed `spacelens/` subfolder with a `README.txt` and `.spacelens-target` marker inside each target.
- **One-click archiving** — right-click any file or folder → **Archive to →** (single click when one target is set; submenu when multiple are configured). SpaceLens mirrors the original folder structure inside your target (for example, `D:\Games\Title` → `<target>\spacelens\D\Games\Title`).
- **Verified, resumable transfers** — copies stream to a temporary file first, verify exact file count and byte size, finalize the move, and only then remove the source. Both **Archive** and **Restore** support **Pause**, **Resume**, and **Cancel** with mid-file byte-offset resume and head/tail integrity verification (showing a **`Verifying…`** status while checking resume points on slower disks or SMB shares).
- **Live progress & Active Transfers modal** — smooth row-edge progress bars (left-to-right for archives, **right-to-left** for restores), a dedicated **Actions** split button on every row, and an **Active Transfers** modal showing combined progress across concurrent jobs, live transfer speed, and paused/interrupted entries ready to resume or clean up. Closing the app during an active transfer prompts before interrupting.
- **Dedicated Archived view & direct cleanup** — tracks only items archived through SpaceLens (it never scans unrelated files on your targets). You can **Restore** items back (with **Overwrite**, **Merge**, or **Restore Elsewhere** prompts if the destination already exists) or **Delete** archived items directly — including automatic cleanup of empty scaffold folders and accurate SMB/NFS messaging when no Recycle Bin exists.
- **Health checks for offline & missing archives** — automatically refreshes when you open the **Archived** tab (or via **Refresh Health**). Clearly separates **Offline Root** (disconnected drive or unreachable share — safely disables Restore and Break Association) from **Missing** items, grouped in a collapsible **Missing / Broken** section where you can clear stale tracking records with **Break Association**.

> **SMB tip on Windows:** If a password-protected SMB target appears **Offline**, make sure its credentials are saved in **Windows Credential Manager** so SpaceLens can reach it outside Explorer.

## Right-Click Actions

- **Explorer view:** Zoom into folder, Open in Explorer, Copy full path, Archive to…, Filter by extension, and Delete.
- **Archived view:** Restore, Pause / Resume / Cancel, Delete, Break Association (for missing items), **Open Path →** (`Source Path` / `Target Path`), and **Copy Path →** (`Source Path` / `Target Path`).

## Requirements

- **Windows 10 / 11** or **Linux** (X11 / Wayland; `gio` recommended for Trash).
- On Windows, **Run as Administrator** to enable the fastest direct NTFS MFT scan. Non-elevated runs still work using the automatic fallback scanner.

## Install

Download the latest unzipped Windows installer (`.exe`) from the **[Releases](https://github.com/purejosh/spacelens/releases)** page. New versions install as an in-place upgrade without requiring a manual uninstall first.

> On Windows, builds aren't code-signed yet, so SmartScreen may show *"More info → Run anyway"*.

## Keyboard Shortcuts

| Key | Action |
| --- | --- |
| `Del` | Move selected item(s) to OS Trash / Recycle Bin (with confirmation) |
| `Ctrl+Click` | Toggle multi-select |
| `/` or `Ctrl+K` | Open search overlay (`*.iso`, `>1gb`, `ext:mp4`) |
| `Backspace` | Go up one folder |
| `Alt + ←` / `Mouse Back` | Go back in folder history (or return from Archived) |
| `Alt + →` / `Mouse Forward` | Go forward in folder history |
| `Ctrl + +` / `Ctrl + -` | Increase / decrease UI scale |
| `Ctrl + 0` | Reset UI scale to 100% |
| `Esc` | Clear search / filter / close dialog |

Click the **SpaceLens** logo in the top-left corner anytime to view version info and project links in the **About** dialog.

## Links & Support

- Website: [purejosh.net](https://purejosh.net)
- Issues & feature requests: [GitHub Issues](https://github.com/purejosh/spacelens/issues)
- Support development (optional): [Buy Me a Coffee](https://buymeacoffee.com/purejosh)

## License

Copyright © 2027 purejosh. All rights reserved.

SpaceLens is distributed under the **SpaceLens Proprietary Source-Available License (All Rights Reserved)** — see [LICENSE](LICENSE) for full terms.
