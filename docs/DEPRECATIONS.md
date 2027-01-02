# Deprecations & Planned Breaking Changes (`1.0.0`)

Internal compatibility shims, legacy identifiers, and temporary structures slated for removal or breaking changes at `1.0.0`.

## Cleaned Up in `0.8.0`

- **Theme ID `'cyberpunk'` → `'edgerunner'`**: Renamed across `ThemeMode`, `THEME_LIST`, `CATEGORY_META`, `tokens.css`, `global.css`, and components. No compatibility alias remains.
- **No-op theme copy abstraction (`src/lib/themeCopy.ts`)**: Removed completely along with `copy` props across all UI components.
- **Stale CSS selector `[data-theme='cyberpunk'] .tree-header`**: Replaced with `[data-theme='edgerunner'] .tree-header-row`.
- **Health refresh wrapper `refresh_archive_health()`**: Removed from `spacelens-core/src/archive.rs`; callers use `refresh_archive_health_with_active()` directly.
- **Non-pauseable wrapper `archive_item()`**: Confirmed already removed from `spacelens-core/src/archive.rs`.

## Remaining

- **Local repo folder name (`canopy/`)**: Development workspace directory still reflects the pre-rename prototype name.
- **Pre-`0.6.0` SQLite schema migration ([spacelens-core/src/archive.rs](file:///spacelens-core/src/archive.rs))**: Kept temporarily so existing pre-`0.6.0` installs upgrade cleanly; revisit for `1.0.0` with a `user_version` migration table.
- **Legacy non-`spacelens/` target root fallback in `prune_empty_archive_parents`**: Kept temporarily for pre-`0.5.0` archive roots.
- **Checkpoint-less `0.5.x` partial resume verification**: Kept temporarily because verifying head+tail SHA-256 on partial files without a checkpoint row provides extra safety.
