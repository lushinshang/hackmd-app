use serde::Serialize;
use std::collections::HashSet;
use std::fs::{self, OpenOptions};
use std::io::{ErrorKind, Read, Write};
#[cfg(unix)]
use std::os::unix::fs::OpenOptionsExt;
use std::path::{Component, Path, PathBuf};
use std::sync::Mutex;
use tauri::{Emitter, Manager, State};
use tauri_plugin_dialog::{DialogExt, FilePath, MessageDialogButtons, MessageDialogKind};

#[derive(Debug, Clone, Serialize)]
struct OpenedFilePayload {
    path: String,
    name: String,
    content: String,
}

#[derive(Debug, Clone, Serialize)]
struct WorkspaceFileDto {
    name: String,
    #[serde(rename = "relativePath")]
    relative_path: String,
    path: String,
}

#[derive(Debug, Clone, Serialize)]
struct SearchResultDto {
    name: String,
    #[serde(rename = "relativePath")]
    relative_path: String,
    path: String,
    line: usize,
    snippet: String,
}

#[derive(Default)]
struct PendingOpenedFile(Mutex<Option<OpenedFilePayload>>);

impl PendingOpenedFile {
    fn take(&self) -> Option<OpenedFilePayload> {
        self.0.lock().ok()?.take()
    }
}

fn navigation_allowed(url: &tauri::Url, dev: bool) -> bool {
    match url.scheme() {
        "tauri" | "asset" => true,
        "about" => url.as_str() == "about:blank",
        "http" | "https" => dev && matches!(url.host_str(), Some("localhost" | "127.0.0.1")),
        _ => false,
    }
}

const IGNORED_DIRS: &[&str] = &[".git", "node_modules", "dist", "target", ".next"];
const ALLOWED_IMAGE_EXTS: &[&str] = &["png", "jpg", "jpeg", "webp", "gif", "bmp", "tiff", "tif"];

fn is_image_ext(path: &Path) -> bool {
    path.extension()
        .and_then(|e| e.to_str())
        .map(|e| ALLOWED_IMAGE_EXTS.contains(&e.to_ascii_lowercase().as_str()))
        .unwrap_or(false)
}

fn image_mime_for_ext(path: &Path) -> &'static str {
    match path
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_ascii_lowercase())
        .as_deref()
    {
        Some("png") => "image/png",
        Some("jpg") | Some("jpeg") => "image/jpeg",
        Some("webp") => "image/webp",
        Some("gif") => "image/gif",
        Some("bmp") => "image/bmp",
        Some("tiff") | Some("tif") => "image/tiff",
        _ => "application/octet-stream",
    }
}

fn encode_base64(input: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity((input.len() + 2) / 3 * 4);
    for chunk in input.chunks(3) {
        let b0 = chunk[0] as u32;
        let b1 = if chunk.len() > 1 { chunk[1] as u32 } else { 0 };
        let b2 = if chunk.len() > 2 { chunk[2] as u32 } else { 0 };
        let triple = (b0 << 16) | (b1 << 8) | b2;
        out.push(TABLE[((triple >> 18) & 0x3f) as usize] as char);
        out.push(TABLE[((triple >> 12) & 0x3f) as usize] as char);
        if chunk.len() > 1 {
            out.push(TABLE[((triple >> 6) & 0x3f) as usize] as char);
        } else {
            out.push('=');
        }
        if chunk.len() > 2 {
            out.push(TABLE[(triple & 0x3f) as usize] as char);
        } else {
            out.push('=');
        }
    }
    out
}

fn is_markdown_ext(path: &Path) -> bool {
    path.extension()
        .and_then(|e| e.to_str())
        .map(|e| matches!(e.to_ascii_lowercase().as_str(), "md" | "markdown" | "txt" | "srt"))
        .unwrap_or(false)
}

const MAX_BYTES: u64 = 10 * 1024 * 1024;
const MAX_DEPTH: usize = 12;
const MAX_FILES: usize = 2000;
const MAX_ENTRIES: usize = 10_000;
const MAX_SEARCH_BYTES: u64 = 100 * 1024 * 1024;

#[derive(Default)]
struct AuthorizedState {
    roots: HashSet<PathBuf>,
    files: HashSet<PathBuf>,
}

#[derive(Default)]
struct AuthorizedScope(Mutex<AuthorizedState>);

