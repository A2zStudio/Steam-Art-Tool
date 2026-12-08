use std::path::PathBuf;
use tauri::ipc::Response;

#[tauri::command]
pub fn get_plugin_package() -> Result<Response, String> {
    #[cfg(bundled_uploader)]
    { Ok(Response::new(include_bytes!("../vendor/SteamGIFUploader-CN-5.3.5.3.zip").to_vec())) }
    #[cfg(not(bundled_uploader))]
    { Err("此构建未包含中文版插件包，请使用原作者的获取入口。".into()) }
}

#[tauri::command]
pub fn plugin_package_available() -> bool { cfg!(bundled_uploader) }

#[tauri::command]
pub fn open_plugin_browser(browser: String) -> Result<(), String> {
    let (relative, url) = match browser.as_str() {
        "edge" => ("Microsoft/Edge/Application/msedge.exe", "edge://extensions/"),
        "chrome" => ("Google/Chrome/Application/chrome.exe", "chrome://extensions/"),
        _ => return Err("请选择 Edge 或 Chrome。".into()),
    };
    let executable = ["ProgramFiles", "ProgramFiles(x86)", "LOCALAPPDATA"]
        .iter().filter_map(std::env::var_os).map(PathBuf::from)
        .map(|root| root.join(relative)).find(|path| path.is_file())
        .ok_or("未找到该浏览器，请复制下方地址到浏览器打开。")?;
    // Open a normal browser tab. Never change profiles, policies or install extensions silently.
    std::process::Command::new(executable).arg(url).spawn()
        .map_err(|error| format!("无法打开浏览器：{error}"))?;
    Ok(())
}
