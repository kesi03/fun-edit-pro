use anyhow::{Context, Result};
use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use fun_core::Project;
use std::collections::HashMap;
use std::path::Path;
use std::sync::{
    atomic::{AtomicBool, AtomicUsize, Ordering},
    Arc,
};
use tracing::{info, warn};

/// Decoded audio buffer (interleaved f32).
#[derive(Debug, Clone)]
pub struct AudioBuffer {
    pub channels: u16,
    pub sample_rate: u32,
    pub samples: Vec<f32>, // interleaved
}

#[derive(Debug, Clone)]
pub struct Peaks {
    pub samples_per_bin: usize,
    /// (min, max) per bin, mixed to mono for display.
    pub bins: Vec<(f32, f32)>,
}

impl AudioBuffer {
    pub fn from_wav(path: impl AsRef<Path>) -> Result<Self> {
        let path = path.as_ref();
        let mut reader = hound::WavReader::open(path)
            .with_context(|| format!("failed to open WAV: {}", path.display()))?;
        let spec = reader.spec();
        let channels = spec.channels;
        let sample_rate = spec.sample_rate;

        let samples: Vec<f32> = match spec.sample_format {
            hound::SampleFormat::Float => reader
                .samples::<f32>()
                .collect::<std::result::Result<Vec<_>, _>>()
                .context("failed to read float WAV samples")?,
            hound::SampleFormat::Int => {
                let max = (1_i64 << (spec.bits_per_sample.saturating_sub(1))) as f32;
                reader
                    .samples::<i32>()
                    .map(|s| s.map(|v| v as f32 / max))
                    .collect::<std::result::Result<Vec<_>, _>>()
                    .context("failed to read int WAV samples")?
            }
        };

        Ok(Self {
            channels,
            sample_rate,
            samples,
        })
    }

    pub fn write_wav(&self, path: impl AsRef<Path>) -> Result<()> {
        let path = path.as_ref();
        let spec = hound::WavSpec {
            channels: self.channels.max(1),
            sample_rate: self.sample_rate.max(1),
            bits_per_sample: 32,
            sample_format: hound::SampleFormat::Float,
        };
        let mut writer = hound::WavWriter::create(path, spec)
            .with_context(|| format!("failed to create WAV: {}", path.display()))?;
        for &s in &self.samples {
            writer.write_sample(s).context("failed to write WAV sample")?;
        }
        writer.finalize().context("failed to finalize WAV")?;
        Ok(())
    }

    pub fn frames(&self) -> usize {
        if self.channels == 0 {
            0
        } else {
            self.samples.len() / self.channels as usize
        }
    }

    pub fn frame_at(&self, frame: usize) -> (f32, f32) {
        let ch = self.channels as usize;
        if ch == 0 || frame >= self.frames() {
            return (0.0, 0.0);
        }
        let idx = frame * ch;
        let left = self.samples.get(idx).copied().unwrap_or(0.0);
        let right = if ch > 1 {
            self.samples.get(idx + 1).copied().unwrap_or(left)
        } else {
            left
        };
        (left, right)
    }

    pub fn peaks(&self, samples_per_bin: usize) -> Peaks {
        let spb = samples_per_bin.max(1);
        let frames = self.frames();
        let mut bins = Vec::with_capacity(frames.div_ceil(spb));
        let mut i = 0usize;
        while i < frames {
            let end = (i + spb).min(frames);
            let mut min = 1.0f32;
            let mut max = -1.0f32;
            for f in i..end {
                let (l, r) = self.frame_at(f);
                let m = (l + r) * 0.5;
                if m < min { min = m; }
                if m > max { max = m; }
            }
            if min > max { min = 0.0; max = 0.0; }
            bins.push((min, max));
            i = end;
        }
        Peaks { samples_per_bin: spb, bins }
    }
}