impl AuthorizedScope {
    fn state(&self) -> Result<std::sync::MutexGuard<'_, AuthorizedState>, String> {
        self.0.lock().map_err(|_| "無法取得檔案授權狀態".into())
    }

    // 僅由原生對話框或 macOS 開檔事件呼叫，不提供可指定授權路徑的 IPC。
    fn open_selected(&self, path: &Path) -> Result<OpenedFilePayload, String> {
        let path = selected_markdown_path(path)?;
        let payload = load_markdown_file(&path)?;
        self.state()?.files.insert(path);
        Ok(payload)
    }

    fn save_selected(&self, path: &Path, content: &str) -> Result<String, String> {
        let path = selected_markdown_path(path)?;
        write_markdown(&path, content)?;
        let name = path.to_string_lossy().into_owned();
        self.state()?.files.insert(path);
        Ok(name)
    }

    fn workspace(&self, root: &Path) -> Result<(), String> {
        if !self.state()?.roots.contains(root) {
            return Err("尚未授權此工作區".into());
        }
        check_directory(root)
    }

    fn markdown(&self, path: &Path) -> Result<(), String> {
        let state = self.state()?;
        if !state.files.contains(path) && !state.roots.iter().any(|root| path.starts_with(root)) {
            return Err("尚未授權此檔案".into());
        }
        drop(state);
        if !is_markdown_ext(path) {
            return Err("僅支援 .md / .markdown / .txt / .srt 檔案".into());
        }
        check_file_path(path)
    }

    fn image_path(&self, doc: &Path, relative: &Path, create: bool) -> Result<PathBuf, String> {
        self.markdown(doc)?;
        if !doc.is_file()
            || !is_image_ext(relative)
            || relative
                .components()
                .any(|c| !matches!(c, Component::Normal(_) | Component::CurDir))
        {
            return Err("筆記不存在或圖片路徑不合法".into());
        }
        let parent = doc.parent().ok_or("無法取得筆記所在資料夾")?;
        let target = parent.join(relative);
        let assets = parent.join("assets");
        // 單檔授權僅附帶該筆記的 assets/，其他相對圖片需位於授權工作區。
        if create {
            if target.parent() != Some(&assets) {
                return Err("只能將圖片存入 assets 資料夾".into());
            }
            match fs::create_dir(&assets) {
                Ok(()) => (),
                Err(e) if e.kind() == ErrorKind::AlreadyExists => (),
                Err(e) => return Err(format!("建立 assets 資料夾失敗：{e}")),
            }
        } else if !target.starts_with(&assets)
            && !self
                .state()?
                .roots
                .iter()
                .any(|root| target.starts_with(root))
        {
            return Err("請開啟工作區以讀取 assets 以外的圖片".into());
        }
        check_file_path(&target)?;
        Ok(target)
    }
}

fn check_directory(dir: &Path) -> Result<(), String> {
    if dir.components().any(|c| c == Component::ParentDir)
        || dir.canonicalize().ok().as_deref() != Some(dir)
        || !dir.is_dir()
    {
        return Err("資料夾不存在或路徑包含符號連結".into());
    }
    Ok(())
}

// 新檔尚無法 canonicalize，先驗證父目錄，再檢查末端（包含失效的符號連結）。
fn check_file_path(path: &Path) -> Result<(), String> {
    check_directory(path.parent().ok_or("檔案路徑不合法")?)?;
    match fs::symlink_metadata(path) {
        Ok(meta) if meta.is_file() => Ok(()),
        Ok(_) => Err("不支援符號連結或非一般檔案".into()),
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(()),
        Err(e) => Err(format!("無法檢查檔案：{e}")),
    }
}

fn selected_markdown_path(path: &Path) -> Result<PathBuf, String> {
    if !is_markdown_ext(path) {
        return Err("僅支援 .md / .markdown / .txt / .srt 檔案".into());
    }
    let parent = path
        .parent()
        .ok_or("無效的路徑")?
        .canonicalize()
        .map_err(|e| format!("無法解析資料夾：{e}"))?;
    let target = parent.join(path.file_name().ok_or("無效的檔名")?);
    check_file_path(&target)?;
    Ok(target)
}

fn file_options() -> OpenOptions {
    let mut options = OpenOptions::new();
    // 在實際開檔時再由作業系統禁止跟隨符號連結，macOS 涵蓋整條路徑。
    #[cfg(target_os = "macos")]
    options.custom_flags(libc::O_NOFOLLOW_ANY);
    #[cfg(all(unix, not(target_os = "macos")))]
    options.custom_flags(libc::O_NOFOLLOW);
    options
}

fn check_size(size: u64, kind: &str) -> Result<(), String> {
    if size > MAX_BYTES {
        return Err(format!("{kind}大小不可超過 10 MB"));
    }
    Ok(())
}

