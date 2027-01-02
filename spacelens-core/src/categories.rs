use crate::models::FileCategory;

/// Classify a file extension (lowercased, without leading dot) into a visual category.
pub fn classify_extension(ext: &str) -> FileCategory {
    match ext {
        // Video & Motion
        "mp4" | "mkv" | "mov" | "avi" | "wmv" | "webm" | "flv" | "m4v" | "mpg" | "mpeg"
        | "m2ts" | "mts" | "vob" | "ogv" | "3gp" | "divx" | "asf" | "usm" | "bik" | "bk2"
        | "prproj" | "aep" | "braw" | "r3d" | "dav" | "mxf" => FileCategory::Video,

        // Images & Design
        "jpg" | "jpeg" | "png" | "gif" | "webp" | "heic" | "heif" | "avif" | "bmp" | "tiff"
        | "tif" | "svg" | "ico" | "cur" | "dds" | "tga" | "ktx" | "ktx2" | "psd" | "psb"
        | "ai" | "fig" | "sketch" | "raw" | "cr2" | "cr3" | "nef" | "arw" | "dng" | "exr"
        | "hdr" | "blend" | "fbx" | "gltf" | "glb" | "stl" | "3ds" | "max" | "xcf" | "kra" => {
            FileCategory::Image
        }

        // Audio & Music
        "mp3" | "wav" | "flac" | "aac" | "ogg" | "opus" | "m4a" | "wma" | "aiff" | "alac"
        | "mid" | "midi" | "als" | "flp" | "awb" | "acb" | "wem" | "fsb" | "xwm" | "fuz"
        | "snd" | "mka" | "ape" | "wv" | "ac3" | "dts" => FileCategory::Audio,

        // Code & Dev
        "rs" | "js" | "jsx" | "ts" | "tsx" | "mjs" | "cjs" | "json" | "jsonc" | "jsonl"
        | "toml" | "yaml" | "yml" | "xml" | "html" | "htm" | "css" | "scss" | "sass" | "less"
        | "py" | "pyw" | "pyc" | "pyd" | "go" | "java" | "class" | "kt" | "kts" | "c" | "h"
        | "cpp" | "cc" | "cxx" | "hpp" | "hxx" | "cs" | "vb" | "fs" | "rb" | "php" | "swift"
        | "sql" | "sh" | "bash" | "zsh" | "ps1" | "psm1" | "bat" | "cmd" | "md" | "mdx"
        | "wasm" | "map" | "rlib" | "rmeta" | "lock" | "pdb" | "vue" | "svelte" | "astro"
        | "ipynb" | "o" | "obj" | "lib" | "a" | "so" | "dylib" | "ini" | "cfg" | "conf"
        | "env" | "gradle" | "cmake" | "lua" | "hlsl" | "glsl" | "wgsl" | "spv" => {
            FileCategory::Code
        }

        // AI & Models
        "safetensors" | "gguf" | "ggml" | "ckpt" | "pt" | "pth" | "onnx" | "lora" | "vae"
        | "mlx" | "tflite" | "joblib" | "tensor" | "trt" | "mlmodel" => FileCategory::Model,

        // Apps, Games & Executables
        "exe" | "msi" | "msix" | "appx" | "appxbundle" | "msixbundle" | "jar" | "apk" | "aab"
        | "ipa" | "dmg" | "appimage" | "deb" | "rpm" | "flatpak" | "snap" | "archive"
        | "psarc" | "par" | "cpk" | "pak" | "ucas" | "utoc" | "vpk" | "gcf" | "ncf" | "bsa"
        | "ba2" | "esp" | "esm" | "esl" | "wad" | "pk3" | "pk4" | "rpf" | "pck" | "vdf"
        | "acf" | "manifest" | "big" | "bnk" | "cas" | "sb" | "toc" | "fpk" | "upk"
        | "uasset" | "umap" | "ubulk" | "uexp" | "xp3" | "rpa" | "unity3d" | "assets"
        | "ress" | "resource" | "bundle" | "forge" | "bdt" | "bhd" | "dcx" | "gpk" | "mpq"
        | "casc" | "idx" | "vpp_pc" | "str2_pc" | "saa" | "sar" | "bar" | "dat2" | "rfa"
        | "sc2map" | "w3x" | "w3m" | "nds" | "nsp" | "xci" | "cia" | "rvz" | "chd" | "pbp" => {
            FileCategory::App
        }

        // Archives & Disk Images
        "zip" | "minizip" | "7z" | "rar" | "tar" | "gz" | "tgz" | "bz2" | "tbz2" | "xz"
        | "txz" | "zst" | "zstd" | "lz4" | "lzma" | "lzo" | "br" | "iso" | "img" | "cue"
        | "nrg" | "mdf" | "vhd" | "vhdx" | "vmdk" | "vdi" | "ova" | "ovf" | "qcow2" | "cab"
        | "wim" | "esd" | "swm" | "squashfs" | "asar" | "nupkg" | "whl" | "crate" => {
            FileCategory::Archive
        }

        // Documents & Data
        "pdf" | "doc" | "docx" | "xls" | "xlsx" | "ppt" | "pptx" | "txt" | "rtf" | "csv"
        | "tsv" | "odt" | "ods" | "odp" | "epub" | "mobi" | "azw3" | "cbz" | "cbr" | "db"
        | "sqlite" | "sqlite3" | "duckdb" | "parquet" | "feather" | "arrow" | "avro" | "orc"
        | "log" | "one" | "pst" | "ost" | "eml" | "msg" | "mbox" | "vcf" | "ics" => {
            FileCategory::Document
        }

        // System, Runtime, Shader Caches & Partial Downloads
        "sys" | "dll" | "mui" | "etl" | "evtx" | "dat" | "bin" | "cat" | "inf" | "drv"
        | "ocx" | "cpl" | "efi" | "nls" | "dmp" | "mdmp" | "hdmp" | "pf" | "regtrans-ms"
        | "blf" | "edb" | "winmd" | "man" | "mum" | "sdb" | "msc" | "lnk" | "url" | "reg"
        | "cer" | "crt" | "pem" | "key" | "pfx" | "nvph" | "nvp" | "nvc" | "nvd" | "nvg"
        | "dxvk-cache" | "vkd3d-proton" | "cache" | "shader" | "shd" | "pso" | "part"
        | "crdownload" | "opdownload" | "download" | "incomplete" | "aria2" | "tmp" | "temp"
        | "bak" | "old" | "swp" | "swo" | "chk" | "gid" | "thumbs" => FileCategory::System,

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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn classifies_ai_game_cache_and_archive_extensions() {
        assert_eq!(classify_extension("safetensors"), FileCategory::Model);
        assert_eq!(classify_extension("gguf"), FileCategory::Model);
        assert_eq!(classify_extension("ckpt"), FileCategory::Model);
        assert_eq!(classify_extension("onnx"), FileCategory::Model);

        assert_eq!(classify_extension("archive"), FileCategory::App);
        assert_eq!(classify_extension("psarc"), FileCategory::App);
        assert_eq!(classify_extension("par"), FileCategory::App);
        assert_eq!(classify_extension("cpk"), FileCategory::App);
        assert_eq!(classify_extension("ucas"), FileCategory::App);
        assert_eq!(classify_extension("utoc"), FileCategory::App);

        assert_eq!(classify_extension("usm"), FileCategory::Video);
        assert_eq!(classify_extension("awb"), FileCategory::Audio);

        assert_eq!(classify_extension("nvph"), FileCategory::System);
        assert_eq!(classify_extension("dxvk-cache"), FileCategory::System);
        assert_eq!(classify_extension("part"), FileCategory::System);
        assert_eq!(classify_extension("crdownload"), FileCategory::System);

        assert_eq!(classify_extension("minizip"), FileCategory::Archive);
        assert_eq!(classify_extension("zst"), FileCategory::Archive);
        assert_eq!(classify_extension("ts"), FileCategory::Code);

        for ext in ["msgpack", "pkl", "pickle", "h5", "hdf5", "npy", "npz", "pb"] {
            assert_eq!(classify_extension(ext), FileCategory::Other);
        }
    }
}
