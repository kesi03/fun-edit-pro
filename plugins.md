# Fun Edit Pro Plugins (WASM + JS)

This document defines the plugin direction for Fun Edit Pro and the current/proposed ABIs.

## Goals
- Plugins can be authored in any language that compiles to **WebAssembly** (Rust, C/C++, Zig, AssemblyScript, Go/TinyGo, etc.).
- Also support **JavaScript plugins** for quick prototyping/light processing.
- Plugins process audio in/out, expose parameters, presets, and metadata.
- Host supports offline rendering now and real-time processing later.

## Inspiration (VST3 / CLAP concepts)
VST3 and CLAP separate:
- **Descriptor/metadata**: id, name, category, parameters.
- **Processor/DSP**: audio buffers in, audio buffers out, sample rate, block size, context.
- **Parameters/state**: typed params, preset/state save/restore.
- **Editor/UI** (optional): host or plugin UI.

Fun Edit Pro maps this to:
- **Manifest (`.json`)** = descriptor + param definitions + entrypoints.
- **WASM module (`.wasm`)** / **JS module (`.js`)** = DSP processor.
- **Preset file (`.presets.json`)** = preset/state values.
- **Icon (`.png`)** = UI metadata.
- **Host (web app / Electron)** = loader, UI, transport, audio graph, parameter bridge.

## Package format
A plugin package contains:
- `plugin.json` (required) - manifest
- `plugin.wasm` or `plugin.js` (required for real processing; manifest-only demos allowed)
- `plugin.png` (optional) - icon
- `plugin.presets.json` (optional) - presets

Example manifest (WASM):
```json
{
  "id": "vendor.gain",
  "name": "Simple Gain",
  "version": "1.0.0",
  "author": "Vendor",
  "category": "Amplitude",
  "description": "Gain in dB",
  "abi": "fun-dsp-v1",
  "wasm": "gain.wasm",
  "icon": "gain.png",
  "presets": "gain.presets.json",
  "params": [
    { "id": "gainDb", "name": "Gain", "type": "float", "min": -60, "max": 24, "default": 0, "step": 0.1, "unit": "dB" }
  ],
  "entry": { "process": "process", "abi": "fun-dsp-v1" }
}
```

## WASM ABI v1 (current, simple)
Current host loader supports:
- `memory` export
- `alloc(len: i32) -> i32` (optional but recommended)
- `free(ptr: i32, len: i32)` (optional)
- `process(ptr: i32, len: i32, sampleRate: i32, channels: i32)` 
- optional `process_gain(ptr, len, sampleRate, channels, gainDb: f32)`

How v1 works:
1. Host takes one audio channel at a time (Float32).
2. Host allocates/copies samples into WASM memory.
3. Host calls `process` (or `process_gain`).
4. Host reads back samples from WASM memory into the channel buffer.

Limitations: mono-per-call, no true stereo-linked processing, no sidechain/events.

## WASM ABI v2 (proposed, VST3/CLAP-inspired)
v2 keeps v1 compatibility and adds real in/out buffers + param/state.

### Required exports
- `memory`
- `fun_plugin_api_version() -> i32` (returns `2`)
- `fun_create(sample_rate: f32, max_block: i32, channels: i32) -> i32` (instance handle/id)
- `fun_destroy(instance: i32)`

### Audio processing
- `fun_process(instance: i32, in_ptr: i32, out_ptr: i32, frames: i32, channels: i32, sample_rate: f32) -> i32`

Buffer layout (interleaved):
- `in_ptr` points to `frames * channels` `f32` values: `[L0,R0,L1,R1,...]`
- `out_ptr` points to `frames * channels` `f32` values.
- Plugin reads input and writes output. In-place is allowed when `in_ptr == out_ptr`.

### Parameters
- `fun_set_param_f32(instance, param_id_ptr, param_id_len, value) -> i32`
- `fun_get_param_f32(...) -> f32`
- or JSON blob: `fun_set_params_json(instance, json_ptr, json_len) -> i32`

### State / presets
- `fun_get_state_json(instance, out_ptr, out_cap) -> i32` (bytes written)
- `fun_set_state_json(instance, json_ptr, json_len) -> i32`

### Optional extensions
- `fun_reset(instance)`
- `fun_tail_seconds(instance) -> f32` (reverb/delay tails)
- `fun_latency_frames(instance) -> i32`
- `fun_process_events(...)` (future MIDI/automation)

## JavaScript plugin ABI (proposed: `fun-js-v1`)
JS plugins are useful for prototyping and light DSP. WASM is preferred for heavy DSP.

Manifest:
```json
{
  "id": "vendor.jscomp",
  "name": "JS Gain",
  "version": "1.0.0",
  "abi": "fun-js-v1",
  "module": "plugin.js",
  "entry": { "kind": "js", "module": "plugin.js", "process": "process" },
  "params": [
    { "id": "gainDb", "name": "Gain", "type": "float", "min": -24, "max": 24, "default": 0 }
  ]
}
```

Module:
```js
export function process({ channels, sampleRate, params, context }) {
  // channels: Float32Array[] (in-place)
  // params: object
  // return void
}
```