fn read_limited(path: &Path, kind: &str) -> Result<Vec<u8>, String> {
    let mut remaining = MAX_BYTES + 1;
    read_with_budget(path, kind, &mut remaining)
}

fn read_with_budget(path: &Path, kind: &str, remaining: &mut u64) -> Result<Vec<u8>, String> {
    let file = file_options()
        .read(true)
        .open(path)
        .map_err(|e| format!("無法開啟{kind}：{e}"))?;
    let meta = file
        .metadata()
        .map_err(|e| format!("無法取得{kind}大小：{e}"))?;
    if !meta.is_file() {
        return Err("僅能讀取一般檔案".into());
    }
    check_size(meta.len(), kind)?;
    if meta.len() > *remaining {
        return Err("檔案超過本次搜尋剩餘可讀取的大小".into());
    }
    let mut bytes = Vec::with_capacity(meta.len() as usize);
    // 限制實際讀取量，部分讀取後失敗或 UTF-8 解碼失敗也要計入。
    let mut reader = file.take((*remaining).min(MAX_BYTES + 1));
    let result = reader.read_to_end(&mut bytes);
    *remaining -= bytes.len() as u64;
    result.map_err(|e| format!("讀取{kind}失敗：{e}"))?;
    check_size(bytes.len() as u64, kind)?;
    if reader.limit() == 0
        && reader.get_ref().metadata().map(|m| m.len()).ok() != Some(bytes.len() as u64)
    {
        return Err("讀取期間檔案大小已變更".into());
    }
    Ok(bytes)
}

fn load_markdown_file(path: &Path) -> Result<OpenedFilePayload, String> {
    let content = String::from_utf8(read_limited(path, "Markdown 檔案")?)
        .map_err(|_| "Markdown 檔案必須使用 UTF-8 編碼".to_string())?;
    Ok(OpenedFilePayload {
        path: path.to_string_lossy().into_owned(),
        name: path
            .file_name()
            .ok_or("無效的檔名")?
            .to_string_lossy()
            .into_owned(),
        content,
    })
}

fn write_markdown(path: &Path, content: &str) -> Result<(), String> {
    check_size(content.len() as u64, "Markdown 檔案")?;
    file_options()
        .write(true)
        .create(true)
        .truncate(true)
        .open(path)
        .and_then(|mut f| f.write_all(content.as_bytes()))
        .map_err(|e| format!("寫入失敗：{e}"))
}

fn write_new(path: &Path, bytes: &[u8]) -> Result<(), String> {
    let mut file = file_options()
        .write(true)
        .create_new(true)
        .open(path)
        .map_err(|e| {
            if e.kind() == ErrorKind::AlreadyExists {
                "同名檔案已存在，請更換檔名".to_string()
            } else {
                format!("建立失敗：{e}")
            }
        })?;
    file.write_all(bytes).map_err(|e| format!("寫入失敗：{e}"))
}

fn dialog_path(selection: FilePath) -> Result<PathBuf, String> {
    selection
        .into_path()
        .map_err(|e| format!("無法取得本機路徑：{e}"))
}

#[tauri::command]
async fn confirm_discard_unsaved(app: tauri::AppHandle) -> bool {
    app.dialog()
        .message("目前筆記尚有未儲存的變更，確定要捨棄並繼續嗎？")
        .kind(MessageDialogKind::Warning)
        .buttons(MessageDialogButtons::OkCancelCustom(
            "捨棄變更".into(),
            "取消".into(),
        ))
        .blocking_show()
}

#[tauri::command]
async fn open_markdown_dialog(
    app: tauri::AppHandle,
    scope: State<'_, AuthorizedScope>,
) -> Result<Option<OpenedFilePayload>, String> {
    let selected = app
        .dialog()
        .file()
        .add_filter("Markdown / Text / SRT", &["md", "markdown", "txt", "srt"])
        .blocking_pick_file();
    selected
        .map(|file| scope.open_selected(&dialog_path(file)?))
        .transpose()
}

#[tauri::command]
async fn save_markdown_dialog(
    app: tauri::AppHandle,
    scope: State<'_, AuthorizedScope>,
    name: String,
    content: String,
) -> Result<Option<String>, String> {
    check_size(content.len() as u64, "Markdown 檔案")?;
    let filename = Path::new(&name)
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("untitled.md");
    let selected = app
        .dialog()
        .file()
        .add_filter("Markdown", &["md"])
        .set_file_name(filename)
        .blocking_save_file();
    selected
        .map(|file| scope.save_selected(&dialog_path(file)?, &content))
        .transpose()
}

