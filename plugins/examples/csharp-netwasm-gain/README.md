# C# Gain (NetWasm prototype)

[NetWasm](https://www.netwasm.com/) compiles C#/.NET CIL to standalone WebAssembly (including WASI components) with an AOT compiler/runtime.

## Why it matters
- Native C# toolchain path (no CLR/Mono runtime shipped as app DLLs in the usual way).
- Good fit for C# developers.

## Caveat for Fun Edit Pro
- NetWasm's default output model is a standalone Wasm/WASI component/app, not our simple `fun-dsp-v1` plugin export ABI.
- To load as a Fun Edit Pro effect plugin, we need either:
  - a NetWasm build/export mode that exposes plain functions like `fun_process_sample`, or
  - a host adapter for the NetWasm/WASI component ABI.

For now this is a **prototype/reference** example. For loadable DSP today, use Rust/C/TinyGo (`fun-dsp-v1`) or JS (`fun-js-v1`).
