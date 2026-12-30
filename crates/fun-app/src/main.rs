use fun_audio::{render_project_mixdown, AudioBuffer, AudioEngine, Peaks};
use fun_core::{Project, Transport};
use iced::mouse;
use iced::widget::canvas::{self, Cache, Canvas, Frame, Geometry, Path, Program, Stroke};
use iced::widget::{button, checkbox, column, container, row, scrollable, slider, text, text_input};
use iced::{Element, Length, Rectangle, Renderer, Subscription, Task, Theme};
use std::collections::HashMap;
use std::path::PathBuf;
use std::time::Duration;

fn main() -> iced::Result {
    tracing_subscriber::fmt()
        .with_env_filter(tracing_subscriber::EnvFilter::from_default_env())
        .init();

    iced::application("fun-edit-pro", FunEditApp::update, FunEditApp::view)
        .theme(|_| Theme::Dark)
        .subscription(FunEditApp::subscription)
        .window_size((1360.0, 800.0))
        .run_with(FunEditApp::new)
}

struct FunEditApp {
    project: Project,
    transport: Transport,
    engine: AudioEngine,
    sources: HashMap<String, AudioBuffer>,
    peaks: HashMap<String, Peaks>,
    selected_track: usize,
    selected_clip: Option<usize>,
    selected_effect: Option<usize>,
    selected_bookmark: Option<usize>,
    discovered_plugins: Vec<fun_plugins::PluginDescriptor>,
    playhead_samples: u64,
    marker_start: Option<u64>,
    marker_end: Option<u64>,
    marker_loop_end: Option<u64>,
    zoom_px_per_sec: f32,
    scroll_x: f32,
    track_height_px: f32,
    zoom_selected_track: bool,
    loop_playback: bool,
    rename_track_input: String,
    audio_hosts: Vec<fun_audio::AudioHostInfo>,
    output_devices: Vec<fun_audio::AudioDeviceInfo>,
    input_devices: Vec<fun_audio::AudioDeviceInfo>,
    selected_input_device: Option<String>,
    selected_output_device: Option<String>,
    recorder: Option<fun_audio::InputRecorder>,
    project_path: Option<PathBuf>,
    open_menu: Option<MenuKind>,
    status: String,
    timeline_cache: Cache,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum MenuKind { File, Channels }

#[derive(Debug, Clone)]
enum Message {
    AddTrack,
    SelectTrack(usize),
    SelectClip(usize, usize),
    ImportWav,
    WavSelected(Option<PathBuf>),
    Play,
    Stop,
    TrackGainChanged(usize, f32),
    TrackPanChanged(usize, f32),
    ToggleMute(usize),
    ToggleSolo(usize),
    ExportWav,
    ExportWavSelected(Option<PathBuf>),
    SaveProject,
    SaveProjectAs,
    ProjectSaved(Option<PathBuf>),
    LoadProject,
    ProjectLoaded(Option<PathBuf>),
    DeleteSelectedClip,
    NudgeClip(i64),
    TrimClipStart(i64),
    TrimClipEnd(i64),
    ZoomChanged(f32),
    Tick,
    Seek(u64),
    Rewind,
    AddGainEffect,
    RemoveSelectedEffect,
    SelectEffect(usize),
    ScanPlugins,
    AddDiscoveredPlugin(usize),
    SetSelectedEffectGain(f32),
    SetMarkerStart,
    SetMarkerEnd,
    SetMarkerLoopEnd,
    ClearMarkers,
    TrimSelectedTrackToMarkers,
    TrimAllTracksToMarkers,
    AddBookmarkFromMarkers,
    GoToBookmark(usize),
    DeleteSelectedBookmark,
    SplitClipAtPlayhead,
    DuplicateSelectedClip,
    DeleteSelectedTrack,
    ExportSelectionWav,
    ExportSelectionWavSelected(Option<PathBuf>),
    ScrollChanged(f32),
    MoveClip { track: usize, clip: usize, new_start: u64 },
    TrackHeightChanged(f32),
    ToggleZoomSelectedTrack,
    InsertSilenceAtPlayhead,
    InsertSilenceInRange,
    DeleteSelectionSelectedTrack,
    DeleteSelectionAllTracks,
    SelectedClipGainChanged(f32),
    RenameSelectedTrack(String),
    ToggleLoopPlayback,
    AddReturnBus,
    ReturnGainChanged(usize, f32),
    ReturnPanChanged(usize, f32),
    ToggleReturnMute(usize),
    AddSendToReturn(usize), // return index for selected track
    SendLevelChanged(usize, usize, f32), // track, send_idx, db
    RemoveSend(usize, usize), // track, send_idx
    AddReturnGainEffect(usize),
    RefreshAudioDevices,
    StartRecording,
    StartLoopbackRecording,
    StopRecording,
    ToggleRecording,
    SelectInputDevice(String),
    SelectOutputDevice(String),
    ToggleArmTrack(usize),
    ToggleMenu(MenuKind),
    CloseMenu,
}

impl FunEditApp {
    fn new() -> (Self, Task<Message>) {
        let mut project = Project::new("Untitled Session", 48_000);
        project.add_track("Track 1");
        project.add_track("Track 2");
        (
            Self {
                project,
                transport: Transport::default(),
                engine: AudioEngine::new(),
                sources: HashMap::new(),
                peaks: HashMap::new(),
                selected_track: 0,
                selected_clip: None,
                selected_effect: None,
                selected_bookmark: None,
                discovered_plugins: Vec::new(),
                playhead_samples: 0,
                marker_start: None,
                marker_end: None,
                marker_loop_end: None,
                zoom_px_per_sec: 80.0,
                scroll_x: 0.0,
                track_height_px: 90.0,
                zoom_selected_track: false,
                loop_playback: false,
                rename_track_input: String::new(),
                audio_hosts: fun_audio::list_hosts(),
                output_devices: fun_audio::list_output_devices(),
                input_devices: fun_audio::list_input_devices(),
                selected_input_device: None,
                selected_output_device: None,
                recorder: None,
                project_path: None,
                open_menu: None,
                status: "Ready. Import WAVs, arrange clips, mix, export, save/load.".into(),
                timeline_cache: Cache::new(),
            },
            Task::none(),
        )
    }

    fn subscription(&self) -> Subscription<Message> {
        if self.engine.is_playing() {
            iced::time::every(Duration::from_millis(33)).map(|_| Message::Tick)
        } else {
            Subscription::none()
        }
    }

    fn selected_clip_mut(&mut self) -> Option<&mut fun_core::Clip> {
        let ci = self.selected_clip?;
        self.project.tracks.get_mut(self.selected_track)?.clips.get_mut(ci)
    }

    fn reload_sources_for_project(&mut self) -> usize {
        self.sources.clear();
        self.peaks.clear();
        let mut missing = 0usize;
        let source_keys: Vec<String> = self.project.tracks.iter().flat_map(|t| t.clips.iter().map(|c| c.source.clone())).collect();
        for key in source_keys {
            if self.sources.contains_key(&key) { continue; }
            match AudioBuffer::from_wav(&key) {
                Ok(buf) => { self.peaks.insert(key.clone(), buf.peaks(512)); self.sources.insert(key, buf); }
                Err(_) => { missing += 1; }
            }
        }
        missing
    }

