use wasm_bindgen::prelude::*;
use fun_core::Project;

#[wasm_bindgen]
pub struct WasmProject {
    inner: Project,
}

#[wasm_bindgen]
impl WasmProject {
    #[wasm_bindgen(constructor)]
    pub fn new(name: String, sample_rate: u32) -> Self {
        Self { inner: Project::new(name, sample_rate) }
    }
    pub fn add_track(&mut self, name: String) { self.inner.add_track(name); }
    pub fn to_json(&self) -> String { serde_json::to_string(&self.inner).unwrap_or_else(|_| "{}".into()) }
}

#[wasm_bindgen]
pub fn compute_peaks(samples: &[f32], bins: usize) -> Vec<f32> {
    let bins = bins.max(1);
    let frames = samples.len();
    let bin_size = (frames / bins).max(1);
    let mut out = Vec::with_capacity(bins * 2);
    let mut i = 0usize;
    while i < frames {
        let end = (i + bin_size).min(frames);
        let mut min = 1.0f32;
        let mut max = -1.0f32;
        for &v in &samples[i..end] {
            if v < min { min = v; }
            if v > max { max = v; }
        }
        if min > max { min = 0.0; max = 0.0; }
        out.push(min); out.push(max);
        i = end;
        if out.len() / 2 >= bins { break; }
    }
    out
}

#[wasm_bindgen]
pub fn apply_gain(samples: &mut [f32], gain_db: f32) {
    let g = 10.0f32.powf(gain_db / 20.0);
    for s in samples.iter_mut() { *s *= g; }
}

#[wasm_bindgen]
pub fn normalize(samples: &mut [f32]) {
    let mut peak = 0.0f32;
    for &s in samples.iter() { peak = peak.max(s.abs()); }
    if peak > 0.0 {
        let g = 1.0 / peak;
        for s in samples.iter_mut() { *s *= g; }
    }
}

#[wasm_bindgen]
pub fn fade_in(samples: &mut [f32], frames: usize) {
    let n = frames.min(samples.len()).max(1);
    for i in 0..n { samples[i] *= i as f32 / n as f32; }
}

#[wasm_bindgen]
pub fn fade_out(samples: &mut [f32], frames: usize) {
    let len = samples.len();
    let n = frames.min(len).max(1);
    for i in 0..n { let idx = len - n + i; let t = 1.0 - (i as f32 / n as f32); samples[idx] *= t; }
}

#[wasm_bindgen]
pub fn mix_stereo(tracks: &[f32], track_count: usize, frames: usize) -> Vec<f32> {
    // tracks layout: [track0_L...track0_Ln, track0_R..., ...] not used.
    // Simplified: interleaved stereo tracks concatenated: track_count * frames*2
    let mut out = vec![0.0f32; frames * 2];
    let stride = frames * 2;
    for t in 0..track_count {
        let base = t * stride;
        if base + stride > tracks.len() { break; }
        for i in 0..stride { out[i] += tracks[base + i]; }
    }
    for s in &mut out { *s = s.clamp(-1.0, 1.0); }
    out
}