#[tauri::command]
async fn open_workspace_dialog(
    app: tauri::AppHandle,
    scope: State<'_, AuthorizedScope>,
) -> Result<Option<String>, String> {
    let Some(folder) = app.dialog().file().blocking_pick_folder() else {
        return Ok(None);
    };
    let root = dialog_path(folder)?
        .canonicalize()
        .map_err(|e| format!("無法解析工作區：{e}"))?;
    check_directory(&root)?;
    let name = root.to_string_lossy().into_owned();
    scope.state()?.roots.insert(root);
    Ok(Some(name))
}

fn collect_markdown_files(root: &Path) -> Vec<WorkspaceFileDto> {
    let mut files = Vec::new();
    let mut remaining = MAX_ENTRIES;
    walk_markdown_files(root, root, 0, &mut files, &mut remaining);
    files
}

fn walk_markdown_files(
    root: &Path,
    current: &Path,
    depth: usize,
    out: &mut Vec<WorkspaceFileDto>,
    remaining: &mut usize,
) {
    if *remaining == 0
        || depth > MAX_DEPTH
        || out.len() >= MAX_FILES
        || check_directory(current).is_err()
    {
        return;
    }
    let Ok(mut entries) = fs::read_dir(current) else {
        return;
    };
    while *remaining > 0 && out.len() < MAX_FILES {
        let Some(entry) = entries.next() else { break };
        *remaining -= 1;
        let Ok(entry) = entry else { continue };
        let Ok(kind) = entry.file_type() else {
            continue;
        };
        if kind.is_symlink() {
            continue;
        }
        let path = entry.path();
        let file_name = entry.file_name().to_string_lossy().to_string();
        if kind.is_dir() {
            if IGNORED_DIRS.contains(&file_name.as_str()) {
                continue;
            }
            walk_markdown_files(root, &path, depth + 1, out, remaining);
        } else if kind.is_file() && is_markdown_ext(&path) {
            if let Ok(rel) = path.strip_prefix(root) {
                let rel_str = rel
                    .components()
                    .map(|c| c.as_os_str().to_string_lossy())
                    .collect::<Vec<_>>()
                    .join("/");
                out.push(WorkspaceFileDto {
                    name: file_name,
                    relative_path: rel_str,
                    path: path.to_string_lossy().to_string(),
                });
            }
        }
    }
}

#[tauri::command]
fn take_pending_open_file(state: State<'_, PendingOpenedFile>) -> Option<OpenedFilePayload> {
    state.take()
}

#[tauri::command]
fn save_markdown_file(
    scope: State<'_, AuthorizedScope>,
    path: PathBuf,
    content: String,
) -> Result<(), String> {
    scope.markdown(&path)?;
    write_markdown(&path, &content)
}

#[tauri::command]
fn list_markdown_files(
    scope: State<'_, AuthorizedScope>,
    root: PathBuf,
) -> Result<Vec<WorkspaceFileDto>, String> {
    scope.workspace(&root)?;
    Ok(collect_markdown_files(&root))
}

#[tauri::command]
fn read_markdown_file(
    scope: State<'_, AuthorizedScope>,
    path: PathBuf,
) -> Result<OpenedFilePayload, String> {
    scope.markdown(&path)?;
    load_markdown_file(&path)
}

#[tauri::command]
fn create_markdown_file(
    scope: State<'_, AuthorizedScope>,
    root: PathBuf,
    filename: String,
) -> Result<OpenedFilePayload, String> {
    scope.workspace(&root)?;
    let trimmed = filename.trim();
    if trimmed.is_empty()
        || trimmed.contains('/')
        || trimmed.contains('\\')
        || trimmed.contains("..")
    {
        return Err("檔名不可空白或包含路徑字元".to_string());
    }
    let final_name = if trimmed.to_ascii_lowercase().ends_with(".md")
        || trimmed.to_ascii_lowercase().ends_with(".markdown")
    {
        trimmed.to_string()
    } else {
        format!("{trimmed}.md")
    };
    let target = root.join(&final_name);
    scope.markdown(&target)?;
    let title = final_name
        .trim_end_matches(".markdown")
        .trim_end_matches(".md");
    let initial_content = format!("# {title}\n\n");
    write_new(&target, initial_content.as_bytes())?;
    Ok(OpenedFilePayload {
        path: target.to_string_lossy().to_string(),
        name: final_name,
        content: initial_content,
    })
}