    fn update(&mut self, message: Message) -> Task<Message> {
        match message {
            Message::AddTrack => {
                self.open_menu = None;
                let n = self.project.tracks.len() + 1;
                self.project.add_track(format!("Track {n}"));
                self.selected_track = n - 1;
                self.selected_clip = None;
                self.status = format!("Added track {n}.");
                self.timeline_cache.clear();
            }
            Message::SelectTrack(i) => {
                if i < self.project.tracks.len() {
                    self.selected_track = i;
                    self.selected_clip = None;
                    self.selected_effect = None;
                    self.rename_track_input = self.project.tracks[i].name.clone();
                    self.timeline_cache.clear();
                }
            }
            Message::SelectClip(ti, ci) => {
                if ti < self.project.tracks.len() && ci < self.project.tracks[ti].clips.len() {
                    self.selected_track = ti;
                    self.selected_clip = Some(ci);
                    self.timeline_cache.clear();
                }
            }
            Message::ImportWav => {
                self.open_menu = None;
                return Task::perform(async {
                    rfd::AsyncFileDialog::new().add_filter("WAV audio", &["wav"]).pick_file().await.map(|f| f.path().to_path_buf())
                }, Message::WavSelected);
            }
            Message::WavSelected(Some(path)) => match AudioBuffer::from_wav(&path) {
                Ok(buf) => {
                    let name = path.file_name().and_then(|n| n.to_str()).unwrap_or("clip").to_string();
                    let source_key = path.display().to_string();
                    let length = buf.frames() as u64;
                    let sr = buf.sample_rate;
                    let ch = buf.channels;
                    // simple resample-on-import to project rate (linear) for usability
                    let buf = if sr != self.project.sample_rate {
                        resample_linear(&buf, self.project.sample_rate)
                    } else {
                        buf
                    };
                    let actual_len = buf.frames() as u64;
                    self.status = format!("Loaded {name} ({sr} Hz -> {} Hz, {ch} ch, {actual_len} frames) -> track {}", self.project.sample_rate, self.selected_track + 1);
                    self.peaks.insert(source_key.clone(), buf.peaks(512));
                    self.sources.insert(source_key.clone(), buf);

                    if self.project.tracks.is_empty() { self.project.add_track("Track 1"); }
                    let track_index = self.selected_track.min(self.project.tracks.len() - 1);
                    let start = self.project.tracks[track_index].clips.iter().map(|c| c.start + c.length).max().unwrap_or(0);
                    self.project.tracks[track_index].clips.push(fun_core::Clip {
                        name, source: source_key, start, source_offset: 0, length: actual_len, gain_db: 0.0, fade_in_samples: 0, fade_out_samples: 0,
                    });
                    self.selected_track = track_index;
                    self.selected_clip = Some(self.project.tracks[track_index].clips.len() - 1);
                    let _ = length;
                    self.timeline_cache.clear();
                }
                Err(err) => self.status = format!("Import failed: {err:#}"),
            },
            Message::WavSelected(None) => self.status = "Import cancelled.".into(),
            Message::Play => {
                let mix = render_project_mixdown(&self.project, &self.sources, self.project.sample_rate);
                // start from playhead by trimming rendered buffer
                let start_frame = self.playhead_samples as usize;
                let mix = if start_frame > 0 && start_frame < mix.frames() {
                    let channels = mix.channels as usize;
                    let samples = mix.samples[start_frame * channels..].to_vec();
                    AudioBuffer { channels: mix.channels, sample_rate: mix.sample_rate, samples }
                } else if start_frame >= mix.frames() {
                    self.playhead_samples = 0;
                    mix
                } else { mix };
                match self.engine.play_buffer_on_device(mix, self.selected_output_device.as_deref()) {
                    Ok(()) => { self.transport.play(); self.status = "Playing...".into(); }
                    Err(err) => self.status = format!("Playback failed: {err:#}"),
                }
            }
            Message::Stop => {
                if self.engine.is_playing() {
                    self.playhead_samples = self.playhead_samples + self.engine.position_frames() as u64;
                }
                self.engine.stop();
                self.transport.stop();
                self.status = "Stopped.".into();
                self.timeline_cache.clear();
            }
            Message::Tick => {
                if !self.engine.is_playing() && self.transport.is_playing() {
                    // Playback reached end naturally.
                    let end_pos = self.playhead_samples + self.engine.position_frames() as u64;
                    if self.loop_playback {
                        let loop_start = self.marker_start.unwrap_or(0);
                        let loop_end = self.marker_loop_end.or(self.marker_end).unwrap_or(end_pos);
                        self.playhead_samples = loop_start;
                        self.transport.stop();
                        if loop_end > loop_start {
                            let mix = render_project_mixdown(&self.project, &self.sources, self.project.sample_rate);
                            let start_frame = loop_start as usize;
                            let end_frame = (loop_end as usize).min(mix.frames());
                            if start_frame < end_frame {
                                let ch = mix.channels as usize;
                                let samples = mix.samples[start_frame*ch..end_frame*ch].to_vec();
                                let seg = AudioBuffer { channels: mix.channels, sample_rate: mix.sample_rate, samples };
                                if self.engine.play_buffer_on_device(seg, self.selected_output_device.as_deref()).is_ok() { self.transport.play(); }
                            }
                        }
                        self.status = "Looping playback.".into();
                    } else {
                        self.playhead_samples = end_pos;
                        self.transport.stop();
                        self.status = "Playback finished.".into();
                    }
                }
                self.timeline_cache.clear();
            }
            Message::Seek(pos) => {
                let was_playing = self.engine.is_playing();
                if was_playing { self.engine.stop(); self.transport.stop(); }
                self.playhead_samples = pos;
                self.status = format!("Seek: {:.2}s", pos as f32 / self.project.sample_rate.max(1) as f32);
                self.timeline_cache.clear();
                if was_playing {
                    // restart playback at new position
                    let mix = render_project_mixdown(&self.project, &self.sources, self.project.sample_rate);
                    let start_frame = self.playhead_samples as usize;
                    let mix = if start_frame < mix.frames() {
                        let channels = mix.channels as usize;
                        let samples = mix.samples[start_frame * channels..].to_vec();
                        AudioBuffer { channels: mix.channels, sample_rate: mix.sample_rate, samples }
                    } else { mix };
                    let _ = self.engine.play_buffer_on_device(mix, self.selected_output_device.as_deref()).map(|_| { self.transport.play(); });
                }
            }
            Message::TrackGainChanged(i, gain_db) => { if let Some(t) = self.project.tracks.get_mut(i) { t.gain_db = gain_db; } }
            Message::TrackPanChanged(i, pan) => { if let Some(t) = self.project.tracks.get_mut(i) { t.pan = pan; } }
            Message::ToggleMute(i) => { if let Some(t) = self.project.tracks.get_mut(i) { t.mute = !t.mute; self.timeline_cache.clear(); } }
            Message::ToggleSolo(i) => { if let Some(t) = self.project.tracks.get_mut(i) { t.solo = !t.solo; self.timeline_cache.clear(); } }
            Message::ExportWav => {
                self.open_menu = None;
                return Task::perform(async {
                    rfd::AsyncFileDialog::new().add_filter("WAV audio", &["wav"]).set_file_name("mixdown.wav").save_file().await.map(|f| f.path().to_path_buf())
                }, Message::ExportWavSelected);
            }
            Message::ExportWavSelected(Some(path)) => {
                let mix = render_project_mixdown(&self.project, &self.sources, self.project.sample_rate);
                match mix.write_wav(&path) { Ok(()) => self.status = format!("Exported mixdown: {}", path.display()), Err(err) => self.status = format!("Export failed: {err:#}") }
            }
            Message::ExportWavSelected(None) => self.status = "Export cancelled.".into(),
            Message::SaveProject => {
                self.open_menu = None;
                if let Some(path) = self.project_path.clone() {
                    match serde_json::to_string_pretty(&self.project) {
                        Ok(json) => match std::fs::write(&path, json) {
                            Ok(()) => self.status = format!("Saved project: {}", path.display()),
                            Err(err) => self.status = format!("Save failed: {err}"),
                        },
                        Err(err) => self.status = format!("Save failed: {err}"),
                    }
                } else {
                    return Task::perform(async {
                        rfd::AsyncFileDialog::new().add_filter("fun-edit-pro project", &["funproj", "json"]).set_file_name("session.funproj.json").save_file().await.map(|f| f.path().to_path_buf())
                    }, Message::ProjectSaved);
                }
            }
            Message::SaveProjectAs => {
                self.open_menu = None;
                return Task::perform(async {
                    rfd::AsyncFileDialog::new().add_filter("fun-edit-pro project", &["funproj", "json"]).set_file_name("session.funproj.json").save_file().await.map(|f| f.path().to_path_buf())
                }, Message::ProjectSaved);
            }
            Message::ProjectSaved(Some(path)) => match serde_json::to_string_pretty(&self.project) {
                Ok(json) => match std::fs::write(&path, json) {
                    Ok(()) => { self.project_path = Some(path.clone()); self.status = format!("Saved project: {}", path.display()); }
                    Err(err) => self.status = format!("Save failed: {err}"),
                },
                Err(err) => self.status = format!("Save failed: {err}"),
            },
            Message::ProjectSaved(None) => self.status = "Save cancelled.".into(),
            Message::LoadProject => {
                self.open_menu = None;
                return Task::perform(async {
                    rfd::AsyncFileDialog::new().add_filter("fun-edit-pro project", &["funproj", "json"]).pick_file().await.map(|f| f.path().to_path_buf())
                }, Message::ProjectLoaded);
            }
            Message::ProjectLoaded(Some(path)) => match std::fs::read_to_string(&path) {
                Ok(text) => match serde_json::from_str::<Project>(&text) {
                    Ok(project) => {
                        self.project = project;
                        self.selected_track = 0;
                        self.selected_clip = None;
                        self.project_path = Some(path.clone());
                        let missing = self.reload_sources_for_project();
                        self.timeline_cache.clear();
                        self.status = if missing == 0 { format!("Loaded project: {}", path.display()) } else { format!("Loaded project: {} ({} missing source files)", path.display(), missing) };
                    }
                    Err(err) => self.status = format!("Load failed: {err}"),
                },
                Err(err) => self.status = format!("Load failed: {err}"),
            },
            Message::ProjectLoaded(None) => self.status = "Load cancelled.".into(),
            Message::DeleteSelectedClip => {
                if let Some(ci) = self.selected_clip {
                    if let Some(track) = self.project.tracks.get_mut(self.selected_track) {
                        if ci < track.clips.len() {
                            let name = track.clips[ci].name.clone();
                            track.clips.remove(ci);
                            self.selected_clip = None;
                            self.status = format!("Deleted clip: {name}");
                            self.timeline_cache.clear();
                        }
                    }
                }
            }
            Message::NudgeClip(delta) => {
                if let Some(clip) = self.selected_clip_mut() {
                    let new_start = clip.start as i64 + delta;
                    clip.start = new_start.max(0) as u64;
                    self.status = format!("Clip start: {:.3}s", clip.start as f32 / self.project.sample_rate.max(1) as f32);
                    self.timeline_cache.clear();
                }
            }
            Message::TrimClipStart(delta) => {
                if let Some(clip) = self.selected_clip_mut() {
                    let new_off = clip.source_offset as i64 + delta;
                    let new_len = clip.length as i64 - delta;
                    if new_off >= 0 && new_len > 0 {
                        clip.source_offset = new_off as u64;
                        clip.length = new_len as u64;
                        clip.start = (clip.start as i64 + delta).max(0) as u64;
                        self.timeline_cache.clear();
                    }
                }
            }
            Message::TrimClipEnd(delta) => {
                if let Some(clip) = self.selected_clip_mut() {
                    let new_len = clip.length as i64 + delta;
                    if new_len > 100 { clip.length = new_len as u64; self.timeline_cache.clear(); }
                }
            }
            Message::ZoomChanged(z) => { self.zoom_px_per_sec = z.clamp(20.0, 400.0); self.timeline_cache.clear(); }
            Message::Rewind => {
                let was_playing = self.engine.is_playing();
                if was_playing { self.engine.stop(); self.transport.stop(); }
                self.playhead_samples = 0;
                self.status = "Rewound to start.".into();
                self.timeline_cache.clear();
            }
            Message::AddGainEffect => {
                self.open_menu = None;
                if let Some(track) = self.project.tracks.get_mut(self.selected_track) {
                    track.effects.push(fun_core::EffectSlot {
                        enabled: true,
                        kind: fun_core::EffectKind::BuiltinGain { gain_db: 0.0 },
                        position: fun_core::EffectPosition::PostFader,
                    });
                    self.selected_effect = Some(track.effects.len() - 1);
                    self.status = format!("Added Gain effect to {}.", track.name);
                }
            }
            Message::RemoveSelectedEffect => {
                if let Some(ei) = self.selected_effect {
                    if let Some(track) = self.project.tracks.get_mut(self.selected_track) {
                        if ei < track.effects.len() {
                            track.effects.remove(ei);
                            self.selected_effect = None;
                            self.status = format!("Removed effect from {}.", track.name);
                        }
                    }
                }
            }
            Message::SelectEffect(i) => {
                self.selected_effect = Some(i);
            }
            Message::ScanPlugins => {
                self.discovered_plugins = fun_plugins::scan_installed_plugins();
                self.status = format!("Found {} plugin(s) (CLAP/VST2/VST3 scan).", self.discovered_plugins.len());
            }
            Message::AddDiscoveredPlugin(i) => {
                if let Some(p) = self.discovered_plugins.get(i).cloned() {
                    if let Some(track) = self.project.tracks.get_mut(self.selected_track) {
                        track.effects.push(fun_core::EffectSlot {
                            enabled: true,
                            kind: fun_core::EffectKind::Plugin {
                                format: p.format.display_name().to_string(),
                                id: p.id.clone(),
                                name: p.name.clone(),
                                path: p.path.display().to_string(),
                            },
                            position: fun_core::EffectPosition::PostFader,
                        });
                        self.selected_effect = Some(track.effects.len() - 1);
                        self.status = format!("Added plugin slot '{}' ({}). Processing host pending.", p.name, p.format.display_name());
                    }
                }
            }
            Message::SetSelectedEffectGain(gain_db) => {
                if let Some(ei) = self.selected_effect {
                    if let Some(track) = self.project.tracks.get_mut(self.selected_track) {
                        if let Some(slot) = track.effects.get_mut(ei) {
                            if let fun_core::EffectKind::BuiltinGain { gain_db: g } = &mut slot.kind {
                                *g = gain_db;
                            }
                        }
                    }
                }
            }
            Message::SetMarkerStart => {
                self.marker_start = Some(self.current_playhead());
                self.status = format!("Start marker: {:.3}s", self.current_playhead() as f32 / self.project.sample_rate.max(1) as f32);
                self.timeline_cache.clear();
            }
            Message::SetMarkerEnd => {
                self.marker_end = Some(self.current_playhead());
                self.status = format!("End marker: {:.3}s", self.current_playhead() as f32 / self.project.sample_rate.max(1) as f32);
                self.timeline_cache.clear();
            }
            Message::SetMarkerLoopEnd => {
                self.marker_loop_end = Some(self.current_playhead());
                self.status = format!("Loop-end marker: {:.3}s", self.current_playhead() as f32 / self.project.sample_rate.max(1) as f32);
                self.timeline_cache.clear();
            }
            Message::ClearMarkers => {
                self.marker_start = None; self.marker_end = None; self.marker_loop_end = None;
                self.status = "Markers cleared.".into();
                self.timeline_cache.clear();
            }
            Message::TrimSelectedTrackToMarkers => {
                if let (Some(s), Some(e)) = self.normalized_marker_range() {
                    if let Some(track) = self.project.tracks.get_mut(self.selected_track) {
                        trim_track_to_range(track, s, e);
                        self.status = format!("Trimmed selected track to {:.3}s - {:.3}s.", s as f32 / self.project.sample_rate.max(1) as f32, e as f32 / self.project.sample_rate.max(1) as f32);
                        self.selected_clip = None;
                        self.playhead_samples = 0;
                        self.marker_start = Some(0);
                        self.marker_end = Some(e - s);
                        self.marker_loop_end = self.marker_loop_end.map(|le| le.clamp(s, e) - s);
                        self.timeline_cache.clear();
                    }
                } else {
                    self.status = "Set both Start and End markers first.".into();
                }
            }
            Message::TrimAllTracksToMarkers => {
                if let (Some(s), Some(e)) = self.normalized_marker_range() {
                    for track in &mut self.project.tracks {
                        trim_track_to_range(track, s, e);
                    }
                    self.status = format!("Trimmed all tracks to {:.3}s - {:.3}s.", s as f32 / self.project.sample_rate.max(1) as f32, e as f32 / self.project.sample_rate.max(1) as f32);
                    self.selected_clip = None;
                    self.playhead_samples = 0;
                    self.marker_start = Some(0);
                    self.marker_end = Some(e - s);
                    self.marker_loop_end = self.marker_loop_end.map(|le| le.clamp(s, e) - s);
                    self.timeline_cache.clear();
                } else {
                    self.status = "Set both Start and End markers first.".into();
                }
            }
            Message::AddBookmarkFromMarkers => {
                if let (Some(s), Some(e)) = self.normalized_marker_range() {
                    let n = self.project.bookmarks.len() + 1;
                    let name = format!("Bookmark {n}");
                    self.project.bookmarks.push(fun_core::Bookmark { name: name.clone(), start: s, end: e });
                    self.selected_bookmark = Some(self.project.bookmarks.len() - 1);
                    self.status = format!("Added {name} ({:.2}s - {:.2}s).", s as f32 / self.project.sample_rate.max(1) as f32, e as f32 / self.project.sample_rate.max(1) as f32);
                    self.timeline_cache.clear();
                } else {
                    self.status = "Set Start and End markers before adding a bookmark.".into();
                }
            }
            Message::GoToBookmark(i) => {
                if let Some(b) = self.project.bookmarks.get(i).cloned() {
                    self.selected_bookmark = Some(i);
                    self.marker_start = Some(b.start);
                    self.marker_end = Some(b.end);
                    self.playhead_samples = b.start;
                    self.status = format!("Jumped to {} ({:.2}s - {:.2}s).", b.name, b.start as f32 / self.project.sample_rate.max(1) as f32, b.end as f32 / self.project.sample_rate.max(1) as f32);
                    self.timeline_cache.clear();
                }
            }
            Message::DeleteSelectedBookmark => {
                if let Some(i) = self.selected_bookmark {
                    if i < self.project.bookmarks.len() {
                        let name = self.project.bookmarks.remove(i).name;
                        self.selected_bookmark = None;
                        self.status = format!("Deleted {name}.");
                        self.timeline_cache.clear();
                    }
                }
            }
            Message::SplitClipAtPlayhead => {
                let ph = self.current_playhead();
                if let Some(ci) = self.selected_clip {
                    if let Some(track) = self.project.tracks.get_mut(self.selected_track) {
                        if let Some(clip) = track.clips.get(ci).cloned() {
                            let clip_end = clip.start + clip.length;
                            if ph > clip.start + 100 && ph < clip_end.saturating_sub(100) {
                                let left_len = ph - clip.start;
                                let right_len = clip_end - ph;
                                let mut left = clip.clone();
                                left.length = left_len;
                                let mut right = clip.clone();
                                right.name = format!("{} (2)", clip.name);
                                right.start = ph;
                                right.source_offset = clip.source_offset + left_len;
                                right.length = right_len;
                                track.clips[ci] = left;
                                track.clips.insert(ci + 1, right);
                                self.status = format!("Split clip at {:.2}s.", ph as f32 / self.project.sample_rate.max(1) as f32);
                                self.timeline_cache.clear();
                            } else {
                                self.status = "Playhead must be inside the selected clip to split.".into();
                            }
                        }
                    }
                } else {
                    self.status = "Select a clip first.".into();
                }
            }
            Message::DuplicateSelectedClip => {
                if let Some(ci) = self.selected_clip {
                    if let Some(track) = self.project.tracks.get_mut(self.selected_track) {
                        if let Some(clip) = track.clips.get(ci).cloned() {
                            let mut dup = clip.clone();
                            dup.name = format!("{} (copy)", clip.name);
                            dup.start = clip.start + clip.length;
                            track.clips.insert(ci + 1, dup);
                            self.selected_clip = Some(ci + 1);
                            self.status = "Duplicated clip.".into();
                            self.timeline_cache.clear();
                        }
                    }
                }
            }
            Message::DeleteSelectedTrack => {
                if self.project.tracks.len() > 1 {
                    let name = self.project.tracks[self.selected_track].name.clone();
                    self.project.tracks.remove(self.selected_track);
                    self.selected_track = self.selected_track.saturating_sub(1);
                    self.selected_clip = None;
                    self.selected_effect = None;
                    self.status = format!("Deleted track: {name}");
                    self.timeline_cache.clear();
                } else {
                    self.status = "Cannot delete the last track.".into();
                }
            }
            Message::ExportSelectionWav => {
                if self.normalized_marker_range().0.is_some() && self.normalized_marker_range().1.is_some() {
                    return Task::perform(async {
                        rfd::AsyncFileDialog::new().add_filter("WAV audio", &["wav"]).set_file_name("selection.wav").save_file().await.map(|f| f.path().to_path_buf())
                    }, Message::ExportSelectionWavSelected);
                } else {
                    self.status = "Set Start and End markers first.".into();
                }
            }
            Message::ExportSelectionWavSelected(Some(path)) => {
                if let (Some(s), Some(e)) = self.normalized_marker_range() {
                    let mix = render_project_mixdown(&self.project, &self.sources, self.project.sample_rate);
                    let ch = mix.channels.max(1) as usize;
                    let start = (s as usize).min(mix.frames());
                    let end = (e as usize).min(mix.frames());
                    let samples = if end > start { mix.samples[start*ch..end*ch].to_vec() } else { Vec::new() };
                    let selection = AudioBuffer { channels: mix.channels, sample_rate: mix.sample_rate, samples };
                    match selection.write_wav(&path) { Ok(()) => self.status = format!("Exported selection: {}", path.display()), Err(err) => self.status = format!("Export failed: {err:#}") }
                }
            }
            Message::ExportSelectionWavSelected(None) => self.status = "Export selection cancelled.".into(),
            Message::ScrollChanged(v) => { self.scroll_x = v.max(0.0); self.timeline_cache.clear(); }
            Message::MoveClip { track, clip, new_start } => {
                if let Some(t) = self.project.tracks.get_mut(track) {
                    if let Some(c) = t.clips.get_mut(clip) {
                        c.start = new_start;
                        self.status = format!("Moved clip to {:.2}s", new_start as f32 / self.project.sample_rate.max(1) as f32);
                        self.timeline_cache.clear();
                    }
                }
            }
            Message::TrackHeightChanged(v) => { self.track_height_px = v.clamp(50.0, 260.0); self.timeline_cache.clear(); }
            Message::ToggleZoomSelectedTrack => { self.zoom_selected_track = !self.zoom_selected_track; self.timeline_cache.clear(); }
            Message::InsertSilenceAtPlayhead => {
                let sr = self.project.sample_rate.max(1);
                let duration_samples = sr as u64; // 1 second
                let key = format!("__silence__{}_{}", sr, duration_samples);
                if !self.sources.contains_key(&key) {
                    let buf = AudioBuffer { channels: 2, sample_rate: sr, samples: vec![0.0; duration_samples as usize * 2] };
                    self.peaks.insert(key.clone(), buf.peaks(512));
                    self.sources.insert(key.clone(), buf);
                }
                if self.project.tracks.is_empty() { self.project.add_track("Track 1"); }
                let ti = self.selected_track.min(self.project.tracks.len()-1);
                let start = self.current_playhead();
                self.project.tracks[ti].clips.push(fun_core::Clip {
                    name: "Silence 1s".into(),
                    source: key,
                    start,
                    source_offset: 0,
                    length: duration_samples,
                    gain_db: 0.0,
                    fade_in_samples: 0,
                    fade_out_samples: 0,
                });
                let ci = self.project.tracks[ti].clips.len()-1;
                self.selected_clip = Some(ci);
                self.status = format!("Inserted 1s silence at {:.2}s on track {}.", start as f32 / sr as f32, ti + 1);
                self.timeline_cache.clear();
            }
            Message::InsertSilenceInRange => {
                if let (Some(s), Some(e)) = self.normalized_marker_range() {
                    if e > s {
                        let sr = self.project.sample_rate.max(1);
                        let duration_samples = e - s;
                        let key = format!("__silence__{}_{}", sr, duration_samples);
                        if !self.sources.contains_key(&key) {
                            let buf = AudioBuffer { channels: 2, sample_rate: sr, samples: vec![0.0; duration_samples as usize * 2] };
                            self.peaks.insert(key.clone(), buf.peaks(512));
                            self.sources.insert(key.clone(), buf);
                        }
                        let ti = self.selected_track.min(self.project.tracks.len().saturating_sub(1));
                        if let Some(track) = self.project.tracks.get_mut(ti) {
                            track.clips.push(fun_core::Clip { name: "Silence".into(), source: key, start: s, source_offset: 0, length: duration_samples, gain_db: 0.0, fade_in_samples: 0, fade_out_samples: 0 });
                            self.selected_clip = Some(track.clips.len()-1);
                            self.status = format!("Inserted silence ({:.2}s-{:.2}s) on track {}.", s as f32/sr as f32, e as f32/sr as f32, ti+1);
                            self.timeline_cache.clear();
                        }
                    }
                } else {
                    self.status = "Set Start and End markers first.".into();
                }
            }
            Message::DeleteSelectionSelectedTrack => {
                if let (Some(s), Some(e)) = self.normalized_marker_range() {
                    if let Some(track) = self.project.tracks.get_mut(self.selected_track) {
                        delete_track_range(track, s, e);
                        self.selected_clip = None;
                        self.status = format!("Deleted selection {:.2}s-{:.2}s on selected track.", s as f32 / self.project.sample_rate.max(1) as f32, e as f32 / self.project.sample_rate.max(1) as f32);
                        self.timeline_cache.clear();
                    }
                } else { self.status = "Set Start and End markers first.".into(); }
            }
            Message::DeleteSelectionAllTracks => {
                if let (Some(s), Some(e)) = self.normalized_marker_range() {
                    for track in &mut self.project.tracks { delete_track_range(track, s, e); }
                    self.selected_clip = None;
                    self.status = format!("Deleted selection {:.2}s-{:.2}s on all tracks.", s as f32 / self.project.sample_rate.max(1) as f32, e as f32 / self.project.sample_rate.max(1) as f32);
                    self.timeline_cache.clear();
                } else { self.status = "Set Start and End markers first.".into(); }
            }
            Message::SelectedClipGainChanged(gain_db) => {
                if let Some(ci) = self.selected_clip {
                    if let Some(track) = self.project.tracks.get_mut(self.selected_track) {
                        if let Some(clip) = track.clips.get_mut(ci) { clip.gain_db = gain_db; }
                    }
                }
            }
            Message::RenameSelectedTrack(name) => {
                self.rename_track_input = name.clone();
                if let Some(track) = self.project.tracks.get_mut(self.selected_track) {
                    if !name.trim().is_empty() { track.name = name; self.timeline_cache.clear(); }
                }
            }
            Message::ToggleLoopPlayback => {
                self.loop_playback = !self.loop_playback;
                self.status = if self.loop_playback { "Loop playback enabled.".into() } else { "Loop playback disabled.".into() };
            }
            Message::AddReturnBus => {
                self.open_menu = None;
                let n = self.project.returns.len() + 1;
                self.project.add_return(format!("Return {n}"));
                self.status = format!("Added Return {n}.");
            }
            Message::ReturnGainChanged(i, v) => { if let Some(r) = self.project.returns.get_mut(i) { r.gain_db = v; } }
            Message::ReturnPanChanged(i, v) => { if let Some(r) = self.project.returns.get_mut(i) { r.pan = v; } }
            Message::ToggleReturnMute(i) => { if let Some(r) = self.project.returns.get_mut(i) { r.mute = !r.mute; } }
            Message::AddSendToReturn(return_index) => {
                if let Some(track) = self.project.tracks.get_mut(self.selected_track) {
                    if !track.sends.iter().any(|s| s.return_index == return_index) {
                        track.sends.push(fun_core::TrackSend { return_index, level_db: -12.0, enabled: true, pre_fader: false });
                        self.status = format!("Added send to Return {} on {}.", return_index + 1, track.name);
                    }
                }
            }
            Message::SendLevelChanged(track_idx, send_idx, v) => {
                if let Some(t) = self.project.tracks.get_mut(track_idx) { if let Some(s) = t.sends.get_mut(send_idx) { s.level_db = v; } }
            }
            Message::RemoveSend(track_idx, send_idx) => {
                if let Some(t) = self.project.tracks.get_mut(track_idx) { if send_idx < t.sends.len() { t.sends.remove(send_idx); } }
            }
            Message::AddReturnGainEffect(i) => {
                if let Some(r) = self.project.returns.get_mut(i) {
                    r.effects.push(fun_core::EffectSlot { enabled: true, kind: fun_core::EffectKind::BuiltinGain { gain_db: 0.0 }, position: fun_core::EffectPosition::PostFader });
                    self.status = format!("Added gain effect to {}.", r.name);
                }
            }
            Message::RefreshAudioDevices => {
                self.audio_hosts = fun_audio::list_hosts();
                self.output_devices = fun_audio::list_output_devices();
                self.input_devices = fun_audio::list_input_devices();
                self.status = format!("Audio devices refreshed ({} hosts, {} outputs, {} inputs).", self.audio_hosts.len(), self.output_devices.len(), self.input_devices.len());
            }
            Message::StartRecording => {
                if self.recorder.is_some() {
                    self.status = "Already recording.".into();
                } else {
                    let name = self.selected_input_device.as_deref();
                    match fun_audio::InputRecorder::start(name) {
                        Ok(rec) => { self.recorder = Some(rec); self.status = format!("Recording from {}... (Stop Rec to place clip)", name.unwrap_or("default input")); }
                        Err(err) => { self.status = format!("Record failed: {err:#}"); }
                    }
                }
            }
            Message::StartLoopbackRecording => {
                if self.recorder.is_some() {
                    self.status = "Already recording.".into();
                } else {
                    match fun_audio::InputRecorder::start_loopback() {
                        Ok(rec) => { self.recorder = Some(rec); self.status = "Recording system/output loopback... (Stop Rec to place clip)".into(); }
                        Err(err) => { self.status = format!("Loopback record failed: {err:#}. Try selecting a monitor/loopback input device instead."); }
                    }
                }
            }
            Message::ToggleRecording => {
                if self.recorder.is_some() {
                    // stop
                    if let Some(rec) = self.recorder.take() {
                        let buf = rec.stop();
                        let mut buf = if buf.sample_rate != self.project.sample_rate { resample_linear(&buf, self.project.sample_rate) } else { buf };
                        if buf.channels == 0 { buf.channels = 1; }
                        let sr = buf.sample_rate.max(1);
                        let length = buf.frames() as u64;
                        let key = format!("__recording__{}", std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0));
                        let name = "Recording".to_string();
                        self.peaks.insert(key.clone(), buf.peaks(512));
                        self.sources.insert(key.clone(), buf);
                        if self.project.tracks.is_empty() { self.project.add_track("Track 1"); }
                        let ti = self.project.tracks.iter().position(|t| t.armed).unwrap_or_else(|| self.selected_track.min(self.project.tracks.len()-1));
                        let start = self.playhead_samples;
                        self.project.tracks[ti].clips.push(fun_core::Clip { name, source: key, start, source_offset: 0, length, gain_db: 0.0, fade_in_samples: 0, fade_out_samples: 0 });
                        self.selected_clip = Some(self.project.tracks[ti].clips.len()-1);
                        self.status = format!("Recorded {:.2}s to track {}.", length as f32 / sr as f32, ti + 1);
                        self.timeline_cache.clear();
                    }
                } else {
                    let name = self.selected_input_device.as_deref();
                    match fun_audio::InputRecorder::start(name) {
                        Ok(rec) => { self.recorder = Some(rec); self.status = format!("Recording from {}...", name.unwrap_or("default input")); }
                        Err(err) => { self.status = format!("Record failed: {err:#}"); }
                    }
                }
            }
            Message::SelectInputDevice(name) => {
                self.selected_input_device = Some(name.clone());
                self.status = format!("Selected input device: {name}");
            }
            Message::SelectOutputDevice(name) => {
                self.selected_output_device = Some(name.clone());
                self.status = format!("Selected output device: {name}");
            }
            Message::ToggleArmTrack(i) => {
                if let Some(t) = self.project.tracks.get_mut(i) { t.armed = !t.armed; self.status = format!("{} {}", t.name, if t.armed { "armed" } else { "disarmed" }); }
            }
            Message::ToggleMenu(kind) => {
                self.open_menu = if self.open_menu == Some(kind) { None } else { Some(kind) };
            }
            Message::CloseMenu => { self.open_menu = None; }
            Message::StopRecording => {
                if let Some(rec) = self.recorder.take() {
                    let buf = rec.stop();
                    let mut buf = if buf.sample_rate != self.project.sample_rate { resample_linear(&buf, self.project.sample_rate) } else { buf };
                    if buf.channels == 0 { buf.channels = 1; }
                    let sr = buf.sample_rate.max(1);
                    let length = buf.frames() as u64;
                    let key = format!("__recording__{}", std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0));
                    let name = "Recording".to_string();
                    self.peaks.insert(key.clone(), buf.peaks(512));
                    self.sources.insert(key.clone(), buf);
                    if self.project.tracks.is_empty() { self.project.add_track("Track 1"); }
                    let ti = self.project.tracks.iter().position(|t| t.armed).unwrap_or_else(|| self.selected_track.min(self.project.tracks.len()-1));
                    let start = self.playhead_samples;
                    self.project.tracks[ti].clips.push(fun_core::Clip { name, source: key, start, source_offset: 0, length, gain_db: 0.0, fade_in_samples: 0, fade_out_samples: 0 });
                    self.selected_clip = Some(self.project.tracks[ti].clips.len()-1);
                    self.status = format!("Recorded {:.2}s to track {}.", length as f32 / sr as f32, ti + 1);
                    self.timeline_cache.clear();
                } else {
                    self.status = "Not recording.".into();
                }
            }
        }
        Task::none()
    }

    fn view(&self) -> Element<'_, Message> {
        let file_menu_items = if self.open_menu == Some(MenuKind::File) {
            Some(row![
                button("Load Project").on_press(Message::LoadProject),
                button("Save project").on_press(Message::SaveProject),
                button("Save project as").on_press(Message::SaveProjectAs),
                button("Export").on_press(Message::ExportWav),
                button("Import").on_press(Message::ImportWav),
            ].spacing(6))
        } else { None };

        let channels_menu_items = if self.open_menu == Some(MenuKind::Channels) {
            Some(row![
                button("Add Track").on_press(Message::AddTrack),
                button("Add Effect").on_press(Message::AddGainEffect),
                button("Add Send/Return...").on_press(Message::AddReturnBus),
            ].spacing(6))
        } else { None };

        let mut menu_col = column![
            row![
                button(if self.open_menu == Some(MenuKind::File) { "▼ File" } else { "▶ File" }).on_press(Message::ToggleMenu(MenuKind::File)),
                button(if self.open_menu == Some(MenuKind::Channels) { "▼ Channels" } else { "▶ Channels" }).on_press(Message::ToggleMenu(MenuKind::Channels)),
            ].spacing(8)
        ].spacing(6);
        if let Some(items) = file_menu_items { menu_col = menu_col.push(container(items).padding(6)); }
        if let Some(items) = channels_menu_items { menu_col = menu_col.push(container(items).padding(6)); }

        let menu_bar = container(menu_col).padding(8).width(Length::Fill);

        let header = row![text("fun-edit-pro").size(28), text("  audio-only multitrack").size(16)].spacing(8);

        let transport = row![
            button("Play").on_press(Message::Play),
            button("Stop").on_press(Message::Stop),
            button("Rewind").on_press(Message::Rewind),
            button(if self.loop_playback { "Loop: ON" } else { "Loop: OFF" }).on_press(Message::ToggleLoopPlayback),
            button("Import WAV").on_press(Message::ImportWav),
            button("Export WAV").on_press(Message::ExportWav),
            button("Save Project").on_press(Message::SaveProject),
            button("Load Project").on_press(Message::LoadProject),
            button("Add Track").on_press(Message::AddTrack),
            button("Add Return").on_press(Message::AddReturnBus),
            button("Record").on_press(Message::StartRecording),
            button("Record Loopback").on_press(Message::StartLoopbackRecording),
            button("Stop Rec").on_press(Message::StopRecording),
            button("Refresh Audio Devices").on_press(Message::RefreshAudioDevices),
            text(if self.engine.is_playing() { "● Playing" } else { "■ Stopped" }),
            text(if self.recorder.is_some() { "● REC" } else { "" }),
            text(format!("Playhead: {:.2}s", self.current_playhead() as f32 / self.project.sample_rate.max(1) as f32)).size(14),
        ].spacing(10);

        let zoom_row = row![
            text("Zoom").size(13),
            slider(20.0..=400.0, self.zoom_px_per_sec, Message::ZoomChanged).width(180),
            text(format!("{:.0}px/s", self.zoom_px_per_sec)).size(13),
            text("Scroll").size(13),
            slider(0.0..=5000.0, self.scroll_x, Message::ScrollChanged).width(180),
            text("Track H").size(13),
            slider(50.0..=260.0, self.track_height_px, Message::TrackHeightChanged).width(140),
            button(if self.zoom_selected_track { "Unzoom Track" } else { "Zoom Selected Track" }).on_press(Message::ToggleZoomSelectedTrack),
        ].spacing(8);

        let ms = self.marker_start.map(|s| format!("{:.2}s", s as f32 / self.project.sample_rate.max(1) as f32)).unwrap_or_else(|| "-".into());
        let me = self.marker_end.map(|s| format!("{:.2}s", s as f32 / self.project.sample_rate.max(1) as f32)).unwrap_or_else(|| "-".into());
        let ml = self.marker_loop_end.map(|s| format!("{:.2}s", s as f32 / self.project.sample_rate.max(1) as f32)).unwrap_or_else(|| "-".into());
        let markers_row = row![
            button("Set Start").on_press(Message::SetMarkerStart),
            button("Set End").on_press(Message::SetMarkerEnd),
            button("Set Loop End").on_press(Message::SetMarkerLoopEnd),
            button("Clear Markers").on_press(Message::ClearMarkers),
            button("Trim Track (Start-End)").on_press(Message::TrimSelectedTrackToMarkers),
            button("Trim All Tracks (Start-End)").on_press(Message::TrimAllTracksToMarkers),
            text(format!("Start: {ms}  End: {me}  LoopEnd: {ml}")).size(13),
        ].spacing(8);

        let bookmarks_row = {
            let mut r = row![
                button("Add Bookmark (Start-End)").on_press(Message::AddBookmarkFromMarkers),
                button("Delete Bookmark").on_press(Message::DeleteSelectedBookmark),
                text("Bookmarks:").size(13),
            ].spacing(8);
            for (i, b) in self.project.bookmarks.iter().enumerate() {
                let label = if self.selected_bookmark == Some(i) { format!("[{}] {}*", i + 1, b.name) } else { format!("[{}] {}", i + 1, b.name) };
                r = r.push(button(text(label).size(12)).on_press(Message::GoToBookmark(i)));
            }
            r
        };

        let edit_row = row![
            button("Split at Playhead").on_press(Message::SplitClipAtPlayhead),
            button("Duplicate Clip").on_press(Message::DuplicateSelectedClip),
            button("Insert Silence 1s").on_press(Message::InsertSilenceAtPlayhead),
            button("Insert Silence (Range)").on_press(Message::InsertSilenceInRange),
            button("Delete Selection (Track)").on_press(Message::DeleteSelectionSelectedTrack),
            button("Delete Selection (All)").on_press(Message::DeleteSelectionAllTracks),
            button("Export Selection").on_press(Message::ExportSelectionWav),
            button("Delete Track").on_press(Message::DeleteSelectedTrack),
        ].spacing(8);

        let timeline = Canvas::new(TimelineView {
            project: &self.project,
            peaks: &self.peaks,
            selected_track: self.selected_track,
            selected_clip: self.selected_clip,
            playhead_samples: self.current_playhead(),
            marker_start: self.marker_start,
            marker_end: self.marker_end,
            marker_loop_end: self.marker_loop_end,
            selected_bookmark: self.selected_bookmark,
            zoom_px_per_sec: self.zoom_px_per_sec,
            scroll_x: self.scroll_x,
            track_height_px: self.track_height_px,
            zoom_selected_track: self.zoom_selected_track,
            cache: &self.timeline_cache,
        }).width(Length::Fill).height(Length::Fixed(280.0));

        let clip_editor = {
            if let Some(ci) = self.selected_clip {
                if let Some(track) = self.project.tracks.get(self.selected_track) {
                    if let Some(clip) = track.clips.get(ci) {
                        let sr = self.project.sample_rate.max(1) as i64;
                        column![
                            row![
                                text(format!("Selected clip: {} (track {})", clip.name, track.name)).size(14),
                                button("< Nudge").on_press(Message::NudgeClip(-sr / 2)),
                                button("Nudge >").on_press(Message::NudgeClip(sr / 2)),
                                button("Trim start -").on_press(Message::TrimClipStart(-(sr / 10))),
                                button("Trim start +").on_press(Message::TrimClipStart(sr / 10)),
                                button("Trim end -").on_press(Message::TrimClipEnd(-(sr / 10))),
                                button("Trim end +").on_press(Message::TrimClipEnd(sr / 10)),
                                button("Delete").on_press(Message::DeleteSelectedClip),
                            ].spacing(8),
                            row![
                                text("Clip gain dB").size(13),
                                slider(-60.0..=12.0, clip.gain_db, Message::SelectedClipGainChanged).width(220),
                                text(format!("{:.1}", clip.gain_db)).size(13),
                            ].spacing(8)
                        ].spacing(6)
                    } else { column![text("No clip selected").size(14)] }
                } else { column![text("No clip selected").size(14)] }
            } else { column![text("Tip: click a clip block in the timeline to select it. Drag to move.").size(14)] }
        };

        let rename_row = row![
            text("Rename selected track:").size(13),
            text_input("Track name", &self.rename_track_input).on_input(Message::RenameSelectedTrack).width(220),
        ].spacing(8);
        let mut track_list = column![text("Tracks").size(20), rename_row].spacing(8);
        for (i, track) in self.project.tracks.iter().enumerate() {
            let selected = i == self.selected_track;
            let clips = if track.clips.is_empty() { "(no clips)".to_string() } else { track.clips.iter().map(|c| c.name.as_str()).collect::<Vec<_>>().join(", ") };
            let mute_label = if track.mute { "Unmute" } else { "Mute" };
            let solo_label = if track.solo { "Unsolo" } else { "Solo" };
            let title = if selected { format!("{}. {}  [selected]", i + 1, track.name) } else { format!("{}. {}", i + 1, track.name) };
            track_list = track_list.push(container(column![
                row![button(text(title)).on_press(Message::SelectTrack(i)), button(mute_label).on_press(Message::ToggleMute(i)), button(solo_label).on_press(Message::ToggleSolo(i)), button(if track.armed { "Armed" } else { "Arm" }).on_press(Message::ToggleArmTrack(i))].spacing(8),
                row![
                    text("Gain dB").size(13), slider(-60.0..=12.0, track.gain_db, move |v| Message::TrackGainChanged(i, v)).width(220), text(format!("{:.1}", track.gain_db)).size(13),
                    text("Pan").size(13), slider(-1.0..=1.0, track.pan, move |v| Message::TrackPanChanged(i, v)).width(180), text(format!("{:.2}", track.pan)).size(13),
                ].spacing(8),
                text(format!("clips: {clips}")).size(13),
            ].spacing(6)).padding(10));
        }

        let effects_panel = {
            let mut col = column![
                row![
                    text("Effects (selected track)").size(16),
                    button("Add Gain Effect").on_press(Message::AddGainEffect),
                    button("Remove Selected Effect").on_press(Message::RemoveSelectedEffect),
                    button("Scan Plugins").on_press(Message::ScanPlugins),
                ].spacing(8)
            ].spacing(6);

            if let Some(track) = self.project.tracks.get(self.selected_track) {
                if track.effects.is_empty() {
                    col = col.push(text("No effects. Add a built-in Gain effect or scan/add a plugin.").size(13));
                } else {
                    for (i, fx) in track.effects.iter().enumerate() {
                        let label = match &fx.kind {
                            fun_core::EffectKind::BuiltinGain { gain_db } => format!("{}: Gain ({:+.1} dB){}", i + 1, gain_db, if fx.enabled { "" } else { " [off]" }),
                            fun_core::EffectKind::Plugin { format, name, .. } => format!("{}: {} [{}]{}", i + 1, name, format, if fx.enabled { "" } else { " [off]" }),
                        };
                        let marker = if self.selected_effect == Some(i) { " [selected]" } else { "" };
                        col = col.push(button(text(format!("{label}{marker}"))).on_press(Message::SelectEffect(i)));
                    }

                    if let Some(ei) = self.selected_effect {
                        if let Some(slot) = track.effects.get(ei) {
                            if let fun_core::EffectKind::BuiltinGain { gain_db } = slot.kind {
                                col = col.push(row![
                                    text("Effect gain").size(13),
                                    slider(-24.0..=24.0, gain_db, Message::SetSelectedEffectGain).width(220),
                                    text(format!("{:+.1} dB", gain_db)).size(13),
                                ].spacing(8));
                            } else if let fun_core::EffectKind::Plugin { format, name, path, .. } = &slot.kind {
                                col = col.push(text(format!("Plugin slot: {} [{}] - {} (audio processing host pending)", name, format, path)).size(12));
                            }
                        }
                    }
                }
            }

            if !self.discovered_plugins.is_empty() {
                col = col.push(text(format!("Discovered plugins ({}): click to add to selected track", self.discovered_plugins.len())).size(13));
                let mut plist = column![].spacing(4);
                for (i, p) in self.discovered_plugins.iter().take(12).enumerate() {
                    plist = plist.push(button(text(format!("[{}] {}  ({})", p.format.display_name(), p.name, p.path.display()))).on_press(Message::AddDiscoveredPlugin(i)));
                }
                col = col.push(scrollable(plist).height(Length::Fixed(120.0)));
            }
            col
        };

        let returns_panel = {
            let mut col = column![text("Returns (global) / Sends").size(16)].spacing(6);
            if self.project.returns.is_empty() {
                col = col.push(text("No returns. Add a Return bus, then add a send from the selected track.").size(13));
            }
            for (ri, r) in self.project.returns.iter().enumerate() {
                let mute = if r.mute { "Unmute" } else { "Mute" };
                col = col.push(container(column![
                    row![text(format!("{} (level {:.1} dB pan {:.2})", r.name, r.gain_db, r.pan)).size(14), button(mute).on_press(Message::ToggleReturnMute(ri)), button("Add Gain FX").on_press(Message::AddReturnGainEffect(ri)), button("Add Send from Selected Track").on_press(Message::AddSendToReturn(ri))].spacing(8),
                    row![text("Level").size(12), slider(-60.0..=12.0, r.gain_db, move |v| Message::ReturnGainChanged(ri, v)).width(180), text("Pan").size(12), slider(-1.0..=1.0, r.pan, move |v| Message::ReturnPanChanged(ri, v)).width(140)].spacing(8),
                    text(format!("FX slots: {}", r.effects.len())).size(12),
                ].spacing(4)).padding(6));
            }
            if let Some(track) = self.project.tracks.get(self.selected_track) {
                if !track.sends.is_empty() {
                    col = col.push(text(format!("Sends on {} (knob = effect amount)", track.name)).size(14));
                    for (si, send) in track.sends.iter().enumerate() {
                        let rname = self.project.returns.get(send.return_index).map(|r| r.name.as_str()).unwrap_or("(missing return)");
                        let ti = self.selected_track;
                        col = col.push(row![
                            text(format!("-> {rname}")).size(12),
                            slider(-60.0..=6.0, send.level_db, move |v| Message::SendLevelChanged(ti, si, v)).width(180),
                            text(format!("{:.1} dB", send.level_db)).size(12),
                            button("Remove").on_press(Message::RemoveSend(ti, si)),
                        ].spacing(8));
                    }
                }
            }
            col
        };

        let plugin_info = {
            let formats = fun_plugins::enabled_formats();
            let enabled = if formats.is_empty() { "none (build with --features clap,vst2,vst3)".to_string() } else { formats.iter().map(|f| f.display_name()).collect::<Vec<_>>().join(", ") };
            text(format!("Plugin features enabled: {enabled} | effect slots support built-in gain now; plugin slots are discoverable/addable (host processing pending)")).size(13)
        };

        let audio_panel = {
            let hosts = if self.audio_hosts.is_empty() { "(none)".into() } else { self.audio_hosts.iter().map(|h| h.name.as_str()).collect::<Vec<_>>().join(", ") };
            let mut col = column![
                text("Audio I/O (WASAPI/CoreAudio/ALSA/JACK depending on OS; ASIO backend can be added via dedicated host)").size(14),
                text(format!("Hosts: {}", hosts)).size(12),
                text(format!("Selected output: {}", self.selected_output_device.clone().unwrap_or_else(|| "(default)".into()))).size(12),
                text("Outputs (click to select for playback):").size(12),
            ].spacing(4);
            let mut out_row = row![].spacing(6);
            for d in self.output_devices.iter().take(8) {
                let label = if d.is_default { format!("{} [default]", d.name) } else { d.name.clone() };
                out_row = out_row.push(button(text(label).size(11)).on_press(Message::SelectOutputDevice(d.name.clone())));
            }
            col = col.push(out_row);
            col = col.push(text(format!("Selected input: {}", self.selected_input_device.clone().unwrap_or_else(|| "(default)".into()))).size(12));
            col = col.push(text("Inputs (click to select for recording):").size(12));
            let mut input_row = row![].spacing(6);
            for d in self.input_devices.iter().take(8) {
                let label = if d.is_default { format!("{} [default]", d.name) } else { d.name.clone() };
                input_row = input_row.push(button(text(label).size(11)).on_press(Message::SelectInputDevice(d.name.clone())));
            }
            col = col.push(input_row);
            col = col.push(text("Tip: for browser/system audio use an OS loopback input (WASAPI loopback / Stereo Mix / PipeWire monitor). ASIO needs optional backend+SDK.").size(12));
            col
        };

        let status = text(&self.status).size(14);
        let bottom_bar = container(
            row![
                button("Play").on_press(Message::Play),
                button("Stop").on_press(Message::Stop),
                button(if self.recorder.is_some() { "Record (ON)" } else { "Record" }).on_press(Message::ToggleRecording),
                checkbox("Loop", self.loop_playback).on_toggle(|_| Message::ToggleLoopPlayback),
                text(format!("Playhead: {:.2}s", self.current_playhead() as f32 / self.project.sample_rate.max(1) as f32)).size(13),
            ]
            .spacing(12)
        )
        .padding(10)
        .width(Length::Fill);

        let main = column![menu_bar, header, transport, zoom_row, markers_row, bookmarks_row, edit_row, timeline, clip_editor, effects_panel, returns_panel, audio_panel, plugin_info, track_list, status]
            .spacing(12)
            .padding(20);
        let content = column![scrollable(main).height(Length::Fill), bottom_bar]
            .spacing(0);
        container(content).width(Length::Fill).height(Length::Fill).into()
    }

    fn normalized_marker_range(&self) -> (Option<u64>, Option<u64>) {
        match (self.marker_start, self.marker_end) {
            (Some(a), Some(b)) if a <= b => (Some(a), Some(b)),
            (Some(a), Some(b)) => (Some(b), Some(a)),
            _ => (None, None),
        }
    }

    fn current_playhead(&self) -> u64 {
        if self.engine.is_playing() {
            self.playhead_samples + self.engine.position_frames() as u64
        } else {
            self.playhead_samples
        }
    }
}

