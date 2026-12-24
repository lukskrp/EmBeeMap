// Minimal Tauri v2 shell: window + q3map2 sidecar spawn + compile-log streaming.
// Windows-only v1: q3map2.exe shipped via bundle.resources (see tauri.conf.json).

mod gamefiles;

use base64::Engine as _;
use serde::Serialize;
use std::io::Read;
use std::path::PathBuf;
use std::process::Stdio;
use tauri::{Emitter, Manager};
use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::process::Command;

/// Resolve q3map2: bundled next to resources first, then PATH.
/// (No hard `resources` mapping in tauri.conf.json so `cargo check`/dev builds
/// work without the binary; drop q3map2.exe beside the app or on PATH.)
fn resolve_q3map2(app: &tauri::AppHandle) -> PathBuf {
    if let Ok(res) = app.path().resource_dir() {
        let bundled = res.join("bin").join("q3map2.exe");
        if bundled.is_file() {
            return bundled;
        }
    }
    if let Ok(exe) = std::env::current_exe() {
        let beside = exe.parent().unwrap_or(std::path::Path::new(".")).join("q3map2.exe");
        if beside.is_file() {
            return beside;
        }
    }
    PathBuf::from("q3map2.exe") // fall back to PATH; spawn errors stay descriptive
}
#[tauri::command]
async fn compile_map(
    app: tauri::AppHandle,
    map_path: String,
    profile: String,
    cwd: Option<String>,
) -> Result<String, String> {
    let q3map2 = resolve_q3map2(&app);

    // Stage selection is explicit: this q3map2 build rejects bare "-meta -vis
    // -light" combos ("Unknown option") and silently compiles meta-only.
    // Run one sidecar invocation per stage, in order, aborting on failure.
    // NOTE: -meta never writes a .prt portal file, so -vis is unavailable in
    // every profile (it errors on the missing .prt). Small maps play fine
    // without vis; the engine simply renders all surfaces.
    // -fs_game points at a staging dir the editor fills with engine-safe JPGs
    // (never MBII: stock MBAssets3 shaders abort this q3map2 build at parse).
    let base: Vec<String> = vec![
        "-game".into(),
        "ja".into(),
        "-fs_basepath".into(),
        cwd.clone().unwrap_or_else(|| ".".into()),
        "-fs_game".into(),
        "EmBeeMap".into(),
    ];
    let stages: Vec<Vec<String>> = match profile.as_str() {
        "fast" => vec![vec!["-bsp".into(), "-meta".into()]],
        "test" => vec![vec!["-bsp".into(), "-meta".into()], vec!["-light".into(), "-fast".into()]],
        _ => vec![
            vec!["-bsp".into(), "-meta".into()],
            vec!["-light".into()],
        ],
    };

    let cwd_dir = cwd.unwrap_or_else(|| ".".into());
    for stage in &stages {
        let mut full: Vec<String> = base.clone();
        full.extend(stage.clone());
        full.push(map_path.clone());
        let mut command = Command::new(&q3map2);
        command.args(&full);
        // q3map2 resolves -game ja assets and writes maps/<name>.bsp relative to cwd.
        if !cwd_dir.trim().is_empty() {
            command.current_dir(&cwd_dir);
        }
        let mut child = command
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .map_err(|e| format!("failed to spawn q3map2 (looked for {q3map2:?}): {e}. Place q3map2.exe beside the app or on PATH."))?;

        let stdout = child.stdout.take().ok_or("no stdout")?;
        let mut lines = BufReader::new(stdout).lines();
        while let Ok(Some(line)) = lines.next_line().await {
            let _ = app.emit("q3map2-log", line);
        }
        let status = child.wait().await.map_err(|e| e.to_string())?;
        if !status.success() {
            return Err(format!("q3map2 {} exited with {status}", stage.join(" ")));
        }
    }
    Ok("compile finished".into())
}

/// BSP -> .map decompile (F3 extraction mechanic): runs the user's q3map2
/// with the F3-frozen flags (`-convert -format map -game ja`; JKA BSPs are
/// RBSP v1, which convert rejects without `-game ja`). Streams the same
/// `q3map2-log` events as compile. Output lands next to the input as
/// `<stem>_converted.map`; the returned path is verified to exist.
#[tauri::command]
async fn convert_bsp(app: tauri::AppHandle, bsp_path: String, format: String) -> Result<String, String> {
    let q3map2 = resolve_q3map2(&app);
    let mut command = tokio::process::Command::new(&q3map2);
    command
        .args(["-convert", "-format", &format, "-game", "ja", &bsp_path])
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    let mut child = command.spawn().map_err(|e| {
        format!("failed to spawn q3map2 (looked for {q3map2:?}): {e}. Place q3map2.exe beside the app or on PATH")
    })?;
    let stdout = child.stdout.take().ok_or("no stdout")?;
    let mut lines = BufReader::new(stdout).lines();
    while let Ok(Some(line)) = lines.next_line().await {
        let _ = app.emit("q3map2-log", line);
    }
    let status = child.wait().await.map_err(|e| e.to_string())?;
    if !status.success() {
        return Err(format!("q3map2 convert exited with {status}"));
    }
    let input = std::path::Path::new(&bsp_path);
    let stem = input
        .file_stem()
        .and_then(|s| s.to_str())
        .ok_or("cannot derive an output name from the .bsp path")?;
    let out = input
        .parent()
        .unwrap_or(std::path::Path::new("."))
        .join(format!("{stem}_converted.map"));
    if !out.is_file() {
        return Err(format!("convert finished but {} is missing", out.display()));
    }
    Ok(out.to_string_lossy().into_owned())
}

