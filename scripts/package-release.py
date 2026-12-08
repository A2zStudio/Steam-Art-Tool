"""Package the Windows binaries and AGPL corresponding source after tauri build."""
from pathlib import Path
import hashlib
import json
import shutil
import zipfile

root = Path(__file__).resolve().parent.parent
version = json.loads((root / 'package.json').read_text(encoding='utf-8'))['version']
release = root / 'release' / version
release.mkdir(parents=True, exist_ok=True)
exe = root / 'src-tauri/target/release/steam-artwork-tool.exe'
installer = root / f'src-tauri/target/release/bundle/nsis/Steam Art Tool_{version}_x64-setup.exe'
shutil.copy2(exe, release / 'Steam Art Tool.exe')
if installer.is_file():
    shutil.copy2(installer, release / installer.name)
runtime_files = ['Steam Art Tool.exe', 'LICENSE', 'SOURCE.txt', 'THIRD-PARTY-NOTICES.txt']
for name in runtime_files[1:]:
    shutil.copy2(root / name, release / name)
shutil.copytree(root / 'licenses', release / 'licenses', dirs_exist_ok=True)
runtime_files += [p.relative_to(release).as_posix() for p in (release / 'licenses').rglob('*') if p.is_file()]
# Gifsicle remains a separately licensed native executable, with full source.
gifsicle = release / 'gifsicle'
(gifsicle / 'source').mkdir(parents=True, exist_ok=True)
shutil.copy2(root / 'src-tauri/vendor/gifsicle.exe', gifsicle / 'gifsicle.exe')
shutil.copy2(root / 'third_party/gifsicle/BUILD.txt', gifsicle / 'BUILD.txt')
shutil.copy2(root / 'third_party/gifsicle/gifsicle-1.99.tar.gz', gifsicle / 'source/gifsicle-1.99.tar.gz')
runtime_files += [p.relative_to(release).as_posix() for p in gifsicle.rglob('*') if p.is_file()]
assert sum((release / name).stat().st_size for name in runtime_files) < 100_000_000
portable = release / f'SteamArtworkTool-{version}-windows-x64-portable.zip'
with zipfile.ZipFile(portable, 'w', zipfile.ZIP_DEFLATED, compresslevel=9, strict_timestamps=False) as archive:
    for name in runtime_files:
        archive.write(release / name, name)
if installer.is_file():
    assert installer.stat().st_size < 100_000_000
assert portable.stat().st_size < 100_000_000

source = release / f'SteamArtworkTool-{version}-corresponding-source.zip'
vendor = root / 'vendor'
if not vendor.exists():
    vendor = root / '.toolchain/gifski-source-vendor'
if not vendor.is_dir():
    raise RuntimeError('Run cargo vendor --locked --versioned-dirs vendor first.')
with zipfile.ZipFile(source, 'w', zipfile.ZIP_DEFLATED, compresslevel=6, strict_timestamps=False) as archive:
    for name in ['README.md', 'LICENSE', 'SOURCE.txt', 'THIRD-PARTY-NOTICES.txt', 'package.json',
                 'package-lock.json', 'index.html', 'tsconfig.json', 'vite.config.ts', '.gitignore']:
        archive.write(root / name, name)
    for directory in ['.github', 'src', 'src-tauri', 'scripts', 'docs', 'licenses', 'node_modules']:
        for path in sorted((root / directory).rglob('*')):
            relative = path.relative_to(root)
            if directory == 'src-tauri' and len(relative.parts) > 1 and relative.parts[1] in ('target', 'gen'):
                continue
            if path.is_file():
                archive.write(path, relative.as_posix())
    for name in ['third_party/gifsicle/BUILD.txt', 'third_party/gifsicle/gifsicle-1.99.tar.gz']:
        archive.write(root / name, name)
    for path in sorted(vendor.rglob('*')):
        if path.is_file():
            archive.write(path, 'vendor/' + path.relative_to(vendor).as_posix())
    archive.writestr('.cargo/config.toml', '[source.crates-io]\nreplace-with = "vendored-sources"\n\n'
                      '[source.vendored-sources]\ndirectory = "vendor"\n')

files = [p for p in sorted(release.rglob('*')) if p.is_file() and p.name != 'SHA256SUMS.txt']
with (release / 'SHA256SUMS.txt').open('w', encoding='utf-8') as output:
    for path in files:
        output.write(hashlib.sha256(path.read_bytes()).hexdigest() + '  ' + path.relative_to(release).as_posix() + '\n')
for path in [portable, source]:
    print(path.name, path.stat().st_size, 'bytes', flush=True)
if installer.is_file():
    print(installer.name, installer.stat().st_size, 'bytes', flush=True)
else:
    print('NSIS installer omitted; Tauri could not download the NSIS toolchain.', flush=True)
print('Portable unpacked:', sum((release / name).stat().st_size for name in runtime_files), 'bytes', flush=True)