/// Render a project mixdown to a stereo f32 buffer.
/// MVP: no resampling (sources assumed to match project rate), plugin DSP hosts pending.
/// Supports track inserts (pre/post gain effects), sends, and return buses.
pub fn render_project_mixdown(
    project: &Project,
    sources: &HashMap<String, AudioBuffer>,
    out_sample_rate: u32,
) -> AudioBuffer {
    let mut end_frame: u64 = out_sample_rate as u64; // at least 1s
    let any_solo = project.tracks.iter().any(|t| t.solo);

    for track in &project.tracks {
        if track.mute || (any_solo && !track.solo) { continue; }
        for clip in &track.clips { end_frame = end_frame.max(clip.start + clip.length); }
    }

    let mut master = vec![0.0f32; end_frame as usize * 2];
    let mut returns: Vec<Vec<f32>> = vec![vec![0.0f32; end_frame as usize * 2]; project.returns.len()];

    for track in &project.tracks {
        if track.mute || (any_solo && !track.solo) { continue; }

        let mut pre_gain_db = 0.0f32;
        let mut post_gain_db = 0.0f32;
        for fx in &track.effects {
            if !fx.enabled { continue; }
            if let fun_core::EffectKind::BuiltinGain { gain_db } = fx.kind {
                match fx.position {
                    fun_core::EffectPosition::PreFader => pre_gain_db += gain_db,
                    fun_core::EffectPosition::PostFader => post_gain_db += gain_db,
                }
            }
            // Plugin effects are modeled but not processed in this MVP render path yet.
        }

        let pre_gain = db_to_linear(pre_gain_db);
        let fader_gain = db_to_linear(track.gain_db);
        let post_gain = db_to_linear(post_gain_db);
        let (pan_l, pan_r) = pan_gains(track.pan);

        // Render track into temp stereo buffer
        let mut track_buf = vec![0.0f32; end_frame as usize * 2];
        for clip in &track.clips {
            let Some(source) = sources.get(&clip.source) else { continue; };
            let clip_gain = db_to_linear(clip.gain_db);
            let frames = clip.length as usize;
            for i in 0..frames {
                let src_frame = clip.source_offset as usize + i;
                let dst_frame = clip.start as usize + i;
                if dst_frame >= end_frame as usize { break; }
                let (mut l, mut r) = source.frame_at(src_frame);
                let fade_in = clip.fade_in_samples as usize;
                let fade_out = clip.fade_out_samples as usize;
                let mut fade = 1.0f32;
                if fade_in > 0 && i < fade_in { fade *= i as f32 / fade_in as f32; }
                if fade_out > 0 && i + fade_out > frames { let rem = frames.saturating_sub(i); fade *= rem as f32 / fade_out as f32; }
                let g = clip_gain * fade;
                l *= g; r *= g;
                let di = dst_frame * 2;
                track_buf[di] += l;
                track_buf[di + 1] += r;
            }
        }

        // Apply pre-fader inserts
        if pre_gain != 1.0 { for s in &mut track_buf { *s *= pre_gain; } }

        // Pre-fader sends (amount knob)
        for send in &track.sends {
            if !send.enabled || !send.pre_fader { continue; }
            if let Some(ret) = returns.get_mut(send.return_index) {
                let sg = db_to_linear(send.level_db);
                for i in 0..track_buf.len() { ret[i] += track_buf[i] * sg; }
            }
        }

        // Fader + pan
        for frame in track_buf.chunks_exact_mut(2) {
            let l = frame[0]; let r = frame[1];
            frame[0] = l * fader_gain * pan_l;
            frame[1] = r * fader_gain * pan_r;
        }

        // Post-fader inserts
        if post_gain != 1.0 { for s in &mut track_buf { *s *= post_gain; } }

        // Post-fader sends (amount knob) - this is the common "effect amount" send
        for send in &track.sends {
            if !send.enabled || send.pre_fader { continue; }
            if let Some(ret) = returns.get_mut(send.return_index) {
                let sg = db_to_linear(send.level_db);
                for i in 0..track_buf.len() { ret[i] += track_buf[i] * sg; }
            }
        }

        // Mix to master
        for i in 0..master.len() { master[i] += track_buf[i]; }
    }

    // Process and mix returns (global send effects)
    for (idx, ret_bus) in project.returns.iter().enumerate() {
        if ret_bus.mute { continue; }
        let Some(buf) = returns.get_mut(idx) else { continue; };
        let mut gain_db = ret_bus.gain_db;
        for fx in &ret_bus.effects {
            if !fx.enabled { continue; }
            if let fun_core::EffectKind::BuiltinGain { gain_db: g } = fx.kind { gain_db += g; }
            // Plugin effects pending.
        }
        let g = db_to_linear(gain_db);
        let (pan_l, pan_r) = pan_gains(ret_bus.pan);
        for i in (0..buf.len()).step_by(2) {
            master[i] += buf[i] * g * pan_l;
            master[i + 1] += buf[i + 1] * g * pan_r;
        }
    }

    for s in &mut master { *s = s.clamp(-1.0, 1.0); }
    AudioBuffer { channels: 2, sample_rate: out_sample_rate, samples: master }
}

