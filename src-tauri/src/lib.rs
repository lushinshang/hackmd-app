use std::path::{Path, PathBuf};
use std::sync::Mutex;
use serde::Serialize;
use tauri::{Emitter, Manager, State};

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

const IGNORED_DIRS: &[&str] = &[".git", "node_modules", "dist", "target", ".next"];

fn is_markdown_ext(path: &Path) -> bool {
    path.extension()
        .and_then(|e| e.to_str())
        .map(|e| matches!(e.to_ascii_lowercase().as_str(), "md" | "markdown" | "txt"))
        .unwrap_or(false)
}

fn load_markdown_file(path: PathBuf) -> Option<OpenedFilePayload> {
    if !is_markdown_ext(&path) {
        return None;
    }
    let content = std::fs::read_to_string(&path).ok()?;
    let name = path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("untitled.md")
        .to_string();
    let path_str = path.to_string_lossy().to_string();
    Some(OpenedFilePayload {
        path: path_str,
        name,
        content,
    })
}

fn collect_markdown_files(root: &Path, current: &Path, out: &mut Vec<WorkspaceFileDto>) {
    let Ok(entries) = std::fs::read_dir(current) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        let file_name = entry.file_name().to_string_lossy().to_string();
        if path.is_dir() {
            if IGNORED_DIRS.contains(&file_name.as_str()) {
                continue;
            }
            collect_markdown_files(root, &path, out);
        } else if path.is_file() && is_markdown_ext(&path) {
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
    state.0.lock().ok().and_then(|mut guard| guard.take())
}

#[tauri::command]
fn save_markdown_file(path: String, content: String) -> Result<(), String> {
    let target = PathBuf::from(&path);
    if !is_markdown_ext(&target) {
        return Err("僅支援儲存 .md / .markdown / .txt 檔案".to_string());
    }
    std::fs::write(&target, content).map_err(|e| format!("寫入失敗：{e}"))
}

#[tauri::command]
fn list_markdown_files(root: String) -> Result<Vec<WorkspaceFileDto>, String> {
    let root_path = PathBuf::from(&root);
    if !root_path.is_dir() {
        return Err("指定的路徑不是資料夾".to_string());
    }
    let mut files = Vec::new();
    collect_markdown_files(&root_path, &root_path, &mut files);
    Ok(files)
}

#[tauri::command]
fn read_markdown_file(path: String) -> Result<OpenedFilePayload, String> {
    let target = PathBuf::from(&path);
    if !is_markdown_ext(&target) {
        return Err("僅支援讀取 .md / .markdown / .txt 檔案".to_string());
    }
    load_markdown_file(target).ok_or_else(|| "無法讀取檔案內容".to_string())
}

#[tauri::command]
fn create_markdown_file(root: String, filename: String) -> Result<OpenedFilePayload, String> {
    let root_path = PathBuf::from(&root);
    if !root_path.is_dir() {
        return Err("工作區資料夾不存在".to_string());
    }
    let trimmed = filename.trim();
    if trimmed.is_empty() || trimmed.contains('/') || trimmed.contains('\\') || trimmed.contains("..") {
        return Err("檔名不可空白或包含路徑字元".to_string());
    }
    let final_name = if trimmed.to_ascii_lowercase().ends_with(".md")
        || trimmed.to_ascii_lowercase().ends_with(".markdown")
    {
        trimmed.to_string()
    } else {
        format!("{trimmed}.md")
    };
    let target = root_path.join(&final_name);
    if target.exists() {
        return Err(format!("檔案 {final_name} 已存在"));
    }
    let title = final_name
        .trim_end_matches(".markdown")
        .trim_end_matches(".md");
    let initial_content = format!("# {title}\n\n");
    std::fs::write(&target, &initial_content).map_err(|e| format!("建立失敗：{e}"))?;
    Ok(OpenedFilePayload {
        path: target.to_string_lossy().to_string(),
        name: final_name,
        content: initial_content,
    })
}

#[tauri::command]
fn search_markdown_files(
    root: String,
    query: String,
    max_results: Option<usize>,
) -> Result<Vec<SearchResultDto>, String> {
    let q = query.trim().to_lowercase();
    if q.is_empty() {
        return Ok(Vec::new());
    }
    let root_path = PathBuf::from(&root);
    if !root_path.is_dir() {
        return Err("工作區資料夾不存在".to_string());
    }
    let limit = max_results.unwrap_or(50).min(200);
    let mut files = Vec::new();
    collect_markdown_files(&root_path, &root_path, &mut files);

    let mut results = Vec::new();
    'outer: for file in files {
        let Ok(content) = std::fs::read_to_string(&file.path) else {
            continue;
        };
        let mut per_file = 0usize;
        for (idx, line) in content.lines().enumerate() {
            if line.to_lowercase().contains(&q) {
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
    Ok(results)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        .manage(PendingOpenedFile::default())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .invoke_handler(tauri::generate_handler![
            take_pending_open_file,
            save_markdown_file,
            list_markdown_files,
            read_markdown_file,
            create_markdown_file,
            search_markdown_files
        ])
        .build(tauri::generate_context!())
        .expect("error while building tauri application");

    app.run(|app_handle, event| {
        #[cfg(target_os = "macos")]
        if let tauri::RunEvent::Opened { urls } = event {
            if let Some(url) = urls.into_iter().next() {
                if let Ok(path) = url.to_file_path() {
                    if let Some(payload) = load_markdown_file(path) {
                        if let Some(state) = app_handle.try_state::<PendingOpenedFile>() {
                            if let Ok(mut guard) = state.0.lock() {
                                *guard = Some(payload.clone());
                            }
                        }
                        let _ = app_handle.emit("open-file", payload);
                        if let Some(window) = app_handle.get_webview_window("main") {
                            let _ = window.set_focus();
                        }
                    }
                }
            }
        }
    });
}
