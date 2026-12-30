# Plugin GUI Architecture (Draft) — inspired by VIBE FM

This note captures a GUI direction for Fun Edit Pro plugins. It borrows the **architecture idea** from VIBE FM (firmware declares interface; host renders it), not its implementation.

## Core idea

One WASM plugin + one universal DSP API + one universal GUI API.

Plugins should not need to ship browser-specific HTML/CSS/JS for basic editors. The host (web/Electron) renders controls and forwards events.

## VIBE FM pattern (reference)

VIBE FM SDK concepts (study only):
- Firmware exposes params/layout/editor metadata (`vibe_params`, `vibe_param_groups`, `vibe_editor`).
- Firmware can draw its own screen (`vibe_on_draw`).
- Host/emulator loads WASM, supplies host APIs, renders screen, routes touch/input/audio.

Useful reference points (architecture only):
- https://github.com/VIBE-FM/vibe-fm-sdk

> Caution: VIBE FM emulator/host code may have redistribution/modification constraints. Do not copy implementation; reimplement the pattern for Fun Edit Pro.

## Proposed Fun Edit Pro GUI modes

### Mode 1: Automatic editor (preferred for most effects)
Host generates UI from plugin parameter/group metadata.

Example manifest shape (proposed):
```json
{
  "ui": {
    "type": "auto",
    "groups": [
      {
        "name": "Compressor",
        "parameters": ["threshold", "ratio", "attack", "release"]
      }
    ]
  }
}
```

Best for: EQ, compressor, delay, gain, utility effects.

### Mode 2: Custom editor (for complex plugins)
Plugin describes/draws its own interface via a standard host-backed drawing API (Canvas/WebGL in browser, equivalent in Electron).

Best for: synthesizers, samplers, visual analyzers, complex instruments.

## Proposed custom UI API (draft, Fun Edit Pro)

Not implemented. Example direction:

```c
void fun_ui_begin(uint32_t width, uint32_t height);
void fun_ui_knob(uint32_t parameter_id, float x, float y, float radius);
void fun_ui_slider(uint32_t parameter_id, float x, float y, float width, float height);
void fun_ui_label(const char* text, float x, float y);
void fun_ui_end(void);
```

Or a draw-command/event model:
- host calls `fun_ui_draw(...)` with a command buffer / framebuffer
- host sends pointer/key/touch events to plugin
- plugin emits parameter changes via standard param API

## Design rules

- Same plugin ABI works in browser and Electron.
- GUI API is optional; DSP ABI remains usable headless.
- Host owns rendering surface/input routing.
- Plugin UI must not block audio thread.
- Parameters remain the source of truth (host can automate/persist them).
- Prefer declarative auto-UI first; custom UI second.

## Relation to FUPI

- FUPI (DSP ABI) = audio processing contract.
- FUPI-UI (future) = optional UI contract.
- Keep both minimal/stable; add extensions for MIDI, instruments, meters, sidechain, automation.

## Current Fun Edit Pro implementation (draft)

- **Auto UI**: manifest `ui.type="auto"` + `ui.groups[]` renders grouped params in the effect dialog. Param `control` hints: `slider|knob|toggle|select`.
- **Custom UI**: manifest `ui.type="custom"` + `ui.entry="ui/index.html"` (or package HTML file) is shown in a sandboxed iframe in the effect dialog.
- **`window.fun` shim** (injected by host into custom UI iframe):
  - `await window.fun.ready` — resolves when host sends ready
  - `window.fun.params` / `window.fun.values` / `window.fun.manifest` / `window.fun.theme`
  - `window.fun.setParam(id, value)` / `window.fun.set(id, value)`
  - `window.fun.getValues()`
  - `window.fun.onValues(cb)` — called with latest values (and immediately if available)
- **Bridge messages** (postMessage, low-level):
  - host -> iframe: `fun:ready` `{manifest, params, values, theme}`, `fun:values` `{values, params}`
  - iframe -> host: `fun:setParam`/`fun:set` `{id, value}`, `fun:getParams`/`fun:getValues`

This is intentionally close to VIBE FM's `window.vibe` model (host is source of truth, simple param bridge, sandboxed UI) but implemented independently for Fun Edit Pro.