fn delete_track_range(track: &mut fun_core::Track, start: u64, end: u64) {
    if end <= start { return; }
    let mut new_clips = Vec::new();
    for clip in track.clips.drain(..) {
        let clip_start = clip.start;
        let clip_end = clip.start + clip.length;
        // no overlap
        if clip_end <= start || clip_start >= end {
            new_clips.push(clip);
            continue;
        }
        // fully inside deletion
        if clip_start >= start && clip_end <= end {
            continue;
        }
        // overlaps left side (keep left part)
        if clip_start < start && clip_end > start {
            let mut left = clip.clone();
            left.length = start - clip_start;
            left.fade_out_samples = left.fade_out_samples.min(left.length as u32);
            if left.length > 0 { new_clips.push(left); }
        }
        // overlaps right side (keep right part)
        if clip_start < end && clip_end > end {
            let mut right = clip.clone();
            let cut = end - clip_start;
            right.source_offset += cut;
            right.start = end;
            right.length = clip_end - end;
            right.fade_in_samples = right.fade_in_samples.min(right.length as u32);
            if right.length > 0 { new_clips.push(right); }
        }
    }
    // keep clips sorted by start
    new_clips.sort_by_key(|c| c.start);
    track.clips = new_clips;
}

fn trim_track_to_range(track: &mut fun_core::Track, start: u64, end: u64) {
    if end <= start { return; }
    let mut new_clips = Vec::new();
    for mut clip in track.clips.drain(..) {
        let clip_start = clip.start;
        let clip_end = clip.start + clip.length;
        let overlap_start = clip_start.max(start);
        let overlap_end = clip_end.min(end);
        if overlap_end <= overlap_start { continue; }
        let trim_left = overlap_start - clip_start;
        let trim_right = clip_end - overlap_end;
        clip.source_offset += trim_left;
        clip.length = clip.length.saturating_sub(trim_left + trim_right);
        clip.start = overlap_start - start;
        // adjust fades if they exceed new length
        let max_fade = clip.length as u32;
        clip.fade_in_samples = clip.fade_in_samples.min(max_fade);
        clip.fade_out_samples = clip.fade_out_samples.min(max_fade);
        if clip.length > 0 { new_clips.push(clip); }
    }
    track.clips = new_clips;
}

