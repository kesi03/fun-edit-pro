# C# Gain (NetWasm JsModule) - real buildable path

This uses **NetWasm JsModule** (`[JSExport]`) to compile C# into a JS module + WASM runtime.

## Build
```bash
dotnet publish -c Release
```

Publish output includes `GainJs.mjs`, `GainJs.wasm`, and NetWasm runtime `.mjs` files.

## Why this path works
- Fun Edit Pro supports `fun-js-v1` JS plugins.
- NetWasm JsModule exports callable C# methods through a generated JS module (`open()` then `processSample`).

## Integration options
1. **Wrapper (recommended):** use `wrapper.js` (fun-js-v1) which imports the published `GainJs.mjs`.
2. **Direct host load:** host has basic NetWasm `open()` auto-detection when a module exports `open()` and `processSample` (best when module URL/imports resolve).

## Note
The generated module has relative imports (runtime/wasm files), so load it from a served folder (Electron plugins home / dev server) rather than as a single blob file.
