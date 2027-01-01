# Deprecations & Planned Breaking Changes (`1.0.0`)

Internal compatibility shims, legacy identifiers, and temporary structures slated for removal or breaking changes at `1.0.0`.

## Themes & UI Identifiers

- **Theme ID `'cyberpunk'` → `'edgerunner'`**:
  - Current `ThemeMode` union ([src/types/disk.ts](file:///src/types/disk.ts)), `data-theme="cyberpunk"` selectors across [src/styles/tokens.css](file:///src/styles/tokens.css) and [src/styles/global.css](file:///src/styles/global.css), saved theme setting in `localStorage`, and `cyberpunk` palette key in [src/lib/categories.ts](file:///src/lib/categories.ts) still use `'cyberpunk'` while the UI label is **Edgerunner**.
  - At `1.0.0`, rename internal IDs, CSS selectors, and palette keys to `'edgerunner'` and drop `'cyberpunk'` compatibility (alongside the planned theme-system refactor).
- **No-op theme copy abstraction ([src/lib/themeCopy.ts](file:///src/lib/themeCopy.ts))**:
  - After reverting theme-specific functional copy in `0.6.3`, `getThemeCopy(theme)` always returns `STANDARD_COPY`.
  - Remove or fold directly into UI components / a lightweight theme metadata registry at `1.0.0` if themes remain purely visual + easter-egg based.
- **Stale CSS selector `[data-theme='cyberpunk'] .tree-header`**:
  - Line ~2519 in [src/styles/global.css](file:///src/styles/global.css) targets `.tree-header`, whereas the markup uses `.tree-header-row`. Remove or fix during the `1.0.0` theme cleanup.
- **Local repo folder name (`canopy/`)**:
  - Development workspace directory still reflects the pre-rename prototype name; standardize when packaging/release tooling is cleaned up.

## Archive & SQLite Compatibility Shims

- **Pre-`0.6.0` SQLite schema migration ([spacelens-core/src/archive.rs](file:///spacelens-core/src/archive.rs))**:
  - `open_db` still includes the table-rebuild migration for pre-`0.6.0` databases whose `archived_items.status` `CHECK` constraint lacked `'interrupted'`, plus legacy `0.5.x` partial-file resume handling when no `transfer_checkpoints` row exists.
  - Evaluate dropping the legacy rebuild path at `1.0.0` once pre-`0.6.0` installs are no longer supported (or gate behind a versioned `user_version` migration table).
- **Legacy non-`spacelens/` target root fallback in `prune_empty_archive_parents`**:
  - Keeps compatibility for targets created before the managed `spacelens/` subfolder layout (`README.txt` + `.spacelens-target`). Remove fallback if all supported targets are migrated.
- **Non-pauseable wrapper `archive_item()` ([spacelens-core/src/archive.rs](file:///spacelens-core/src/archive.rs))**:
  - Thin wrapper forwarding to `archive_item_resumable()` with a dummy `AtomicBool::new(false)` pause flag. Remove at `1.0.0` and call `archive_item_resumable()` directly.
- **Health refresh wrapper `refresh_archive_health()` ([spacelens-core/src/archive.rs](file:///spacelens-core/src/archive.rs))**:
  - Thin wrapper without active transfer IDs. Consolidate into the active-aware variant at `1.0.0`.
