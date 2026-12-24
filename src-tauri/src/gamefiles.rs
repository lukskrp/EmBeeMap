// Bounded, path-safe game text file and PK3 I/O for the FA authoring core.
// Parsing and validation stay in TypeScript; this module only reads, scans,
// hashes and writes bytes.

use base64::Engine as _;
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::fs::{self, File};
use std::io::{Read, Write};
use std::path::{Component, Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

pub const MAX_GAMETEXT_BYTES: u64 = 4 * 1024 * 1024;
const MAX_WRITE_BYTES: u64 = 64 * 1024 * 1024;
const MAX_SCAN_ENTRIES_PER_ARCHIVE: usize = 250_000;

/// Must stay in sync with RECOGNIZED_TEXT_EXTENSIONS in src/lib/gameData/profile.ts.
pub const RECOGNIZED_TEXT_EXTENSIONS: &[&str] = &[
    "mbch", "mbtc", "siege", "team", "scl", "npc", "sab", "veh", "vwp",
    "jkb", "shader", "dat", "wpn", "itm", "efx", "ent", "cfg", "txt",
];

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct TextEntry {
    pub path: String,
    pub bytes: u64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ArchiveScan {
    pub path: String,
    pub file_name: String,
    pub entries: Vec<TextEntry>,
    pub assets: Vec<String>,
    pub total_entries: usize,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GameProfileScan {
    pub root: String,
    pub loose: Vec<TextEntry>,
    pub loose_assets: Vec<String>,
    pub archives: Vec<ArchiveScan>,
    pub errors: Vec<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GameTextRead {
    pub path: String,
    pub bytes_base64: String,
    pub sha256: String,
    pub bytes: usize,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GameTextWrite {
    pub path: String,
    pub bytes: usize,
    pub sha256: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GameTextHash {
    pub path: String,
    pub bytes: u64,
    pub sha256: String,
}

fn sha256_bytes(bytes: &[u8]) -> String {
    let mut hasher = Sha256::new();
    hasher.update(bytes);
    hasher.finalize().iter().map(|b| format!("{b:02x}")).collect()
}

fn extension_lower(path: &str) -> String {
    Path::new(path)
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_ascii_lowercase())
        .unwrap_or_default()
}

fn is_text_extension(ext: &str) -> bool {
    RECOGNIZED_TEXT_EXTENSIONS.contains(&ext)
}

fn is_indexed_asset(low: &str) -> bool {
    let ext = extension_lower(low);
    if low.starts_with("models/") && matches!(ext.as_str(), "glm" | "md3" | "mdr" | "ase" | "obj" | "skin") {
        return true;
    }
    if (low.starts_with("sound/") || low.starts_with("music/"))
        && matches!(ext.as_str(), "wav" | "mp3" | "ogg")
    {
        return true;
    }
    if (low.starts_with("gfx/") || low.starts_with("models/"))
        && matches!(ext.as_str(), "tga" | "jpg" | "jpeg" | "png")
        && low.contains("icon")
    {
        return true;
    }
    false
}

fn normalize_entry_path(input: &str) -> Result<String, String> {
    let replaced = input.replace('\\', "/");
    let trimmed = replaced.trim();
    if trimmed.is_empty() || trimmed.starts_with('/') || trimmed.contains('\0') {
        return Err("invalid entry path".into());
    }
    let mut parts: Vec<&str> = Vec::new();
    for segment in trimmed.split('/') {
        if segment.is_empty() || segment == "." {
            continue;
        }
        if segment == ".." || segment.contains(':') {
            return Err("path escapes root".into());
        }
        parts.push(segment);
    }
    if parts.is_empty() {
        return Err("invalid entry path".into());
    }
    Ok(parts.join("/"))
}

fn resolve_under_root(root: &str, relative: &str) -> Result<PathBuf, String> {
    if Path::new(relative).is_absolute()
        || Path::new(relative)
            .components()
            .any(|c| matches!(c, Component::Prefix(_) | Component::RootDir | Component::ParentDir))
    {
        return Err("path must be relative to the profile root".into());
    }
    let canonical_root = fs::canonicalize(root).map_err(|e| format!("open root {root}: {e}"))?;
    if !canonical_root.is_dir() {
        return Err(format!("not a directory: {root}"));
    }
    let normalized = normalize_entry_path(relative)?;
    let joined = canonical_root.join(normalized.split('/').collect::<PathBuf>());
    let canonical = fs::canonicalize(&joined).map_err(|e| format!("open {normalized}: {e}"))?;
    if !canonical.starts_with(&canonical_root) {
        return Err("path escapes root".into());
    }
    if !canonical.is_file() {
        return Err(format!("not a file: {normalized}"));
    }
    Ok(canonical)
}

fn resolve_loose_path(root: Option<&str>, path: &str) -> Result<PathBuf, String> {
    if path.trim().is_empty() {
        return Err("path is required".into());
    }
    match root {
        Some(root) => {
            let canonical_root = fs::canonicalize(root).map_err(|e| format!("open root {root}: {e}"))?;
            if !canonical_root.is_dir() {
                return Err(format!("not a directory: {root}"));
            }
            let candidate = if Path::new(path).is_absolute() {
                fs::canonicalize(path).map_err(|e| format!("open {path}: {e}"))?
            } else {
                resolve_under_root(root, path)?
            };
            if !candidate.starts_with(&canonical_root) {
                return Err("path escapes root".into());
            }
            if !candidate.is_file() {
                return Err(format!("not a file: {path}"));
            }
            Ok(candidate)
        }
        None => {
            let candidate = fs::canonicalize(path).map_err(|e| format!("open {path}: {e}"))?;
            if !candidate.is_file() {
                return Err(format!("not a file: {path}"));
            }
            Ok(candidate)
        }
    }
}

fn clamp_max(max_bytes: Option<u64>) -> u64 {
    max_bytes.unwrap_or(MAX_GAMETEXT_BYTES).clamp(1, MAX_WRITE_BYTES)
}

fn read_bounded_file(path: &Path, max_bytes: u64) -> Result<Vec<u8>, String> {
    let metadata = fs::metadata(path).map_err(|e| format!("stat {}: {e}", path.display()))?;
    if metadata.len() > max_bytes {
        return Err(format!("file is {} bytes, exceeds limit of {max_bytes}", metadata.len()));
    }
    let file = File::open(path).map_err(|e| format!("open {}: {e}", path.display()))?;
    let mut buf = Vec::new();
    file.take(max_bytes + 1)
        .read_to_end(&mut buf)
        .map_err(|e| format!("read {}: {e}", path.display()))?;
    if buf.len() as u64 > max_bytes {
        return Err(format!("file exceeds limit of {max_bytes} bytes"));
    }
    Ok(buf)
}

fn read_zip_entry(pk3_path: &Path, entry: &str, max_bytes: u64) -> Result<Vec<u8>, String> {
    let normalized = normalize_entry_path(entry)?;
    let file = File::open(pk3_path).map_err(|e| format!("open {}: {e}", pk3_path.display()))?;
    let mut archive = zip::ZipArchive::new(file).map_err(|e| format!("zip {}: {e}", pk3_path.display()))?;
    let mut found: Option<usize> = None;
    for i in 0..archive.len() {
        let name = {
            let f = archive.by_index(i).map_err(|e| e.to_string())?;
            f.name().replace('\\', "/")
        };
        if name == normalized {
            found = Some(i);
            break;
        }
        if found.is_none() && name.eq_ignore_ascii_case(&normalized) {
            found = Some(i);
        }
    }
    let index = found.ok_or_else(|| format!("entry not found in {normalized}"))?;
    let file = archive.by_index(index).map_err(|e| e.to_string())?;
    if file.size() > max_bytes {
        return Err(format!("entry is {} bytes, exceeds limit of {max_bytes}", file.size()));
    }
    let mut buf = Vec::new();
    file.take(max_bytes + 1)
        .read_to_end(&mut buf)
        .map_err(|e| format!("read {normalized}: {e}"))?;
    if buf.len() as u64 > max_bytes {
        return Err(format!("entry exceeds limit of {max_bytes} bytes"));
    }
    Ok(buf)
}

fn scan_archive_file(path: &Path, relative: &str) -> Result<ArchiveScan, String> {
    let file = File::open(path).map_err(|e| format!("open {}: {e}", path.display()))?;
    let mut archive = zip::ZipArchive::new(file).map_err(|e| format!("zip {}: {e}", path.display()))?;
    let total_entries = archive.len();
    let mut entries = Vec::new();
    let mut assets = Vec::new();
    for i in 0..total_entries.min(MAX_SCAN_ENTRIES_PER_ARCHIVE) {
        let f = archive.by_index(i).map_err(|e| format!("{} entry {i}: {e}", path.display()))?;
        let name = f.name().replace('\\', "/");
        if name.ends_with('/') {
            continue;
        }
        let entry_ext = extension_lower(&name);
        if is_text_extension(&entry_ext) {
            entries.push(TextEntry { path: name, bytes: f.size() });
        } else {
            let low = name.to_ascii_lowercase();
            if is_indexed_asset(&low) {
                assets.push(name);
            }
        }
    }
    entries.sort_by(|a, b| a.path.to_ascii_lowercase().cmp(&b.path.to_ascii_lowercase()));
    assets.sort_by(|a, b| a.to_ascii_lowercase().cmp(&b.to_ascii_lowercase()));
    assets.dedup_by(|a, b| a.eq_ignore_ascii_case(b));
    Ok(ArchiveScan {
        path: relative.to_string(),
        file_name: path.file_name().and_then(|n| n.to_str()).unwrap_or("?").to_string(),
        entries,
        assets,
        total_entries,
    })
}

/// Scan a profile root for recognized text files inside PK3 archives and as
/// loose files, plus cheap category entries for the asset index.
#[tauri::command]
pub async fn scan_game_profile(root: String) -> Result<GameProfileScan, String> {
    tokio::task::spawn_blocking(move || {
        let canonical_root = fs::canonicalize(&root).map_err(|e| format!("open root {root}: {e}"))?;
        if !canonical_root.is_dir() {
            return Err(format!("not a directory: {root}"));
        }
        let mut loose = Vec::new();
        let mut loose_assets = Vec::new();
        let mut archives = Vec::new();
        let mut errors = Vec::new();

        for entry in walkdir::WalkDir::new(&canonical_root).follow_links(false) {
            let entry = match entry {
                Ok(e) => e,
                Err(e) => {
                    errors.push(format!("scan error: {e}"));
                    continue;
                }
            };
            if !entry.file_type().is_file() {
                continue;
            }
            let path = entry.path();
            let relative = match path.strip_prefix(&canonical_root) {
                Ok(p) => p.to_string_lossy().replace('\\', "/"),
                Err(_) => continue,
            };
            let ext = extension_lower(&relative);
            if ext == "pk3" {
                match scan_archive_file(path, &relative) {
                    Ok(archive) => archives.push(archive),
                    Err(e) => errors.push(e),
                }
            } else if is_text_extension(&ext) {
                loose.push(TextEntry {
                    path: relative.clone(),
                    bytes: entry.metadata().map(|m| m.len()).unwrap_or(0),
                });
            } else {
                let low = relative.to_ascii_lowercase();
                if is_indexed_asset(&low) {
                    loose_assets.push(relative);
                }
            }
        }
        loose.sort_by(|a, b| a.path.to_ascii_lowercase().cmp(&b.path.to_ascii_lowercase()));
        loose_assets.sort_by(|a, b| a.to_ascii_lowercase().cmp(&b.to_ascii_lowercase()));
        archives.sort_by(|a, b| a.path.to_ascii_lowercase().cmp(&b.path.to_ascii_lowercase()));
        Ok(GameProfileScan {
            root: canonical_root.to_string_lossy().into_owned(),
            loose,
            loose_assets,
            archives,
            errors,
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Scan one selected PK3 archive under a profile root.
#[tauri::command]
pub async fn scan_gametext_pk3(root: String, pk3: String) -> Result<ArchiveScan, String> {
    tokio::task::spawn_blocking(move || {
        let pk3_path = resolve_under_root(&root, &pk3)?;
        let relative = normalize_entry_path(&pk3)?;
        scan_archive_file(&pk3_path, &relative)
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Scan the top-level recognized text files in a selected folder.
#[tauri::command]
pub async fn scan_gametext_folder(folder: String) -> Result<Vec<TextEntry>, String> {
    tokio::task::spawn_blocking(move || {
        let canonical = fs::canonicalize(&folder).map_err(|e| format!("open folder {folder}: {e}"))?;
        if !canonical.is_dir() {
            return Err(format!("not a directory: {folder}"));
        }
        let mut out = Vec::new();
        for entry in fs::read_dir(&canonical).map_err(|e| format!("read {}: {e}", canonical.display()))? {
            let entry = entry.map_err(|e| e.to_string())?;
            let metadata = fs::symlink_metadata(entry.path()).map_err(|e| e.to_string())?;
            if !metadata.file_type().is_file() {
                continue;
            }
            let path = entry.path();
            let name = path.file_name().and_then(|n| n.to_str()).unwrap_or("").to_string();
            if is_text_extension(&extension_lower(&name)) {
                out.push(TextEntry { bytes: metadata.len(), path: name });
            }
        }
        out.sort_by(|a, b| a.path.to_ascii_lowercase().cmp(&b.path.to_ascii_lowercase()));
        Ok(out)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn read_gametext_file(
    root: Option<String>,
    path: String,
    max_bytes: Option<u64>,
) -> Result<GameTextRead, String> {
    tokio::task::spawn_blocking(move || {
        let resolved = resolve_loose_path(root.as_deref(), &path)?;
        let bytes = read_bounded_file(&resolved, clamp_max(max_bytes))?;
        Ok(GameTextRead {
            path: resolved.to_string_lossy().into_owned(),
            bytes_base64: base64::engine::general_purpose::STANDARD.encode(&bytes),
            sha256: sha256_bytes(&bytes),
            bytes: bytes.len(),
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn read_gametext_entry(
    root: String,
    pk3: String,
    entry: String,
    max_bytes: Option<u64>,
) -> Result<GameTextRead, String> {
    tokio::task::spawn_blocking(move || {
        let pk3_path = resolve_under_root(&root, &pk3)?;
        let bytes = read_zip_entry(&pk3_path, &entry, clamp_max(max_bytes))?;
        Ok(GameTextRead {
            path: normalize_entry_path(&entry)?,
            bytes_base64: base64::engine::general_purpose::STANDARD.encode(&bytes),
            sha256: sha256_bytes(&bytes),
            bytes: bytes.len(),
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn write_gametext_file(
    path: String,
    data_base64: String,
    overwrite: Option<bool>,
) -> Result<GameTextWrite, String> {
    tokio::task::spawn_blocking(move || {
        let bytes = base64::engine::general_purpose::STANDARD
            .decode(data_base64.as_bytes())
            .map_err(|e| format!("decode base64: {e}"))?;
        if bytes.len() as u64 > MAX_WRITE_BYTES {
            return Err(format!("write exceeds limit of {MAX_WRITE_BYTES} bytes"));
        }
        let target = PathBuf::from(&path);
        let file_name = target
            .file_name()
            .and_then(|n| n.to_str())
            .ok_or("path needs a file name")?
            .to_string();
        if file_name == "." || file_name == ".." {
            return Err("invalid file name".into());
        }
        let parent = target.parent().ok_or("path needs a parent directory")?;
        let canonical_parent = fs::canonicalize(parent).map_err(|e| format!("open directory {}: {e}", parent.display()))?;
        if !canonical_parent.is_dir() {
            return Err(format!("not a directory: {}", parent.display()));
        }
        let final_path = canonical_parent.join(&file_name);
        if final_path.exists() && final_path.is_dir() {
            return Err(format!("destination is a directory: {}", final_path.display()));
        }
        if final_path.exists() && overwrite != Some(true) {
            return Err(format!("destination exists: {}; pass overwrite=true", final_path.display()));
        }
        let nanos = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or(0);
        let tmp_path = canonical_parent.join(format!(".{file_name}.{}.{nanos}.tmp", std::process::id()));
        let write_result = (|| -> Result<(), String> {
            let mut f = File::create(&tmp_path).map_err(|e| format!("create {}: {e}", tmp_path.display()))?;
            f.write_all(&bytes).map_err(|e| format!("write {}: {e}", tmp_path.display()))?;
            f.sync_all().map_err(|e| format!("sync {}: {e}", tmp_path.display()))?;
            drop(f);
            fs::rename(&tmp_path, &final_path).map_err(|e| format!("rename {}: {e}", final_path.display()))?;
            Ok(())
        })();
        if let Err(e) = write_result {
            let _ = fs::remove_file(&tmp_path);
            return Err(e);
        }
        Ok(GameTextWrite {
            path: final_path.to_string_lossy().into_owned(),
            bytes: bytes.len(),
            sha256: sha256_bytes(&bytes),
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn hash_gametext_file(
    root: Option<String>,
    path: String,
) -> Result<GameTextHash, String> {
    tokio::task::spawn_blocking(move || {
        let resolved = resolve_loose_path(root.as_deref(), &path)?;
        let mut file = File::open(&resolved).map_err(|e| format!("open {}: {e}", resolved.display()))?;
        let mut hasher = Sha256::new();
        let mut total = 0u64;
        let mut buf = [0u8; 64 * 1024];
        loop {
            let n = file.read(&mut buf).map_err(|e| format!("read {}: {e}", resolved.display()))?;
            if n == 0 {
                break;
            }
            total += n as u64;
            hasher.update(&buf[..n]);
        }
        let sha256: String = hasher.finalize().iter().map(|b| format!("{b:02x}")).collect();
        Ok(GameTextHash {
            path: resolved.to_string_lossy().into_owned(),
            bytes: total,
            sha256,
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir(name: &str) -> PathBuf {
        let nanos = SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos();
        let dir = std::env::temp_dir().join(format!("embeemap-gamefiles-{name}-{}-{nanos}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn write_pk3(path: &Path, entries: &[(&str, &[u8])]) {
        let file = File::create(path).unwrap();
        let mut zip = zip::ZipWriter::new(file);
        let options = zip::write::SimpleFileOptions::default();
        for (name, bytes) in entries {
            zip.start_file(*name, options).unwrap();
            zip.write_all(bytes).unwrap();
        }
        zip.finish().unwrap();
    }

    #[test]
    fn scans_and_reads_loose_and_pk3_text() {
        let dir = temp_dir("scan");
        let char_dir = dir.join("ext_data").join("mb2").join("character");
        fs::create_dir_all(&char_dir).unwrap();
        fs::write(char_dir.join("Loose.mbch"), b"ClassInfo\n{\n\tname \"Loose\"\n}\n").unwrap();
        let pk3 = dir.join("MBII").join("test.pk3");
        fs::create_dir_all(pk3.parent().unwrap()).unwrap();
        write_pk3(&pk3, &[
            ("ext_data/mb2/teamconfig/TestTeam.mbtc", b"name \"Test Team\"\nClasses\n{\n\tclass1 Loose\n}\n"),
            ("models/players/loose/icon_test.jpg", b"not-a-real-image"),
            ("sound/weapons/test.wav", b"not-a-real-sound"),
            ("textures/test/skip.jpg", b"skip"),
        ]);

        let scan = tauri::async_runtime::block_on(scan_game_profile(dir.to_string_lossy().into_owned())).unwrap();
        assert_eq!(scan.loose.len(), 1);
        assert!(scan.loose[0].path.eq_ignore_ascii_case("ext_data/mb2/character/Loose.mbch"));
        assert_eq!(scan.archives.len(), 1);
        assert_eq!(scan.archives[0].path, "MBII/test.pk3");
        assert!(scan.archives[0].entries.iter().any(|e| e.path == "ext_data/mb2/teamconfig/TestTeam.mbtc"));
        assert!(scan.archives[0].assets.iter().any(|a| a == "models/players/loose/icon_test.jpg"));
        assert!(scan.archives[0].assets.iter().any(|a| a == "sound/weapons/test.wav"));
        assert!(!scan.archives[0].assets.iter().any(|a| a == "textures/test/skip.jpg"));

        let loose = tauri::async_runtime::block_on(read_gametext_file(
            Some(dir.to_string_lossy().into_owned()),
            "ext_data/mb2/character/Loose.mbch".into(),
            None,
        )).unwrap();
        let decoded = base64::engine::general_purpose::STANDARD.decode(&loose.bytes_base64).unwrap();
        assert_eq!(decoded, b"ClassInfo\n{\n\tname \"Loose\"\n}\n");
        assert_eq!(loose.sha256, sha256_bytes(&decoded));

        let one_archive = tauri::async_runtime::block_on(scan_gametext_pk3(
            dir.to_string_lossy().into_owned(), "MBII/test.pk3".into())).unwrap();
        assert_eq!(one_archive.entries.len(), 1);
        assert_eq!(one_archive.path, "MBII/test.pk3");
        let folder = tauri::async_runtime::block_on(scan_gametext_folder(
            char_dir.to_string_lossy().into_owned())).unwrap();
        assert_eq!(folder.len(), 1);
        assert_eq!(folder[0].path, "Loose.mbch");

        let packed = tauri::async_runtime::block_on(read_gametext_entry(
            dir.to_string_lossy().into_owned(),
            "MBII/test.pk3".into(),
            "EXT_DATA\\MB2\\TEAMCONFIG\\TESTTEAM.MBTC".into(),
            None,
        )).unwrap();
        assert_eq!(packed.path, "EXT_DATA/MB2/TEAMCONFIG/TESTTEAM.MBTC");
        assert!(packed.bytes > 0);

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn rejects_escapes_oversize_and_writes_atomically() {
        let dir = temp_dir("safety");
        fs::write(dir.join("small.txt"), b"hello").unwrap();
        fs::write(dir.join("large.txt"), vec![b'a'; 100]).unwrap();
        let root = dir.to_string_lossy().into_owned();

        let escape = tauri::async_runtime::block_on(read_gametext_file(
            Some(root.clone()), "../outside.txt".into(), None));
        assert!(escape.is_err());

        // Absolute paths outside the root are rejected as well.
        let outside = std::env::temp_dir().join("outside-embeemap-test.txt");
        fs::write(&outside, b"nope").unwrap();
        let alias = tauri::async_runtime::block_on(read_gametext_file(
            Some(root.clone()), outside.to_string_lossy().into_owned(), None));
        let _ = fs::remove_file(&outside);
        assert!(alias.is_err());

        let oversize = tauri::async_runtime::block_on(read_gametext_file(
            Some(root.clone()), "large.txt".into(), Some(10)));
        assert!(oversize.is_err());

        let out = dir.join("out.txt");
        let write = tauri::async_runtime::block_on(write_gametext_file(
            out.to_string_lossy().into_owned(),
            base64::engine::general_purpose::STANDARD.encode(b"written\n"),
            None,
        )).unwrap();
        assert_eq!(write.bytes, 8);
        assert_eq!(fs::read(&out).unwrap(), b"written\n");
        let refused = tauri::async_runtime::block_on(write_gametext_file(
            out.to_string_lossy().into_owned(),
            base64::engine::general_purpose::STANDARD.encode(b"second\n"),
            Some(false),
        ));
        assert!(refused.is_err());
        let replaced = tauri::async_runtime::block_on(write_gametext_file(
            out.to_string_lossy().into_owned(),
            base64::engine::general_purpose::STANDARD.encode(b"second\n"),
            Some(true),
        )).unwrap();
        assert_eq!(replaced.bytes, 7);
        assert_eq!(fs::read(&out).unwrap(), b"second\n");
        let hash = tauri::async_runtime::block_on(hash_gametext_file(
            Some(root.clone()), "out.txt".into())).unwrap();
        assert_eq!(hash.sha256, replaced.sha256);
        assert_eq!(hash.bytes, 7);

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn scans_opt_in_game_root() {
        let Ok(root) = std::env::var("EMBEE_FA_GAME_ROOT") else {
            return;
        };
        let scan = tauri::async_runtime::block_on(scan_game_profile(root)).unwrap();
        assert!(!scan.archives.is_empty(), "expected at least one PK3");
        let text_entries: usize = scan.archives.iter().map(|a| a.entries.len()).sum();
        assert!(text_entries > 0, "expected recognized text entries");
        assert!(scan.archives.iter().any(|a| a.entries.iter().any(|e| e.path.to_ascii_lowercase().ends_with(".mbch"))));
        eprintln!("game root scan: {} archives, {} text entries, {} asset entries, {} errors",
            scan.archives.len(), text_entries,
            scan.archives.iter().map(|a| a.assets.len()).sum::<usize>(), scan.errors.len());
    }

    #[test]
    fn normalizes_and_validates_entry_paths() {
        assert_eq!(normalize_entry_path("a\\b/c.txt").unwrap(), "a/b/c.txt");
        assert!(normalize_entry_path("../a.txt").is_err());
        assert!(normalize_entry_path("/absolute.txt").is_err());
        assert!(normalize_entry_path("a/../b.txt").is_err());
        assert!(normalize_entry_path("").is_err());
        assert_eq!(RECOGNIZED_TEXT_EXTENSIONS.len(), 18);
    }
}