#[tauri::command]
fn search_markdown_files(
    scope: State<'_, AuthorizedScope>,
    root: PathBuf,
    query: String,
    max_results: Option<usize>,
) -> Result<Vec<SearchResultDto>, String> {
    let q = query.trim().to_lowercase();
    let limit = max_results.unwrap_or(50).min(200);
    scope.workspace(&root)?;
    if q.is_empty() || limit == 0 {
        return Ok(Vec::new());
    }
    let files = collect_markdown_files(&root);
    Ok(search_files(&scope, files, &q, limit, MAX_SEARCH_BYTES))
}

fn search_files(
    scope: &AuthorizedScope,
    files: Vec<WorkspaceFileDto>,
    q: &str,
    limit: usize,
    mut remaining: u64,
) -> Vec<SearchResultDto> {
    let mut results = Vec::new();
    'outer: for file in files {
        if remaining == 0 {
            break;
        }
        let path = Path::new(&file.path);
        if scope.markdown(path).is_err() {
            continue;
        }
        let Ok(bytes) = read_with_budget(path, "Markdown 檔案", &mut remaining) else {
            continue;
        };
        let Ok(content) = String::from_utf8(bytes) else {
            continue;
        };
        let mut per_file = 0usize;
        for (idx, line) in content.lines().enumerate() {
            if line.to_lowercase().contains(q) {
                let snippet: String = line.trim().chars().take(120).collect();
                results.push(SearchResultDto {
                    name: file.name.clone(),
                    relative_path: file.relative_path.clone(),
                    path: file.path.clone(),
                    line: idx + 1,
                    snippet,
                });
                per_file += 1;
                if results.len() >= limit {
                    break 'outer;
                }
                if per_file >= 3 {
                    break;
                }
            }
        }
    }
    results
}

#[tauri::command]
fn save_image_asset(
    scope: State<'_, AuthorizedScope>,
    doc_path: PathBuf,
    filename: String,
    bytes: Vec<u8>,
) -> Result<String, String> {
    let trimmed = filename.trim();
    if trimmed.is_empty()
        || trimmed.contains('/')
        || trimmed.contains('\\')
        || trimmed.contains("..")
    {
        return Err("圖片檔名不合法".to_string());
    }
    check_size(bytes.len() as u64, "圖片")?;
    let relative = Path::new("assets").join(trimmed);
    let target = scope.image_path(&doc_path, &relative, true)?;
    write_new(&target, &bytes)?;
    Ok(format!("assets/{trimmed}"))
}

#[tauri::command]
fn read_image_data_url(
    scope: State<'_, AuthorizedScope>,
    doc_path: PathBuf,
    relative_path: String,
) -> Result<String, String> {
    let rel = relative_path.trim();
    if rel.contains("..") || rel.starts_with('\\') {
        return Err("不合法的圖片路徑".into());
    }
    let target = scope.image_path(&doc_path, Path::new(rel), false)?;
    let bytes = read_limited(&target, "圖片")?;
    let mime = image_mime_for_ext(&target);
    Ok(format!("data:{mime};base64,{}", encode_base64(&bytes)))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        .manage(PendingOpenedFile::default())
        .manage(AuthorizedScope::default())
        .plugin(
            tauri::plugin::Builder::<_, ()>::new("navigation")
                .on_navigation(|_, url| {
                    navigation_allowed(url, cfg!(debug_assertions) && tauri::is_dev())
                })
                .build(),
        )
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .invoke_handler(tauri::generate_handler![
            confirm_discard_unsaved,
            open_markdown_dialog,
            save_markdown_dialog,
            open_workspace_dialog,
            take_pending_open_file,
            save_markdown_file,
            list_markdown_files,
            read_markdown_file,
            create_markdown_file,
            search_markdown_files,
            save_image_asset,
            read_image_data_url
        ])
        .build(tauri::generate_context!())
        .expect("error while building tauri application");

    app.run(|app_handle, event| {
        #[cfg(target_os = "macos")]
        if let tauri::RunEvent::Opened { urls } = event {
            let Some(path) = urls
                .into_iter()
                .next()
                .and_then(|url| url.to_file_path().ok())
            else {
                return;
            };
            let payload = match app_handle.state::<AuthorizedScope>().open_selected(&path) {
                Ok(payload) => payload,
                Err(err) => {
                    app_handle
                        .dialog()
                        .message(err)
                        .title("開啟失敗")
                        .show(|_| {});
                    return;
                }
            };
            if let Ok(mut guard) = app_handle.state::<PendingOpenedFile>().0.lock() {
                *guard = Some(payload);
            }
            let _ = app_handle.emit_to("main", "open-file", ());
            if let Some(window) = app_handle.get_webview_window("main") {
                let _ = window.set_focus();
            }
        }
    });
}

#[cfg(test)]
mod tests;