#[derive(Serialize)]
struct Pk3Scan {
    file: String,
    textures: Vec<String>,
    shaders: Vec<String>,
    models: Vec<String>,
    audio: Vec<String>,
    total: usize,
}

#[derive(Serialize)]
struct AssetRootScan {
    pk3s: Vec<Pk3Scan>,
}

/// List texture/shader entries inside every .pk3 under `root` (recursive).
/// Only central-directory names are read — no decompression — so this stays fast.
#[tauri::command]
async fn scan_asset_root(root: String) -> Result<AssetRootScan, String> {
    let root_path = PathBuf::from(&root);
    if !root_path.is_dir() {
        return Err(format!("not a directory: {root}"));
    }
    let root_path_owned = root_path.clone();
    tokio::task::spawn_blocking(move || {
        let mut pk3s = Vec::new();
        for entry in walkdir::WalkDir::new(&root_path_owned).into_iter().filter_map(|e| e.ok()) {
            let path = entry.path().to_path_buf();
            if !path.is_file() {
                continue;
            }
            let is_pk3 = path.extension().and_then(|e| e.to_str()).map(|e| e.eq_ignore_ascii_case("pk3")).unwrap_or(false);
            if !is_pk3 {
                continue;
            }
            let file = std::fs::File::open(&path).map_err(|e| format!("open {}: {e}", path.display()))?;
            let mut archive = zip::ZipArchive::new(file).map_err(|e| format!("zip {}: {e}", path.display()))?;
            let mut textures = Vec::new();
            let mut shaders = Vec::new();
            let mut models = Vec::new();
            let mut audio = Vec::new();
            let total = archive.len();
            for i in 0..total {
                let f = archive.by_index(i).map_err(|e| e.to_string())?;
                let name = f.name().to_string();
                let low = name.to_lowercase();
                // Brush textures (textures/) plus image references used by shaders,
                // .siege objgfx/mapgraphic and the browser (gfx/, models/).
                let image = (low.starts_with("textures/") || low.starts_with("gfx/") || low.starts_with("models/"))
                    && (low.ends_with(".jpg") || low.ends_with(".jpeg") || low.ends_with(".png") || low.ends_with(".tga"));
                if image {
                    textures.push(name);
                } else if low.starts_with("scripts/") && low.ends_with(".shader") {
                    shaders.push(name);
                } else if low.starts_with("models/")
                    && (low.ends_with(".md3") || low.ends_with(".glm") || low.ends_with(".ase")
                        || low.ends_with(".obj") || low.ends_with(".mdr") || low.ends_with(".skin"))
                {
                    // Imported-model geometry + .skin sidecars (session index, pack-on-demand).
                    models.push(name);
                } else if (low.starts_with("music/") || low.starts_with("sound/"))
                    && (low.ends_with(".mp3") || low.ends_with(".ogg") || low.ends_with(".wav"))
                {
                    // Scenario audio: worldspawn.music + roundover win/defeat stingers.
                    audio.push(name);
                }
            }
            pk3s.push(Pk3Scan {
                file: path.file_name().and_then(|n| n.to_str()).unwrap_or("?").to_string(),
                textures,
                shaders,
                models,
                audio,
                total,
            });
        }
        pk3s.sort_by(|a, b| a.file.cmp(&b.file));
        Ok(AssetRootScan { pk3s })
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Read one file out of a .pk3 under `root`, base64-encoded. Both joins are
/// contained to `root` (rejects `..` escapes) and inner must be a plain relative path.
#[tauri::command]
async fn read_asset_file(root: String, pk3: String, inner: String) -> Result<String, String> {
    if inner.contains("..") || inner.starts_with('/') || inner.starts_with('\\') || pk3.contains("..") || pk3.contains('/') || pk3.contains('\\') {
        return Err("path rejected".into());
    }
    let root_path = PathBuf::from(&root);
    // Resolve the pk3 by file name (scan may have found it in a subdir).
    let found = walkdir::WalkDir::new(&root_path)
        .into_iter()
        .filter_map(|e| e.ok())
        .map(|e| e.path().to_path_buf())
        .find(|p| p.is_file() && p.file_name().and_then(|n| n.to_str()) == Some(pk3.as_str()));
    let pk3_path = found.ok_or_else(|| format!("pk3 not found under root: {pk3}"))?;
    tokio::task::spawn_blocking(move || {
        let file = std::fs::File::open(&pk3_path).map_err(|e| e.to_string())?;
        let mut archive = zip::ZipArchive::new(file).map_err(|e| e.to_string())?;
        let mut f = archive.by_name(&inner).map_err(|e| e.to_string())?;
        let mut buf = Vec::new();
        f.read_to_end(&mut buf).map_err(|e| e.to_string())?;
        Ok(base64::engine::general_purpose::STANDARD.encode(buf))
    })
    .await
    .map_err(|e| e.to_string())?
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .invoke_handler(tauri::generate_handler![
            compile_map,
            convert_bsp,
            scan_asset_root,
            read_asset_file,
            gamefiles::scan_game_profile,
            gamefiles::scan_gametext_pk3,
            gamefiles::scan_gametext_folder,
            gamefiles::read_gametext_file,
            gamefiles::read_gametext_entry,
            gamefiles::write_gametext_file,
            gamefiles::hash_gametext_file
        ])
        .run(tauri::generate_context!())
        .expect("error while running EmBeeMap");
}
