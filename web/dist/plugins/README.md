# Fun Edit Pro Plugin Standard (v1)

A plugin package is a folder/bundle containing:

- `myplugin.json` (required) - manifest
- `myplugin.wasm` (optional for JS-only/builtin wrappers, required for DSP WASM plugins) - DSP module
- `myplugin.png` (optional) - icon
- `myplugin.presets.json` (optional) - presets

## Manifest (`*.json`)
```json
{
  "id": "vendor.effect",
  "name": "Effect Name",
  "version": "1.0.0",
  "author": "Author",
  "category": "Amplitude|Delay Effects|Filters|Time/Pitch|Generate|Analysis|Other",
  "description": "What it does",
  "icon": "myplugin.png",
  "wasm": "myplugin.wasm",
  "presets": "myplugin.presets.json",
  "params": [
    { "id": "gainDb", "name": "Gain", "type": "float", "min": -60, "max": 24, "default": 0, "unit": "dB" }
  ],
  "entry": { "process": "process", "abi": "fun-dsp-v1" }
}
```

## Presets (`*.presets.json`)
```json
{
  "plugin": "vendor.effect",
  "presets": [
    { "name": "Default", "values": { "gainDb": 0 } }
  ]
}
```

## WASM ABI (`fun-dsp-v1`)
Minimal ABI (current loader support):
- export `memory`
- export `alloc(len: i32) -> i32` (optional but recommended)
- export `free(ptr:i32,len:i32)` (optional)
- export `process(ptr:i32, len:i32, sampleRate:i32, channels:i32)` 
  - `ptr` points to float32 mono channel samples in linear memory (host processes channels sequentially).
- optional: export `process_gain(ptr:i32, len:i32, sampleRate:i32, channels:i32, gainDb:f32)` 
  - host uses this when a `gainDb` param is present.

The host may also pass params as JSON in a future ABI (`process_with_params`). Keep exports stable.

## Loading
In the web app: File -> Load Plugin Package (.json+.wasm+.png+.presets) and select the files.
