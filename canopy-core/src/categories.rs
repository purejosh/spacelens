use crate::models::FileCategory;

/// Classify a file extension (lowercased, without leading dot) into a visual category.
pub fn classify_extension(ext: &str) -> FileCategory {
    match ext {
        // Video & Motion
        "mp4" | "mkv" | "mov" | "avi" | "wmv" | "webm" | "flv" | "m4v" | "mpg" | "mpeg"
        | "ts" | "m2ts" | "prproj" | "aep" | "braw" | "r3d" => FileCategory::Video,

        // Images & Design
        "jpg" | "jpeg" | "png" | "gif" | "webp" | "heic" | "heif" | "avif" | "bmp" | "tiff"
        | "tif" | "svg" | "ico" | "psd" | "ai" | "fig" | "sketch" | "raw" | "cr2" | "cr3"
        | "nef" | "arw" | "dng" | "exr" | "hdr" | "blend" => FileCategory::Image,

        // Audio & Music
        "mp3" | "wav" | "flac" | "aac" | "ogg" | "opus" | "m4a" | "wma" | "aiff" | "alac"
        | "mid" | "midi" | "als" | "flp" => FileCategory::Audio,

        // Code & Dev
        "rs" | "js" | "jsx" | "mjs" | "cjs" | "json" | "toml" | "yaml" | "yml" | "xml"
        | "html" | "css" | "scss" | "sass" | "less" | "py" | "go" | "java" | "kt" | "c"
        | "h" | "cpp" | "cc" | "hpp" | "cs" | "rb" | "php" | "swift" | "sql" | "sh" | "ps1"
        | "bat" | "md" | "mdx" | "wasm" | "map" | "rlib" | "rmeta" | "lock" | "pdb"
        | "tsx" | "vue" | "svelte" | "ipynb" | "o" | "obj" | "lib" | "a" => FileCategory::Code,

        // Apps, Games & Executables
        "exe" | "msi" | "msix" | "appx" | "pak" | "ucas" | "utoc" | "vpk" | "gcf" | "bsa"
        | "ba2" | "esp" | "esm" | "wad" | "unity3d" | "assets" | "ress" | "jar" | "apk"
        | "dmg" | "appimage" => FileCategory::App,

        // Archives & Disk Images
        "zip" | "7z" | "rar" | "tar" | "gz" | "bz2" | "xz" | "zst" | "iso" | "img" | "vhd"
        | "vhdx" | "vmdk" | "ova" | "qcow2" | "cab" | "wim" | "esd" => FileCategory::Archive,

        // Documents & Data
        "pdf" | "doc" | "docx" | "xls" | "xlsx" | "ppt" | "pptx" | "txt" | "rtf" | "csv"
        | "tsv" | "odt" | "ods" | "epub" | "mobi" | "db" | "sqlite" | "sqlite3" | "parquet"
        | "feather" | "log" | "one" => FileCategory::Document,

        // Windows System & Runtime
        "sys" | "dll" | "mui" | "etl" | "evtx" | "dat" | "bin" | "cat" | "inf" | "drv"
        | "ocx" | "cpl" | "efi" | "nls" | "tmp" | "dmp" | "pf" | "regtrans-ms" | "blf" => {
            FileCategory::System
        }

        _ => FileCategory::Other,
    }
}

/// Extract a lowercase extension without the leading dot from a filename.
pub fn extract_extension(name: &str) -> Option<String> {
    let dot = name.rfind('.')?;
    if dot == 0 || dot == name.len() - 1 {
        return None;
    }
    let ext = &name[dot + 1..];
    if ext.len() > 16 || ext.contains(char::is_whitespace) {
        return None;
    }
    Some(ext.to_ascii_lowercase())
}