fn resample_linear(buf: &AudioBuffer, target_rate: u32) -> AudioBuffer {
    if buf.sample_rate == target_rate || buf.sample_rate == 0 || target_rate == 0 { return buf.clone(); }
    let ch = buf.channels.max(1) as usize;
    let in_frames = buf.frames();
    let ratio = target_rate as f64 / buf.sample_rate as f64;
    let out_frames = ((in_frames as f64) * ratio).max(1.0) as usize;
    let mut out = Vec::with_capacity(out_frames * ch);
    for i in 0..out_frames {
        let src_pos = (i as f64) / ratio;
        let i0 = src_pos.floor() as usize;
        let i1 = (i0 + 1).min(in_frames.saturating_sub(1));
        let t = (src_pos - i0 as f64) as f32;
        for c in 0..ch {
            let s0 = buf.samples.get(i0 * ch + c).copied().unwrap_or(0.0);
            let s1 = buf.samples.get(i1 * ch + c).copied().unwrap_or(s0);
            out.push(s0 + (s1 - s0) * t);
        }
    }
    AudioBuffer { channels: buf.channels, sample_rate: target_rate, samples: out }
}

#[derive(Debug, Default)]
struct TimelineState {
    dragging: Option<DragState>,
}

#[derive(Debug, Clone, Copy)]
struct DragState {
    track: usize,
    clip: usize,
    grab_offset_samples: i64,
}

