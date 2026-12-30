# C# Gain (NetWasm prototype)

This example shows the intended C# plugin shape for Fun Edit Pro.

## ABI (export/ABI adapter)
Fun Edit Pro host currently supports this **prototype scalar ABI** for WASM exports:
- export name: `fun_process_sample` (also accepts `processSample` / `ProcessSample`)
- signature: `(sample: f32, gainDb: f32) -> f32`
- manifest: `"abi": "fun-dotnet-scalar-v1"` (or `fun-jvm-scalar-v1`)

The host adapter loops over audio samples and calls this export for each sample.

## Build (NetWasm)
[NetWasm](https://www.netwasm.com/) compiles C#/.NET to standalone Wasm. Install NetWasm per its docs, then build/export so the function above is exposed as `fun_process_sample`.

> Note: NetWasm's default output is a standalone Wasm/WASI component/app model. You may need NetWasm export settings or a small host-side ABI adapter depending on the emitted module shape.

## Current status
- Host-side scalar ABI support: **implemented**.
- Actual NetWasm-compiled `.wasm` artifact: **not built in this repo** (requires NetWasm toolchain).
