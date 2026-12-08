#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod steam;
mod plugin_package;
mod window_close;
mod output;
mod compression;
use compression::{AssessmentState,assessment_begin,assessment_get,assessment_close,CompressionState,gifsicle_begin,gifsicle_upload,gifsicle_run,gifsicle_status,gifsicle_cancel,gifsicle_result,gifsicle_close};
mod gifski_encoder;
use gifski_encoder::{EncoderState, gifski_cancel, gifski_begin, gifski_frame, gifski_finish};

use std::{collections::HashMap, sync::{Mutex, atomic::{AtomicBool, Ordering}}};
use tauri::Manager;
use tauri::ipc::{InvokeBody, Request, Response};
use tauri_plugin_dialog::DialogExt;

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct UpdateInfo { current_version: String, latest_version: Option<String>, release_url: String, update_available: bool }

fn version_parts(version: &str) -> Vec<u64> {
    version.trim_start_matches(['v', 'V']).split(['.', '-', '+'])
        .take(3).map(|part| part.parse::<u64>().unwrap_or(0)).collect()
}

#[tauri::command]
async fn check_for_updates() -> Result<UpdateInfo, String> {
    let release_url = "https://github.com/A2zStudio/steam-artwork-tool/releases";
    let response = reqwest::Client::builder().timeout(std::time::Duration::from_secs(20))
        .user_agent(concat!("Steam-Art-Tool/", env!("CARGO_PKG_VERSION")))
        .build().map_err(|error| error.to_string())?
        .get("https://api.github.com/repos/A2zStudio/steam-artwork-tool/releases/latest")
        .send().await.map_err(|error| format!("连接 GitHub 失败：{error}"))?;
    let current_version = env!("CARGO_PKG_VERSION").to_string();
    if response.status() == reqwest::StatusCode::NOT_FOUND {
        return Ok(UpdateInfo { current_version, latest_version: None, release_url: release_url.into(), update_available: false });
    }
    if !response.status().is_success() { return Err(format!("GitHub 返回 HTTP {}。", response.status())); }
    #[derive(serde::Deserialize)] struct Release { tag_name: String, html_url: String, draft: bool, prerelease: bool }
    let release = response.json::<Release>().await.map_err(|error| format!("无法读取 GitHub 版本信息：{error}"))?;
    if release.draft || release.prerelease {
        return Ok(UpdateInfo { current_version, latest_version: None, release_url: release_url.into(), update_available: false });
    }
    let latest_version = release.tag_name.trim_start_matches(['v', 'V']).to_string();
    let update_available = version_parts(&latest_version) > version_parts(&current_version);
    Ok(UpdateInfo { current_version, latest_version: Some(latest_version), release_url: release.html_url, update_available })
}

#[derive(Default)]
struct Downloads(Mutex<HashMap<String, tempfile::NamedTempFile>>);

#[tauri::command]
async fn resolve_steam(link: String) -> Result<steam::SearchResult, String> { steam::resolve(&link).await }

#[tauri::command]
async fn download_steam(url: String, kind: String, reward_id: u64, state: tauri::State<'_, Downloads>) -> Result<steam::Source, String> {
    let (source, file) = steam::download_source(&url, &kind, reward_id).await?;
    let mut cache = state.0.lock().map_err(|_| "无法访问下载缓存。")?;
    if cache.len() >= 16 { cache.clear(); }
    cache.insert(source.handle.clone(), file);
    Ok(source)
}

#[tauri::command]
async fn import_steam(link: String, material_type: steam::MaterialType, state: tauri::State<'_, Downloads>) -> Result<steam::Import, String> {
    let (result, downloads) = steam::import(&link, material_type).await?;
    let mut cache = state.0.lock().map_err(|_| "无法访问下载缓存。")?;
    cache.clear();
    cache.extend(downloads);
    Ok(result)
}

#[tauri::command]
fn take_steam_file(handle: String, state: tauri::State<'_, Downloads>) -> Result<Response, String> {
    let file = state.0.lock().map_err(|_| "无法访问下载缓存。")?
        .remove(&handle).ok_or("下载缓存已过期，请重新导入。")?;
    let bytes = std::fs::read(file.path()).map_err(|error| format!("无法读取下载的素材：{error}"))?;
    Ok(Response::new(bytes))
}

