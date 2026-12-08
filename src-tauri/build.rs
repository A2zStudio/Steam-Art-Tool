fn main() {
    println!("cargo:rustc-check-cfg=cfg(bundled_uploader)");
    println!("cargo:rerun-if-changed=vendor/SteamGIFUploader-CN-5.3.5.3.zip");
    if std::path::Path::new("vendor/SteamGIFUploader-CN-5.3.5.3.zip").is_file() {
        println!("cargo:rustc-cfg=bundled_uploader");
    }
    tauri_build::build();
}
