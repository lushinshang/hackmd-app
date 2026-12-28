use std::path::PathBuf;
use std::sync::Mutex;
use serde::Serialize;
use tauri::{Emitter, Manager, State};

#[derive(Debug, Clone, Serialize)]
struct OpenedFilePayload {
    path: String,
    name: String,
    content: String,
}

#[derive(Default)]
struct PendingOpenedFile(Mutex<Option<OpenedFilePayload>>);

fn load_markdown_file(path: PathBuf) -> Option<OpenedFilePayload> {
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_ascii_lowercase())?;
    if !matches!(ext.as_str(), "md" | "markdown" | "txt") {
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

#[tauri::command]
fn take_pending_open_file(state: State<'_, PendingOpenedFile>) -> Option<OpenedFilePayload> {
    state.0.lock().ok().and_then(|mut guard| guard.take())
}

#[tauri::command]
fn save_markdown_file(path: String, content: String) -> Result<(), String> {
    let target = PathBuf::from(&path);
    let ext = target
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_ascii_lowercase())
        .ok_or_else(|| "僅支援儲存 .md / .markdown / .txt 檔案".to_string())?;
    if !matches!(ext.as_str(), "md" | "markdown" | "txt") {
        return Err("僅支援儲存 .md / .markdown / .txt 檔案".to_string());
    }
    std::fs::write(&target, content).map_err(|e| format!("寫入失敗：{e}"))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        .manage(PendingOpenedFile::default())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .invoke_handler(tauri::generate_handler![
            take_pending_open_file,
            save_markdown_file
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