Host loading:
- Read manifest + JS file
- Create Blob URL and `import()` module
- Validate exported `process`
- Register in same plugin registry as WASM/builtin effects

Safety note: JS plugins are not sandboxed like WASM. Prefer running in a **Worker** (or sandboxed iframe) and pass audio blocks/params via messages. Only trusted/local plugins should run on main thread.

## Host <-> Plugin communication
### Offline render (current app path)
- Host renders selected clip/track to Float32 buffers.
- For each block/channel:
  - write input to WASM memory / JS buffers
  - call process
  - read output
- Host applies params from dialog/preset.

### Real-time (future)
- Run WASM/JS processor in an AudioWorklet/Worker.
- Main thread sends param changes via messages/SAB.
- Worklet copies input blocks, calls process, outputs audio.
- No DOM access inside worklet; UI stays on main thread.

## Plugin loading (Electron + Browser + GitHub Pages)

### Unified registry
All sources load into the same plugin registry:
- **Bundled** (same-origin): `web/public/plugins/index.json` (works on GitHub Pages and locally).
- **Imported memory slots**: file picker/drag-drop (`.json/.wasm/.js/.png/.presets`).
- **Persistent slots (browser)**: store package bytes in **IndexedDB**.
- **Local folder (browser)**: File System Access API (`showDirectoryPicker()`), persist handle in IndexedDB (permission may need re-prompt).
- **Local home (Electron)**: scan plugin folder on disk.

### Electron
- Default: `app.getPath('userData')/plugins`
- Optional override: `FUN_EDIT_PLUGINS_HOME`
- IPC: `plugins:list`, `plugins:readPackage`, `plugins:import`, `plugins:remove`

### Browser
- Bundled plugins via fetch.
- Folder access via File System Access API (Chromium) when available.
- Fallback: file import + IndexedDB persistence.

### GitHub Pages
- Bundled plugins ship with the site.
- User plugins loaded via folder picker/import and stored in IndexedDB (cannot write to repo).

## Plugin types to target
- **Echo / Delay**: audio in/out + delay line state.
- **Convolution reverb**: audio in/out + impulse response/state (shared send/return bus).
- **NAM / guitar amp models**: audio in/out + model weights/state.
- **Dynamics/EQ/utility**: standard insert/send effects.

## Examples
See `plugins/examples/`:
- `js-gain/` - JavaScript plugin example
- `rust-gain/` - WASM gain example (v1)
- `rust-clipper/` - WASM clipper showing v1 + proposed v2 in/out
- `c-passthrough/` - C passthrough showing v1 + proposed v2 in/out

## Language support (examples / paths)
- **C / C++**: compile to WASM (clang/emscripten). Best for DSP.
- **Rust**: compile to WASM (`wasm32-unknown-unknown`/wasm-pack). Best for DSP.
- **Go**: TinyGo -> WASM.
- **C#**: [NetWasm](https://www.netwasm.com/) compiles C#/.NET CIL to standalone Wasm/WASI components (AOT). For Fun Edit Pro's simple function-export plugin ABI, an export/ABI adapter is needed; JS interop is the easiest path today.
- **Python**: Pyodide (JS runtime) for prototyping; WASM-compiled Python DSP is possible but heavy.
- **JavaScript**: native `fun-js-v1` plugins (quick prototyping).
- **TypeScript**: compile to JS and package as `fun-js-v1`.
- **Kotlin**: **JWebAssembly** can compile Kotlin/JVM bytecode to WASM; Kotlin/JS is also viable for `fun-js-v1`.
- **Java**: **[JWebAssembly](https://github.com/i-net-software/JWebAssembly)** compiles Java bytecode to WASM (`.wasm`/`.wat`) and can also handle other JVM languages. Use `@Export`/`@Import` (`de.inetsoftware:jwebassembly-api`) and Gradle/Maven integration. Caveat: not a full JVM; Fun Edit Pro's current `fun-dsp-v1` float-buffer ABI may need an adapter (memory/layout differs from the simple C-style ABI).

Additional example folders: `plugins/examples/ts-gain`, `plugins/examples/go-gain`, `plugins/examples/csharp-gain`, `plugins/examples/python-gain`, `plugins/examples/kotlin-gain`, `plugins/examples/java-gain`.

## JVM / .NET prototype ABI (adapter)
For JWebAssembly/NetWasm-style exports, the host also supports a prototype scalar ABI:
- export `fun_process_sample(sample: f32, gainDb: f32) -> f32` (or `processSample`)
- manifest: `"abi": "fun-jvm-scalar-v1"`

This is simple but per-sample (not efficient). It exists to make Java/Kotlin/C# WASM prototypes loadable; prefer buffer ABIs (`fun-dsp-v1` / v2) for real DSP.

## Zip packaging
Plugins can be distributed as a single `.zip` for easy upload:
```
my-effect.funplugin.zip
  ├─ my-effect.json
  ├─ my-effect.wasm (or .js)
  ├─ my-effect.png
  └─ my-effect.presets.json
```
Host flow: unzip in memory -> locate manifest -> load referenced files -> register plugin (or save as IndexedDB memory slot).