struct TimelineView<'a> {
    project: &'a Project,
    peaks: &'a HashMap<String, Peaks>,
    selected_track: usize,
    selected_clip: Option<usize>,
    playhead_samples: u64,
    marker_start: Option<u64>,
    marker_end: Option<u64>,
    marker_loop_end: Option<u64>,
    selected_bookmark: Option<usize>,
    zoom_px_per_sec: f32,
    scroll_x: f32,
    track_height_px: f32,
    zoom_selected_track: bool,
    cache: &'a Cache,
}

impl<'a> TimelineView<'a> {
    fn lane_height(&self, track_index: usize, total_tracks: usize) -> f32 {
        if self.zoom_selected_track {
            if track_index == self.selected_track { (self.track_height_px * 1.8).max(80.0) } else { (self.track_height_px * 0.6).max(40.0) }
        } else {
            let _ = total_tracks;
            self.track_height_px.max(50.0)
        }
    }

    fn lane_y(&self, track_index: usize) -> f32 {
        let mut y = 0.0;
        for i in 0..track_index {
            y += self.lane_height(i, self.project.tracks.len());
        }
        y
    }
}

impl<'a> Program<Message> for TimelineView<'a> {
    type State = TimelineState;

    fn update(&self, state: &mut Self::State, event: canvas::Event, bounds: Rectangle, cursor: mouse::Cursor) -> (canvas::event::Status, Option<Message>) {
        let sr = self.project.sample_rate.max(1) as f32;
        match event {
            canvas::Event::Mouse(mouse::Event::ButtonPressed(mouse::Button::Left)) => {
                if let Some(pos) = cursor.position_in(bounds) {
                    let x_abs = pos.x + self.scroll_x;
                    for (ti, track) in self.project.tracks.iter().enumerate() {
                        let y = self.lane_y(ti);
                        let h = self.lane_height(ti, self.project.tracks.len());
                        if pos.y < y || pos.y > y + h { continue; }
                        for (ci, clip) in track.clips.iter().enumerate() {
                            let x = (clip.start as f32 / sr) * self.zoom_px_per_sec;
                            let w = ((clip.length as f32 / sr) * self.zoom_px_per_sec).max(2.0);
                            let clip_y = y + 20.0;
                            let clip_h = (h - 26.0).max(10.0);
                            if x_abs >= x && x_abs <= x + w && pos.y >= clip_y && pos.y <= clip_y + clip_h {
                                let grab = x_abs as i64 - ((clip.start as f32 / sr) * self.zoom_px_per_sec) as i64;
                                state.dragging = Some(DragState { track: ti, clip: ci, grab_offset_samples: ((grab as f32 / self.zoom_px_per_sec) * sr) as i64 });
                                return (canvas::event::Status::Captured, Some(Message::SelectClip(ti, ci)));
                            }
                        }
                        // click empty lane => seek
                        let sample = ((x_abs / self.zoom_px_per_sec) * sr).max(0.0) as u64;
                        return (canvas::event::Status::Captured, Some(Message::Seek(sample)));
                    }
                }
            }
            canvas::Event::Mouse(mouse::Event::ButtonReleased(mouse::Button::Left)) => {
                if let (Some(drag), Some(pos)) = (state.dragging.take(), cursor.position_in(bounds)) {
                    let x_abs = pos.x + self.scroll_x;
                    let new_start = (((x_abs / self.zoom_px_per_sec) * sr) as i64 - drag.grab_offset_samples).max(0) as u64;
                    return (canvas::event::Status::Captured, Some(Message::MoveClip { track: drag.track, clip: drag.clip, new_start }));
                }
            }
            _ => {}
        }
        (canvas::event::Status::Ignored, None)
    }

