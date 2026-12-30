# fun-edit-pro

Cross-platform, **audio-only** multitrack editor (Rust) — a clean-room, Cool Edit Pro–style project.

## What works now (usable MVP)

- `iced` desktop app (cross-platform UI stack)
- Create/add tracks (audio-only, no MIDI)
- Import WAV clips onto selected track (auto linear-resample to project sample rate)
- Timeline canvas with waveform peaks, track lanes, clip selection, zoom, and playhead
- Click timeline to seek; click clip to select
- Clip editing: nudge left/right, trim start/end, delete
- Per-track gain/pan/mute/solo
- Play / Stop / Rewind (mix playback)
- Export mixdown to WAV (32-bit float)
- Save/load project as JSON (`.funproj.json`), with missing-source report on load

## Build / Run

```powershell
cd C:\Users\keste\Documents\projects\fun-edit-pro
cargo run -p fun-app
```

Enable plugin format scaffolding/features:

```powershell
cargo run -p fun-app --features clap,vst2,vst3
```

## Architecture

- `fun-core` — project/timeline model (`Project/Track/Clip/Transport`)
- `fun-dsp` — real-time `AudioEffect` trait + built-in gain effect
- `fun-audio` — WAV decode/write, peak generation, mixdown render, `cpal` playback engine
- `fun-plugins` — plugin host abstraction + feature flags for `clap`, `vst2`, `vst3` (hosts pending)
- `fun-app` — `iced` UI

## Notes

- Audio-only by design (no MIDI).
- Plugin formats are cross-platform as host targets, but plugin binaries are OS/arch-specific.
- VST2 is legacy/optional (deprecated SDK/licensing caveats); CLAP/VST3 are preferred long-term targets.
- Real-time safety rule: no allocation/locking on the audio callback thread.
- Current playback is offline-render-then-play (safe MVP). Next step is a real-time mixing graph.
- Project save/load stores clip source paths.

## Next steps

1. Real-time multitrack mixing engine (lock-free graph, clip scheduling).
2. Timeline drag/drop clip move + split + snap/scroll.
3. Built-in effect chain UI (uses `fun-dsp` trait).
4. CLAP effect hosting (scan/load/process/params/state), then VST3, then optional VST2.
5. Native plugin editor embedding (phase 2).
