# C# / .NET WASM Plugin Notes (Fun Edit Pro)

This document explains the current C#/.NET -> WebAssembly situation for Fun Edit Pro plugins, for other AI agents/contributors.

## TL;DR

- **Blazor WebAssembly is not a fit** for this project's plugin model.
- **NetWasm is promising**, but its normal output is a WASI/component/app (or JS module), not a plain plugin-export WASM ABI.
- **What works now:** NetWasm **JsModule** (`[JSExport]`) compiled to a JS module + WASM runtime, loaded via Fun Edit Pro's `fun-js-v1` JS plugin path (wrapper/host auto-detect).
- **What is not finished:** a verified plain C#-compiled `.wasm` that directly exports Fun Edit Pro's raw WASM plugin ABI (`fun_process_sample` / `fun-dsp-v1`).

## What Fun Edit Pro expects (plugin ABI)

Fun Edit Pro loads plugin packages (manifest + code/assets). Two practical runtime shapes:

### 1) Raw WASM plugin ABI (host instantiates WASM and calls exports)

Current/simple ABI (v1 style, used by Rust/C examples):
- `alloc(len) -> ptr`
- `process(ptr, len, sampleRate, channels)` (or `process_gain(...)`)
- `free(ptr, len)`

Prototype scalar ABI (added for JVM/NetWasm experiments):
- export: `fun_process_sample(sample: f32, gainDb: f32) -> f32` (also accepts `processSample` / `ProcessSample`)
- manifest: `"abi": "fun-dotnet-scalar-v1"` or `"fun-jvm-scalar-v1"`
- host loops samples and calls the export per sample (simple but not efficient)

Host code: `web/src/main.ts` (WASM/JS plugin loader and ABI adapters).

### 2) JS plugin ABI (`fun-js-v1`) (works today)

Manifest:
- `"abi": "fun-js-v1"`
- `"module": "my-plugin.js"`

Module export:
```js
export function process({ channels, sampleRate, params, context, state }) {
  // mutate channels in place
}
```

This is the easiest path for C# when using NetWasm JsModule, because NetWasm can publish a JS-callable module.

## Why Blazor WASM is not suitable here

Blazor WebAssembly is a framework/runtime for running a .NET **application** in the browser.

- It bootstraps a .NET runtime + app assemblies.
- It is designed for app UI/logic hosting, not for emitting a tiny standalone plugin `.wasm` that exports a DSP function with a simple C-style ABI.
- You can interop with JS from Blazor, but that still assumes the Blazor app/runtime model.

So Blazor is the wrong shape for "drop-in audio effect plugin module" in this project.

## NetWasm (what we tested)

NetWasm compiles C#/.NET to WebAssembly (AOT). We installed and tested:

- `dotnet 10.0.303`
- `NetWasm.Templates@0.18.1`
- JDK/Maven/Gradle also exist on the machine, but NetWasm is the C# path.

### NetWasm app output (works as app, not plugin ABI)

A `netwasm-app` publish produced WASM/component/runtime artifacts (including `Hello.core.wasm`, `Hello.wasm`, adapter/runtime files). This confirms NetWasm builds WASM, but the output is app/component-shaped (WASI/component runtime model), not a plain Fun Edit Pro plugin export.

### NetWasm JsModule output (real buildable path)

A `JsModule` project with `[JSExport]` built successfully and produced:

- `GainJs.mjs`
- `GainJs.wasm`
- `GainJs.d.mts`
- NetWasm runtime `.mjs` files

Example source in repo:
- `plugins/examples/csharp-netwasm-jsmodule/GainJs.csproj`
- `plugins/examples/csharp-netwasm-jsmodule/GainPlugin.cs`
- `plugins/examples/csharp-netwasm-jsmodule/wrapper.js` (`fun-js-v1` wrapper)
- `plugins/examples/csharp-netwasm-jsmodule/README.md`

Build:
```bash
dotnet publish -c Release
```

The generated module uses `open()` and exposes exported methods (e.g. `processSample`). The wrapper adapts it to Fun Edit Pro's `fun-js-v1` `process({channels,...})` shape.

## The actual issue (C# raw WASM plugin)

The blocker is **ABI/export packaging**, not compilation.

1. **Output shape mismatch**
   - NetWasm default outputs are standalone WASI component/app or JS-module runtime bundles.
   - Fun Edit Pro raw WASM loader expects plain exported functions.

2. **Export ABI mismatch**
   - Even if a WASM is produced, it must export the exact function names/signatures the host calls.
   - C# method names/exports may not map directly unless explicitly exported/wrapped.

3. **Multi-file JS module loading constraints**
   - NetWasm JsModule publish output contains relative imports (`.mjs` runtime + `.wasm`).
   - Loading a single blob JS file breaks relative imports. It should be loaded from a served folder (Electron plugins home/dev server) or packaged so relative files resolve.

## What the host already supports (C#-related)

In `web/src/main.ts`:
- `fun-js-v1` JS plugins (including stateful plugins).
- WASM scalar export auto-detect: `fun_process_sample` / `processSample` / `ProcessSample`.
- Fallback stub imports for WASM instantiation (helps some JWebAssembly modules; also useful for experimentation).
- Basic NetWasm JsModule auto-detect when a JS module exports `open()` and a `processSample`-style method.

## Recommended paths (practical)

### Recommended now (C#)
Use **NetWasm JsModule + `[JSExport]` + `fun-js-v1` wrapper**.
- Buildable today.
- Fits existing host.
- Best developer experience for C#.

### Experimental (raw WASM ABI)
Try to produce/export a plain function matching `fun-dotnet-scalar-v1`:
- `fun_process_sample(sample, gainDb) -> sample`
- then package as `.wasm` + manifest.

This may require NetWasm-specific export settings/tooling or a custom adapter. Not fully verified end-to-end in this repo.

### Not recommended for plugins
- **Blazor app model** as a plugin (too heavy / wrong shape).

## Packaging notes

- Plugin packages can be `.json + .wasm/.js + presets + icon` or a `.funplugin.zip`.
- Existing packager: `plugins/package-plugins.py` (packages example folders with manifests).
- For NetWasm JsModule publish outputs, keep relative files together (runtime `.mjs`, `.wasm`, wrapper/manifest) when loading from folder/server.

## File pointers

- Plugin host/ABI adapters: `web/src/main.ts`
- Plugin format docs: `plugins.md`
- C# NetWasm JsModule example (buildable): `plugins/examples/csharp-netwasm-jsmodule/`
- C# NetWasm raw prototype notes: `plugins/examples/csharp-netwasm-gain/`
- Java JWebAssembly working example: `plugins/examples/java-jwebassembly-gain/`
- Kotlin JWebAssembly working example: `plugins/examples/kotlin-jwebassembly-gain/`

## Guidance for other agents

- Do not claim Blazor can be dropped in as a Fun Edit Pro WASM plugin.
- If implementing C# plugins, prefer the **NetWasm JsModule -> `fun-js-v1`** path first.
- If attempting raw WASM export, confirm the emitted module exports the exact ABI name/signature and can be instantiated without unsupported WASI/component imports (or add a host adapter).
- Keep plugin APIs simple and deterministic; prefer buffer ABI for real DSP performance.
