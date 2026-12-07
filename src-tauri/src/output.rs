use std::{io::Write, path::{Path, PathBuf}};

pub fn write_to_directory(directory: &Path, name: &str, bytes: &[u8]) -> Result<PathBuf, String> {
    if !directory.is_absolute() || !directory.is_dir() { return Err("默认下载文件夹不存在，请在设置中重新选择。".into()); }
    if name.trim().is_empty() || [".", ".."].contains(&name) || name.contains(['/', '\\', ':', '\0']) { return Err("文件名无效。".into()); }
    let source = Path::new(name);
    let stem = source.file_stem().unwrap_or_default().to_string_lossy();
    let extension = source.extension().map(|value| format!(".{}", value.to_string_lossy())).unwrap_or_default();
    let mut file = tempfile::NamedTempFile::new_in(directory).map_err(|error| format!("无法写入默认下载位置：{error}"))?;
    file.write_all(bytes).map_err(|error| format!("无法保存文件：{error}"))?;
    for index in 0..10000 {
        let target = directory.join(if index == 0 { name.to_owned() } else { format!("{stem} ({index}){extension}") });
        match file.persist_noclobber(&target) {
            Ok(_) => return Ok(target),
            Err(error) if error.error.kind() == std::io::ErrorKind::AlreadyExists => file = error.file,
            Err(error) => return Err(format!("无法保存文件：{}", error.error)),
        }
    }
    Err("同名文件过多，请清理下载目录或更换位置。".into())
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn saves_with_numbering_without_overwriting_existing_file() {
        let folder = tempfile::tempdir().unwrap();
        let first = write_to_directory(folder.path(), "作品.gif", b"original").unwrap();
        let second = write_to_directory(folder.path(), "作品.gif", b"second").unwrap();
        assert_eq!(second.file_name().unwrap().to_str().unwrap(), "作品 (1).gif");
        assert_eq!(std::fs::read(first).unwrap(), b"original");
        assert_eq!(std::fs::read(second).unwrap(), b"second");
        assert!(write_to_directory(folder.path(), "../outside.gif", b"bad").is_err());
        assert!(write_to_directory(&folder.path().join("missing"), "a.gif", b"bad").is_err());
    }
}