fn db_to_linear(db: f32) -> f32 {
    if db <= -120.0 {
        0.0
    } else {
        10.0_f32.powf(db / 20.0)
    }
}

fn pan_gains(pan: f32) -> (f32, f32) {
    // equal-power pan
    let p = ((pan.clamp(-1.0, 1.0) + 1.0) * 0.5) * std::f32::consts::FRAC_PI_2;
    (p.cos(), p.sin())
}

/// Minimal playback engine skeleton.
pub struct AudioEngine {
    _stream: Option<cpal::Stream>,
    playing: Arc<AtomicBool>,
    position_frames: Arc<AtomicUsize>,
}

impl Default for AudioEngine {
    fn default() -> Self {
        Self {
            _stream: None,
            playing: Arc::new(AtomicBool::new(false)),
            position_frames: Arc::new(AtomicUsize::new(0)),
        }
    }
}

#[derive(Debug, Clone)]
pub struct AudioHostInfo {
    pub id: String,
    pub name: String,
}

#[derive(Debug, Clone)]
pub struct AudioDeviceInfo {
    pub name: String,
    pub is_default: bool,
}

pub fn list_hosts() -> Vec<AudioHostInfo> {
    cpal::available_hosts().into_iter().map(|id| {
        let name = format!("{:?}", id);
        AudioHostInfo { id: name.clone(), name }
    }).collect()
}

pub fn list_output_devices() -> Vec<AudioDeviceInfo> {
    let host = cpal::default_host();
    let default_name = host.default_output_device().and_then(|d| d.name().ok());
    let mut out = Vec::new();
    if let Ok(devs) = host.output_devices() {
        for d in devs {
            if let Ok(name) = d.name() {
                let is_default = default_name.as_ref() == Some(&name);
                out.push(AudioDeviceInfo { name, is_default });
            }
        }
    }
    out
}

pub fn list_input_devices() -> Vec<AudioDeviceInfo> {
    let host = cpal::default_host();
    let default_name = host.default_input_device().and_then(|d| d.name().ok());
    let mut out = Vec::new();
    if let Ok(devs) = host.input_devices() {
        for d in devs {
            if let Ok(name) = d.name() {
                let is_default = default_name.as_ref() == Some(&name);
                out.push(AudioDeviceInfo { name, is_default });
            }
        }
    }
    out
}

impl AudioEngine {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn is_playing(&self) -> bool {
        self.playing.load(Ordering::Relaxed)
    }

    pub fn position_frames(&self) -> usize {
        self.position_frames.load(Ordering::Relaxed)
    }

    pub fn stop(&mut self) {
        self.playing.store(false, Ordering::Relaxed);
        self._stream = None;
    }

    
pub fn play_buffer(&mut self, buffer: AudioBuffer) -> Result<()> { self.play_buffer_on_device(buffer, None) }