#[tauri::command]
async fn choose_download_directory(app: tauri::AppHandle, current: Option<String>) -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let mut picker = app.dialog().file().set_title("选择默认下载位置");
        if let Some(current) = current.filter(|path| std::path::Path::new(path).is_dir()) { picker = picker.set_directory(current); }
        picker.blocking_pick_folder().map(|folder| folder.into_path().map(|path| path.to_string_lossy().into_owned()).map_err(|error| error.to_string())).transpose()
    }).await.map_err(|error| error.to_string())?
}

#[tauri::command]
async fn save_output(app: tauri::AppHandle, request: Request<'_>) -> Result<bool, String> {
    let raw_name = request.headers().get("x-artwork-file")
        .and_then(|header| header.to_str().ok()).ok_or("缺少文件名。")?;
    let name = percent_encoding::percent_decode_str(raw_name).decode_utf8()
        .map_err(|_| "文件名无效。")?;
    if name.is_empty() || name.contains(['/', '\\', ':', '\0']) {
        return Err("文件名无效。".into());
    }
    let InvokeBody::Raw(bytes) = request.body() else { return Err("未收到文件数据。".into()); };
    let bytes = bytes.clone();
    let directory = request.headers().get("x-artwork-directory").and_then(|header| header.to_str().ok()).unwrap_or("");
    let directory = percent_encoding::percent_decode_str(directory).decode_utf8().map_err(|_| "下载位置无效。")?.into_owned();
    // Move the blocking picker off the WebView's event thread.
    let name = name.into_owned();
    tauri::async_runtime::spawn_blocking(move || -> Result<bool, String> {
        if !directory.is_empty() {
            output::write_to_directory(std::path::Path::new(&directory), &name, &bytes)?;
            return Ok(true);
        }
        let Some(destination) = app.dialog().file().set_file_name(&name).blocking_save_file() else { return Ok(false); };
        let path = destination.into_path().map_err(|error| error.to_string())?;
        let directory = path.parent().ok_or("保存目录无效。")?;
        let mut file = tempfile::NamedTempFile::new_in(directory).map_err(|error| format!("无法创建文件：{error}"))?;
        use std::io::Write;
        file.write_all(&bytes).map_err(|error| format!("无法保存文件：{error}"))?;
        file.persist(path).map_err(|error| format!("无法保存文件：{error}"))?;
        Ok(true)
    }).await.map_err(|error| error.to_string())?
}

// Available before the frontend loads: the safe default keeps active tasks alive.
struct WindowBehavior(AtomicBool);

#[tauri::command]
fn set_close_action(action: String, state: tauri::State<'_, WindowBehavior>) -> Result<(), String> {
    let minimize = match action.as_str() {
        "minimize" => true,
        "exit" => false,
        _ => return Err("关闭窗口设置无效。".into()),
    };
    state.0.store(minimize, Ordering::Relaxed);
    Ok(())
}

#[tauri::command]
fn exit_app(app: tauri::AppHandle) { app.exit(0); }

fn main() {
    tauri::Builder::default()
        .manage(WindowBehavior(AtomicBool::new(true)))
        .setup(|app| { if let Some(window)=app.get_webview_window("main") { window_close::install(&window)?; } Ok(()) })
        .on_window_event(|window, event| {
            if window.label() == "main" {
                if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                    if window_close::titlebar_close() && window.state::<WindowBehavior>().0.load(Ordering::Relaxed) {
                        api.prevent_close();
                        if let Err(error) = window.minimize() { eprintln!("无法最小化窗口：{error}"); }
                    }
                }
            }
        })
        .manage(Downloads::default())
        .manage(EncoderState::default())
        .manage(CompressionState::default())
        .manage(AssessmentState::default())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![plugin_package::get_plugin_package, plugin_package::plugin_package_available, plugin_package::open_plugin_browser, set_close_action, exit_app, check_for_updates, resolve_steam, download_steam, import_steam, take_steam_file, save_output, choose_download_directory, gifski_cancel, gifski_begin, gifski_frame, gifski_finish, gifsicle_begin, gifsicle_upload, gifsicle_run, gifsicle_status, gifsicle_cancel, gifsicle_result, gifsicle_close,assessment_begin,assessment_get,assessment_close])
        .run(tauri::generate_context!())
        .expect("Steam Art Tool failed to start");
}
