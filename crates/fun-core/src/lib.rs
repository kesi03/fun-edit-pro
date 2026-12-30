use serde::{Deserialize, Serialize};

/// Audio sample rate used by a project session.
pub type SampleRate = u32;
pub type SamplePos = u64;

/// A whole audio project (audio-only, no MIDI).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Project {
    pub name: String,
    pub sample_rate: SampleRate,
    pub tracks: Vec<Track>,
    #[serde(default)]
    pub groups: Vec<GroupBus>,
    #[serde(default)]
    pub returns: Vec<ReturnBus>,
    #[serde(default)]
    pub bookmarks: Vec<Bookmark>,
}

impl Project {
    pub fn new(name: impl Into<String>, sample_rate: SampleRate) -> Self {
        Self {
            name: name.into(),
            sample_rate,
            tracks: Vec::new(),
            groups: Vec::new(),
            returns: Vec::new(),
            bookmarks: Vec::new(),
        }
    }

    pub fn add_track(&mut self, name: impl Into<String>) -> &mut Track {
        self.tracks.push(Track::new(name));
        self.tracks.last_mut().unwrap()
    }

    pub fn add_group(&mut self, name: impl Into<String>) -> &mut GroupBus {
        self.groups.push(GroupBus::new(name));
        self.groups.last_mut().unwrap()
    }

    pub fn add_return(&mut self, name: impl Into<String>) -> &mut ReturnBus {
        self.returns.push(ReturnBus::new(name));
        self.returns.last_mut().unwrap()
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Track {
    pub name: String,
    pub clips: Vec<Clip>,
    pub gain_db: f32,
    pub pan: f32, // -1.0 = left, 0.0 = center, 1.0 = right
    pub mute: bool,
    pub solo: bool,
    pub armed: bool,
    #[serde(default)]
    pub group_index: Option<usize>,
    #[serde(default)]
    pub effects: Vec<EffectSlot>, // main insert chain (serial)
    #[serde(default)]
    pub parallel_chains: Vec<EffectChain>, // parallel chains mixed in
    #[serde(default)]
    pub sends: Vec<TrackSend>,
}

impl Track {
    pub fn new(name: impl Into<String>) -> Self {
        Self {
            name: name.into(),
            clips: Vec::new(),
            gain_db: 0.0,
            pan: 0.0,
            mute: false,
            solo: false,
            armed: false,
            group_index: None,
            effects: Vec::new(),
            parallel_chains: Vec::new(),
            sends: Vec::new(),
        }
    }
}

/// Group bus: channels can be routed to a group; groups can also have sends.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GroupBus {
    pub name: String,
    pub gain_db: f32,
    pub pan: f32,
    pub mute: bool,
    #[serde(default)]
    pub effects: Vec<EffectSlot>,
    #[serde(default)]
    pub parallel_chains: Vec<EffectChain>,
    #[serde(default)]
    pub sends: Vec<TrackSend>,
}

impl GroupBus {
    pub fn new(name: impl Into<String>) -> Self {
        Self { name: name.into(), gain_db: 0.0, pan: 0.0, mute: false, effects: Vec::new(), parallel_chains: Vec::new(), sends: Vec::new() }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EffectChain {
    pub name: String,
    pub enabled: bool,
    #[serde(default)]
    pub slots: Vec<EffectSlot>,
}

/// Global return bus (aux). Tracks send audio to returns; returns can host effects.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ReturnBus {
    pub name: String,
    pub gain_db: f32,
    pub pan: f32,
    pub mute: bool,
    #[serde(default)]
    pub effects: Vec<EffectSlot>,
    #[serde(default)]
    pub parallel_chains: Vec<EffectChain>,
}

impl ReturnBus {
    pub fn new(name: impl Into<String>) -> Self {
        Self { name: name.into(), gain_db: 0.0, pan: 0.0, mute: false, effects: Vec::new(), parallel_chains: Vec::new() }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TrackSend {
    /// Index into Project.returns
    pub return_index: usize,
    /// Send level in dB (post-fader by default).
    pub level_db: f32,
    pub enabled: bool,
    #[serde(default)]
    pub pre_fader: bool,
}

/// A placed audio clip on a track timeline.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Clip {
    pub name: String,
    /// Source audio asset identifier/path (resolved by the app/audio layer).
    pub source: String,
    /// Position on the timeline in samples.
    pub start: SamplePos,
    /// Offset into the source in samples.
    pub source_offset: SamplePos,
    /// Length in samples (trimmed).
    pub length: SamplePos,
    pub gain_db: f32,
    pub fade_in_samples: u32,
    pub fade_out_samples: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EffectSlot {
    pub enabled: bool,
    pub kind: EffectKind,
    #[serde(default)]
    pub position: EffectPosition,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, Default, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum EffectPosition {
    PreFader,
    #[default]
    PostFader,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum EffectKind {
    BuiltinGain { gain_db: f32 },
    Plugin { format: String, id: String, name: String, path: String },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
pub enum TransportState {
    #[default]
    Stopped,
    Playing,
    Recording,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
pub struct Transport {
    pub state: TransportState,
    pub position: SamplePos,
}

impl Default for Transport {
    fn default() -> Self {
        Self { state: TransportState::Stopped, position: 0 }
    }
}

impl Transport {
    pub fn play(&mut self) { self.state = TransportState::Playing; }
    pub fn stop(&mut self) { self.state = TransportState::Stopped; }
    pub fn seek(&mut self, position: SamplePos) { self.position = position; }
    pub fn is_playing(&self) -> bool { matches!(self.state, TransportState::Playing) }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Bookmark {
    pub name: String,
    pub start: SamplePos,
    pub end: SamplePos,
}
