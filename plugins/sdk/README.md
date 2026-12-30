# Fun Universal Plugin Interface (FUPI) — Draft

This is a **proposed** standard plugin interface for Fun Edit Pro. It is not a fully tested/stable ABI yet.

## Goal

Define one standard C-compatible ABI so Fun Edit Pro can load plugins written in many languages.

**One ABI, not one source language.** Plugins may be authored in C, C++, Rust, Zig, C#, Java, Kotlin, etc., but they must expose the same ABI contract (directly or via an adapter).

## Architecture

| Layer | Responsibility |
|---|---|
| Fun Edit Pro host | Loads plugins, validates ABI, owns buffers, schedules audio |
| Standard C ABI | Defines exported functions, types, and data layout |
| Language adapter | Maps the ABI to a language/runtime implementation |

### Adapter types

**Direct WASM adapter** (preferred for real-time DSP)
- C / C++ (`extern "C"`)
- Rust (`extern "C"` / `#[no_mangle]`)
- Zig (`export fn`)

**Managed-language adapter** (runtime/toolchain-dependent)
- C# (NetWasm / NativeAOT-LLVM experiments)
- Java / Kotlin (JWebAssembly/JVM-bytecode-to-WASM or JS bridge)

Managed runtimes may require generated JS/runtime glue (e.g. NetWasm JsModule). In that case, the *logical* FUPI contract remains the same, but the host uses a managed adapter.

## ABI rules (draft)

- ABI version is checked before use (`fun_get_abi_version`).
- 32-bit linear-memory offsets for pointers (`uint32_t`).
- Audio samples are 32-bit float (`float` / f32).
- Audio is processed in **blocks** (`frames`), not per-sample host calls.
- Buffers are allocated/owned by host (or via `fun_alloc` when needed) and reused.
- Plugin instances have independent state.
- Parameters use stable numeric IDs.
- No blocking operations in `fun_process`.
- Host validates pointers/lengths before calling.
- Processing is not assumed concurrent unless explicitly declared by extension.

## Memory / audio layout (draft)

- Default layout: **interleaved f32** (`[L0,R0,L1,R1,...]`) for `channels` configured in `fun_prepare`.
- `input_ptr` and `output_ptr` point to `frames * channels * sizeof(float)` bytes.
- Plugins may process in-place only if host passes same pointer (to be decided explicitly).

## Files

- `include/fun_plugin.h` — C ABI header (draft)
- `adapters/` — language adapter notes/templates
- `examples/` — example plugins
- `host/` — host loader reference (TypeScript)
- `tests/` — ABI/memory/audio/parameter test plan

## Status

Draft/proposal. Existing Fun Edit Pro plugins currently use the older `fun-dsp-v1`/JS plugin paths; migration should be incremental with compatibility adapters.
