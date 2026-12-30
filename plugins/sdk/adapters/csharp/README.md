# C# Adapter (FUPI)

Goal: expose the FUPI C ABI from a C# plugin implementation.

## Reality check
- NetWasm can compile C# to WASM, but default output is often WASI component/app-shaped or JsModule-shaped.
- A plain exported-function WASM ABI may require extra export wiring or a host adapter.

## Recommended path today
- Use NetWasm JsModule (`[JSExport]`) and provide a JS/managed adapter that implements the FUPI logical contract for the host.

## Future path
- Direct WASM exports matching `fun_plugin.h` (if toolchain/export model supports it).
- Or a NativeAOT-LLVM style toolchain producing plain WASM exports.
