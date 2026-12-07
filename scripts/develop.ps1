param(
    [string] $ToolchainPath,
    [switch] $Build,
    [switch] $Installer
)

$ErrorActionPreference = 'Stop'
Push-Location (Join-Path $PSScriptRoot '..')
try {
    if (!$ToolchainPath -and (Test-Path -LiteralPath '.toolchain/cargo/bin/cargo.exe')) {
        $ToolchainPath = '.toolchain'
    }
    if ($ToolchainPath) {
        $root = (Resolve-Path -LiteralPath $ToolchainPath).Path
        $cargo = Join-Path $root 'cargo'
        $cache = Join-Path $root 'cargo-mirror'
        $env:CARGO_HOME = if (Test-Path -LiteralPath $cache) { $cache } else { $cargo }
        $env:RUSTUP_HOME = Join-Path $root 'rustup'
        $env:Path = "$(Join-Path $cargo 'bin');$env:Path"
    }
    if ($Installer) {
        npm.cmd run tauri build
    } elseif ($Build) {
        npm.cmd run tauri build -- --no-bundle
    } else {
        npm.cmd run tauri dev
    }
    exit $LASTEXITCODE
} finally {
    Pop-Location
}
