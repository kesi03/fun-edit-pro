#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")" && pwd)"
EXAMPLES="$ROOT/examples"

echo "Building Rust example plugins..."
rustc --target wasm32-unknown-unknown -O --crate-type=cdylib "$EXAMPLES/rust-gain/gain.rs" -o "$EXAMPLES/rust-gain/gain.wasm"
rustc --target wasm32-unknown-unknown -O --crate-type=cdylib "$EXAMPLES/rust-clipper/clipper.rs" -o "$EXAMPLES/rust-clipper/clipper.wasm"

if command -v clang >/dev/null 2>&1; then
  echo "Building C example plugin..."
  clang --target=wasm32 -O2 -nostdlib -Wl,--no-entry -Wl,--export-all \
    -o "$EXAMPLES/c-passthrough/passthrough.wasm" \
    "$EXAMPLES/c-passthrough/passthrough.c"
else
  echo "clang not found; skipping C example."
fi

echo "Done."
