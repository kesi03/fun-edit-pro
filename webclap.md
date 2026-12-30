# WebCLAP / CLAP-in-browser Notes (Fun Edit Pro)

This document captures the feasibility of supporting **WebCLAP (WCLAP)** in Fun Edit Pro.

## TL;DR

- **Yes, CLAP-style plugins can run in browsers** via WebCLAP (CLAP API adapted for WebAssembly).
- **No, existing native Windows `.clap` binaries cannot be loaded directly** into the browser. They must be rebuilt from source to WASM/WebCLAP-compatible modules.
- Best path for Fun Edit Pro: **add WebCLAP as another plugin format/adapter**, not a replacement for existing `fun-js-v1` / `fun-dsp-v1` / FUPI work.

## What WebCLAP is

WebCLAP uses the CLAP plugin API model but targets WebAssembly so plugins can run in browser hosts.

| Feature | Native CLAP | WebCLAP |
|---|---|---|
| Format | Native binary (`.clap`) | WebAssembly module (`.wasm`) + web host packaging |
| Runs in browser | No | Yes |
| Audio processing | Native CPU | WASM (often in AudioWorklet) |
| Parameters/automation | Yes | Yes |
| MIDI/note events | Yes | Yes |
| GUI | Native/UI framework | Browser-compatible UI (HTML/CSS/JS/Canvas/WebGL) |
| Existing native plugins | Directly supported by native hosts | Need source rebuild to WASM |

## Projects to study (architecture/reference)

- **WebCLAP org**: https://github.com/WebCLAP
- **Browser test host**: https://github.com/WebCLAP/browser-test-host (AudioWorklet integration, WASM plugin loading, C++/JS host pieces)
- **WebDawPlugin scaffold**: https://github.com/WebDawPlugin/WebDawPlugin (WebCLAP plugin scaffold with browser UI example)

> Check licenses/redistribution terms before copying code. Prefer learning the architecture and implementing Fun Edit Pro's own host adapter.

## Important limitation: native `.clap` files

A Windows `.clap` plugin is native machine code (DLL-style binary interface in practice). Browsers execute WASM/JS, not native Windows plugin binaries.

To run an existing CLAP plugin in browser you generally need:
- plugin source code
- WASM-capable build toolchain
- compatible dependencies (no native-only UI/OS libs)
- WebCLAP-compatible build/runtime expectations

Closed-source native CLAP plugins generally cannot be auto-converted.

## How this fits Fun Edit Pro

Keep existing formats; add WebCLAP as another loader/adapter:

| Plugin format | Status / path |
|---|---|
| `fun-js-v1` (JS) | Supported now |
| `fun-dsp-v1` (raw WASM) | Supported now (legacy/simple) |
| FUPI (draft C ABI) | Draft scaffold + C/Rust examples + host detection |
| C# NetWasm JsModule | Buildable path via JS wrapper |
| Java/Kotlin JWebAssembly | Experimental scalar WASM path works |
| **WebCLAP** | Proposed new host adapter |

## Integration sketch (future)

1. **WebCLAP host adapter** in web app (main thread + AudioWorklet).
2. Load `.wasm` WebCLAP module and provide required host imports/runtime.
3. Map CLAP params/ports/events/state to Fun Edit Pro track/mixer/automation model.
4. Support browser UI package (`index.html/css/js`) for plugin GUI.
5. Optional: package as `.wclap.zip` (module + manifest + ui assets).

## GUI implications

WebCLAP plugins can have browser-compatible GUIs (HTML/CSS/JS). Native Windows GUI code (Win32/Qt/etc.) will not run in browser as-is.

This fits Fun Edit Pro's planned GUI direction:
- auto UI from declared parameters
- custom browser UI when needed
- same host concepts for browser/Electron

## Recommendation

- Do **not** replace current Fun Edit Pro plugin work.
- **Add WebCLAP hosting** as an interoperability target.
- Use CLAP/WebCLAP concepts to inform FUPI extensions (params, events, state, ports, lifecycle).
- Long-term: same plugin source may target both native CLAP and WebCLAP/WASM.