    pub fn play_buffer_on_device(&mut self, buffer: AudioBuffer, device_name: Option<&str>) -> Result<()> {
        self.stop();

        let host = cpal::default_host();
        let device = if let Some(name) = device_name {
            let mut found = None;
            if let Ok(devs) = host.output_devices() {
                for d in devs { if d.name().ok().as_deref() == Some(name) { found = Some(d); break; } }
            }
            found.context("selected output device not found")?
        } else {
            host.default_output_device().context("no default audio output device found")?
        };
        let config = device
            .default_output_config()
            .context("failed to get default output config")?;

        info!(
            "audio output: {} ({})",
            device.name().unwrap_or_else(|_| "unknown".into()),
            config.sample_format()
        );

        let stream_config: cpal::StreamConfig = config.clone().into();
        let out_channels = stream_config.channels as usize;
        let playing = self.playing.clone();
        let position = self.position_frames.clone();
        position.store(0, Ordering::Relaxed);
        playing.store(true, Ordering::Relaxed);

        let src_channels = buffer.channels as usize;
        let data = Arc::new(buffer.samples);
        let frames_total = if src_channels == 0 { 0 } else { data.len() / src_channels };

        let err_fn = |err| warn!("audio stream error: {err}");
        let stream = match config.sample_format() {
            cpal::SampleFormat::F32 => device.build_output_stream(
                &stream_config,
                move |out: &mut [f32], _| {
                    write_output(out, out_channels, &data, src_channels, frames_total, &playing, &position)
                },
                err_fn,
                None,
            )?,
            cpal::SampleFormat::I16 => device.build_output_stream(
                &stream_config,
                move |out: &mut [i16], _| {
                    write_output_i16(out, out_channels, &data, src_channels, frames_total, &playing, &position)
                },
                err_fn,
                None,
            )?,
            cpal::SampleFormat::U16 => device.build_output_stream(
                &stream_config,
                move |out: &mut [u16], _| {
                    write_output_u16(out, out_channels, &data, src_channels, frames_total, &playing, &position)
                },
                err_fn,
                None,
            )?,
            format => anyhow::bail!("unsupported output sample format: {format:?}"),
        };

        stream.play().context("failed to start audio stream")?;
        self._stream = Some(stream);
        Ok(())
    }
}

fn write_output(
    out: &mut [f32],
    out_channels: usize,
    data: &[f32],
    src_channels: usize,
    frames_total: usize,
    playing: &Arc<AtomicBool>,
    position: &Arc<AtomicUsize>,
) {
    for frame in out.chunks_mut(out_channels) {
        if !playing.load(Ordering::Relaxed) {
            for s in frame.iter_mut() { *s = 0.0; }
            continue;
        }
        let pos = position.load(Ordering::Relaxed);
        if pos >= frames_total || src_channels == 0 {
            playing.store(false, Ordering::Relaxed);
            for s in frame.iter_mut() { *s = 0.0; }
            continue;
        }
        let left = data[pos * src_channels];
        let right = if src_channels > 1 { data[pos * src_channels + 1] } else { left };
        match out_channels {
            0 => {}
            1 => frame[0] = (left + right) * 0.5,
            _ => {
                frame[0] = left;
                frame[1] = right;
                for s in frame.iter_mut().skip(2) { *s = 0.0; }
            }
        }
        position.store(pos + 1, Ordering::Relaxed);
    }
}

fn write_output_i16(out: &mut [i16], out_channels: usize, data: &[f32], src_channels: usize, frames_total: usize, playing: &Arc<AtomicBool>, position: &Arc<AtomicUsize>) {
    for frame in out.chunks_mut(out_channels) {
        if !playing.load(Ordering::Relaxed) { for s in frame.iter_mut() { *s = 0; } continue; }
        let pos = position.load(Ordering::Relaxed);
        if pos >= frames_total || src_channels == 0 { playing.store(false, Ordering::Relaxed); for s in frame.iter_mut() { *s = 0; } continue; }
        let left = data[pos * src_channels];
        let right = if src_channels > 1 { data[pos * src_channels + 1] } else { left };
        let to_i16 = |v: f32| (v.clamp(-1.0, 1.0) * i16::MAX as f32) as i16;
        match out_channels { 0 => {}, 1 => frame[0] = to_i16((left+right)*0.5), _ => { frame[0]=to_i16(left); frame[1]=to_i16(right); for s in frame.iter_mut().skip(2){*s=0;} } }
        position.store(pos + 1, Ordering::Relaxed);
    }
}

