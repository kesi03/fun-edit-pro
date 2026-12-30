# Kotlin Gain Example

## Recommended path (WASM)
Use **[JWebAssembly](https://github.com/i-net-software/JWebAssembly)** with Kotlin/JVM output.

Why it fits:
- JWebAssembly compiles **Java bytecode** to WASM, so Kotlin (JVM target) can work.
- Gradle plugin available; Kotlin/JVM projects can feed class files to the compiler.

Caveats for Fun Edit Pro plugins:
- Not a full JVM/runtime; use only supported APIs or `@Import`/host-provided functions.
- Our `fun-dsp-v1` ABI (linear-memory float buffers) may need a small adapter around JWebAssembly's output/memory model.
- GC/exception-handling WASM features are optional in JWebAssembly (`wasm.use_gc`, `wasm.use_eh`) and require modern runtimes.

## Current loadable option
Package a Kotlin/JS-compiled module as `fun-js-v1` (manifest `module` points to JS export `process`).

## Files
- `GainPlugin.kt` — Kotlin DSP reference.
- `gain.json` — manifest.