    fn draw(&self, _state: &Self::State, renderer: &Renderer, _theme: &Theme, bounds: Rectangle, _cursor: mouse::Cursor) -> Vec<Geometry> {
        let geom = self.cache.draw(renderer, bounds.size(), |frame: &mut Frame| {
            let bg = Path::rectangle(iced::Point::ORIGIN, frame.size());
            frame.fill(&bg, iced::Color::from_rgb(0.10, 0.10, 0.12));

            let sr = self.project.sample_rate.max(1) as f32;
            let px_per_sec = self.zoom_px_per_sec;
            let scroll_x = self.scroll_x;

            let mut end_samples: u64 = sr as u64 * 5;
            for t in &self.project.tracks { for c in &t.clips { end_samples = end_samples.max(c.start + c.length); } }
            let total_secs = (end_samples as f32 / sr).max(1.0);

            // grid
            let mut sec = 0.0f32;
            while sec <= total_secs.max((frame.width() + scroll_x) / px_per_sec) {
                let x = sec * px_per_sec - scroll_x;
                if x >= -50.0 && x <= frame.width() + 50.0 {
                    let line = Path::line(iced::Point::new(x, 0.0), iced::Point::new(x, frame.height()));
                    frame.stroke(&line, Stroke::default().with_color(iced::Color::from_rgba(1.0, 1.0, 1.0, 0.08)).with_width(1.0));
                }
                sec += 1.0;
            }

            let mut y = 0.0f32;
            for (i, track) in self.project.tracks.iter().enumerate() {
                let lane_h = self.lane_height(i, self.project.tracks.len());
                let lane = Path::rectangle(iced::Point::new(0.0, y), iced::Size::new(frame.width(), lane_h - 2.0));
                let base = if i == self.selected_track { iced::Color::from_rgb(0.18, 0.22, 0.28) } else { iced::Color::from_rgb(0.14, 0.15, 0.18) };
                frame.fill(&lane, base);
                frame.fill_text(canvas::Text { content: track.name.clone(), position: iced::Point::new(6.0, y + 4.0), color: iced::Color::from_rgba(1.0,1.0,1.0,0.7), size: iced::Pixels(13.0), ..canvas::Text::default() });

                for (ci, clip) in track.clips.iter().enumerate() {
                    let x = (clip.start as f32 / sr) * px_per_sec - scroll_x;
                    let w = ((clip.length as f32 / sr) * px_per_sec).max(2.0);
                    let clip_y = y + 20.0;
                    let clip_h = (lane_h - 26.0).max(10.0);
                    let clip_rect = Path::rectangle(iced::Point::new(x, clip_y), iced::Size::new(w, clip_h));
                    let selected = self.selected_track == i && self.selected_clip == Some(ci);
                    let color = if track.mute { iced::Color::from_rgb(0.35, 0.35, 0.35) } else if selected { iced::Color::from_rgb(0.35, 0.65, 0.95) } else { iced::Color::from_rgb(0.20, 0.45, 0.75) };
                    frame.fill(&clip_rect, color);

                    if let Some(peaks) = self.peaks.get(&clip.source) {
                        let mid = clip_y + clip_h * 0.5;
                        let amp = clip_h * 0.45;
                        let start_bin = (clip.source_offset as usize) / peaks.samples_per_bin.max(1);
                        let end_bin = ((clip.source_offset + clip.length) as usize / peaks.samples_per_bin.max(1)).min(peaks.bins.len());
                        let visible_bins = end_bin.saturating_sub(start_bin).max(1);
                        let step = (visible_bins as f32 / w.max(1.0)).max(1.0);
                        let mut px = 0.0f32;
                        while px < w {
                            let bin = start_bin + (px * step) as usize;
                            if bin >= end_bin || bin >= peaks.bins.len() { break; }
                            let (min, max) = peaks.bins[bin];
                            let y1 = mid - max * amp;
                            let y2 = mid - min * amp;
                            let line = Path::line(iced::Point::new(x + px, y1), iced::Point::new(x + px, y2));
                            frame.stroke(&line, Stroke::default().with_color(iced::Color::from_rgba(0.9, 0.95, 1.0, 0.9)).with_width(1.0));
                            px += 1.0;
                        }
                    }

                    let border = if selected { iced::Color::from_rgb(1.0, 0.9, 0.4) } else { iced::Color::from_rgb(0.8, 0.9, 1.0) };
                    frame.stroke(&clip_rect, Stroke::default().with_color(border).with_width(if selected { 2.0 } else { 1.0 }));
                    frame.fill_text(canvas::Text { content: clip.name.clone(), position: iced::Point::new(x + 4.0, y + 22.0), color: iced::Color::WHITE, size: iced::Pixels(12.0), ..canvas::Text::default() });
                }
                y += lane_h;
            }

            // bookmarks
            for (i, b) in self.project.bookmarks.iter().enumerate() {
                let x0 = (b.start as f32 / sr) * px_per_sec;
                let x1 = (b.end as f32 / sr) * px_per_sec;
                let region = Path::rectangle(iced::Point::new(x0, 0.0), iced::Size::new((x1 - x0).max(0.0), frame.height()));
                let selected = self.selected_bookmark == Some(i);
                frame.fill(&region, if selected { iced::Color::from_rgba(0.9, 0.6, 0.2, 0.12) } else { iced::Color::from_rgba(0.9, 0.6, 0.2, 0.05) });
                frame.fill_text(canvas::Text {
                    content: b.name.clone(),
                    position: iced::Point::new(x0 + 3.0, 16.0),
                    color: if selected { iced::Color::from_rgb(1.0, 0.8, 0.4) } else { iced::Color::from_rgba(1.0, 0.8, 0.4, 0.7) },
                    size: iced::Pixels(11.0),
                    ..canvas::Text::default()
                });
            }

            // markers
            let draw_marker = |frame: &mut Frame, sample: u64, color: iced::Color, label: &str| {
                let x = (sample as f32 / sr) * px_per_sec - scroll_x;
                let line = Path::line(iced::Point::new(x, 0.0), iced::Point::new(x, frame.height()));
                frame.stroke(&line, Stroke::default().with_color(color).with_width(2.0));
                frame.fill_text(canvas::Text {
                    content: label.to_string(),
                    position: iced::Point::new(x + 3.0, 2.0),
                    color,
                    size: iced::Pixels(12.0),
                    ..canvas::Text::default()
                });
            };
            if let Some(s) = self.marker_start { draw_marker(frame, s, iced::Color::from_rgb(0.2, 1.0, 0.4), "S"); }
            if let Some(e) = self.marker_end { draw_marker(frame, e, iced::Color::from_rgb(1.0, 0.8, 0.2), "E"); }
            if let Some(l) = self.marker_loop_end { draw_marker(frame, l, iced::Color::from_rgb(0.4, 0.8, 1.0), "L"); }

            // selection region
            if let (Some(s), Some(e)) = (self.marker_start, self.marker_end) {
                let (a, b) = if s <= e { (s, e) } else { (e, s) };
                let x0 = (a as f32 / sr) * px_per_sec - scroll_x;
                let x1 = (b as f32 / sr) * px_per_sec - scroll_x;
                let region = Path::rectangle(iced::Point::new(x0, 0.0), iced::Size::new((x1 - x0).max(0.0), frame.height()));
                frame.fill(&region, iced::Color::from_rgba(0.2, 0.8, 0.4, 0.08));
            }

            // playhead
            let ph_x = (self.playhead_samples as f32 / sr) * px_per_sec - scroll_x;
            let ph = Path::line(iced::Point::new(ph_x, 0.0), iced::Point::new(ph_x, frame.height()));
            frame.stroke(&ph, Stroke::default().with_color(iced::Color::from_rgb(1.0, 0.3, 0.3)).with_width(2.0));
        });

        vec![geom]
    }
}