fn write_output_u16(out: &mut [u16], out_channels: usize, data: &[f32], src_channels: usize, frames_total: usize, playing: &Arc<AtomicBool>, position: &Arc<AtomicUsize>) {
    for frame in out.chunks_mut(out_channels) {
        if !playing.load(Ordering::Relaxed) { for s in frame.iter_mut() { *s = u16::MAX / 2; } continue; }
        let pos = position.load(Ordering::Relaxed);
        if pos >= frames_total || src_channels == 0 { playing.store(false, Ordering::Relaxed); for s in frame.iter_mut() { *s = u16::MAX / 2; } continue; }
        let left = data[pos * src_channels];
        let right = if src_channels > 1 { data[pos * src_channels + 1] } else { left };
        let to_u16 = |v: f32| (((v.clamp(-1.0, 1.0) * 0.5) + 0.5) * u16::MAX as f32) as u16;
        match out_channels { 0 => {}, 1 => frame[0] = to_u16((left+right)*0.5), _ => { frame[0]=to_u16(left); frame[1]=to_u16(right); for s in frame.iter_mut().skip(2){*s=u16::MAX/2;} } }
        position.store(pos + 1, Ordering::Relaxed);
    }
}


pub struct InputRecorder {
    _stream: cpal::Stream,
    data: Arc<std::sync::Mutex<Vec<f32>>>,
    channels: u16,
    sample_rate: u32,
    recording: Arc<AtomicBool>,
}

impl InputRecorder {
    pub fn start(device_name: Option<&str>) -> Result<Self> {
        let host = cpal::default_host();
        let device = if let Some(name) = device_name {
            let mut found = None;
            if let Ok(devs) = host.input_devices() {
                for d in devs { if d.name().ok().as_deref() == Some(name) { found = Some(d); break; } }
            }
            found.context("selected input device not found")?
        } else {
            host.default_input_device().context("no default input device found")?
        };
        Self::start_from_device(device)
    }

    /// Try to record system output (loopback). Works where the backend exposes loopback capture.
    pub fn start_loopback() -> Result<Self> {
        let host = cpal::default_host();
        // On Windows/WASAPI this often works by using an output device as capture source.
        let device = host.default_output_device().context("no default output device found for loopback")?;
        Self::start_from_device(device)
    }

    fn start_from_device(device: cpal::Device) -> Result<Self> {
        let config = device.default_input_config().context("failed to get default input config")?;
        let sample_rate = config.sample_rate().0;
        let channels = config.channels();
        let stream_config: cpal::StreamConfig = config.clone().into();
        let data = Arc::new(std::sync::Mutex::new(Vec::<f32>::new()));
        let data2 = data.clone();
        let recording = Arc::new(AtomicBool::new(true));
        let recording2 = recording.clone();
        let err_fn = |err| warn!("input stream error: {err}");
        let stream = match config.sample_format() {
            cpal::SampleFormat::F32 => device.build_input_stream(&stream_config, move |input: &[f32], _| {
                if !recording2.load(Ordering::Relaxed) { return; }
                if let Ok(mut buf) = data2.lock() { buf.extend_from_slice(input); }
            }, err_fn, None)?,
            cpal::SampleFormat::I16 => device.build_input_stream(&stream_config, move |input: &[i16], _| {
                if !recording2.load(Ordering::Relaxed) { return; }
                if let Ok(mut buf) = data2.lock() { buf.extend(input.iter().map(|s| *s as f32 / i16::MAX as f32)); }
            }, err_fn, None)?,
            cpal::SampleFormat::U16 => device.build_input_stream(&stream_config, move |input: &[u16], _| {
                if !recording2.load(Ordering::Relaxed) { return; }
                if let Ok(mut buf) = data2.lock() { buf.extend(input.iter().map(|s| (*s as f32 / u16::MAX as f32) * 2.0 - 1.0)); }
            }, err_fn, None)?,
            format => anyhow::bail!("unsupported input sample format: {format:?}"),
        };
        stream.play().context("failed to start input stream")?;
        Ok(Self { _stream: stream, data, channels, sample_rate, recording })
    }

    pub fn stop(self) -> AudioBuffer {
        self.recording.store(false, Ordering::Relaxed);
        let samples = self.data.lock().map(|d| d.clone()).unwrap_or_default();
        AudioBuffer { channels: self.channels, sample_rate: self.sample_rate, samples }
    }
}
