param(
  [string]$Target = "wasm32-unknown-unknown"
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$examples = Join-Path $root "examples"

Write-Host "Building Rust example plugins..."
rustc --target $Target -O --crate-type=cdylib (Join-Path $examples "rust-gain/gain.rs") -o (Join-Path $examples "rust-gain/gain.wasm")
rustc --target $Target -O --crate-type=cdylib (Join-Path $examples "rust-clipper/clipper.rs") -o (Join-Path $examples "rust-clipper/clipper.wasm")

if (Get-Command clang -ErrorAction SilentlyContinue) {
  Write-Host "Building C example plugin..."
  clang --target=wasm32 -O2 -nostdlib -Wl,--no-entry -Wl,--export-all `
    -o (Join-Path $examples "c-passthrough/passthrough.wasm") `
    (Join-Path $examples "c-passthrough/passthrough.c")
} else {
  Write-Host "clang not found; skipping C example."
}

Write-Host "Done."
