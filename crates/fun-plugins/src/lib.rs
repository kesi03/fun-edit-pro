use fun_dsp::{AudioEffect, DspError};
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use thiserror::Error;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum PluginFormat {
    Clap,
    Vst2,
    Vst3,
}

impl PluginFormat {
    pub fn display_name(self) -> &'static str {
        match self {
            PluginFormat::Clap => "CLAP",
            PluginFormat::Vst2 => "VST2",
            PluginFormat::Vst3 => "VST3",
        }
    }

    pub fn extension(self) -> &'static str {
        match self {
            PluginFormat::Clap => "clap",
            PluginFormat::Vst2 => "dll", // platform-specific; simplified
            PluginFormat::Vst3 => "vst3",
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PluginDescriptor {
    pub format: PluginFormat,
    pub id: String,
    pub name: String,
    pub vendor: Option<String>,
    pub version: Option<String>,
    pub path: PathBuf,
}

#[derive(Debug, Error)]
pub enum PluginError {
    #[error("plugin format not enabled in this build: {0}")]
    FormatNotEnabled(&'static str),
    #[error("failed to scan plugins: {0}")]
    Scan(String),
    #[error("failed to load plugin '{id}': {reason}")]
    Load { id: String, reason: String },
    #[error("plugin processing error: {0}")]
    Processing(String),
    #[error(transparent)]
    Dsp(#[from] DspError),
}

/// A hosted plugin instance that can process audio as an effect.
/// GUI/editor hosting is intentionally separate (phase 2).
pub trait PluginInstance: AudioEffect {
    fn descriptor(&self) -> &PluginDescriptor;
}

pub trait PluginHost: Send + Sync {
    fn format(&self) -> PluginFormat;
    fn scan(&self) -> Result<Vec<PluginDescriptor>, PluginError>;
    fn load(&self, descriptor: &PluginDescriptor) -> Result<Box<dyn PluginInstance>, PluginError>;
}

/// Returns the plugin formats enabled at compile time.
#[allow(unused_mut)]
pub fn enabled_formats() -> Vec<PluginFormat> {
    let mut formats = Vec::new();
    #[cfg(feature = "clap")]
    formats.push(PluginFormat::Clap);
    #[cfg(feature = "vst2")]
    formats.push(PluginFormat::Vst2);
    #[cfg(feature = "vst3")]
    formats.push(PluginFormat::Vst3);
    formats
}

/// Returns host implementations for formats enabled at compile time.
pub fn available_hosts() -> Vec<Box<dyn PluginHost>> {
    let hosts: Vec<Box<dyn PluginHost>> = Vec::new();
    #[cfg(feature = "clap")]
    { tracing::info!("CLAP feature enabled (host implementation pending)"); }
    #[cfg(feature = "vst2")]
    { tracing::info!("VST2 feature enabled (host implementation pending)"); }
    #[cfg(feature = "vst3")]
    { tracing::info!("VST3 feature enabled (host implementation pending)"); }
    hosts
}

/// Best-effort scan for plugin bundles/files in common system locations.
/// This does not load plugins; it only discovers candidate paths.
pub fn scan_installed_plugins() -> Vec<PluginDescriptor> {
    let mut out = Vec::new();
    for (format, dirs) in default_plugin_dirs() {
        for dir in dirs {
            scan_dir_for_format(&dir, format, &mut out, 0);
        }
    }
    out.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
    out
}

fn default_plugin_dirs() -> Vec<(PluginFormat, Vec<PathBuf>)> {
    let mut v = Vec::new();
    #[cfg(target_os = "windows")]
    {
        let pf = std::env::var_os("COMMONPROGRAMFILES").map(PathBuf::from);
        let pf86 = std::env::var_os("COMMONPROGRAMFILES(X86)").map(PathBuf::from);
        let mut clap = vec![PathBuf::from(r"C:\Program Files\Common Files\CLAP")];
        let mut vst3 = vec![PathBuf::from(r"C:\Program Files\Common Files\VST3")];
        let mut vst2 = vec![PathBuf::from(r"C:\Program Files\VSTPlugins"), PathBuf::from(r"C:\Program Files\Steinberg\VSTPlugins")];
        if let Some(p) = pf { clap.push(p.join("CLAP")); vst3.push(p.join("VST3")); vst2.push(p.join("VST2")); }
        if let Some(p) = pf86 { vst2.push(p.join("VST2")); }
        v.push((PluginFormat::Clap, clap));
        v.push((PluginFormat::Vst3, vst3));
        v.push((PluginFormat::Vst2, vst2));
    }
    #[cfg(target_os = "macos")]
    {
        let home = std::env::var_os("HOME").map(PathBuf::from);
        let mut clap = vec![PathBuf::from("/Library/Audio/Plug-Ins/CLAP")];
        let mut vst3 = vec![PathBuf::from("/Library/Audio/Plug-Ins/VST3")];
        let mut vst2 = vec![PathBuf::from("/Library/Audio/Plug-Ins/VST")];
        if let Some(h) = home { clap.push(h.join("Library/Audio/Plug-Ins/CLAP")); vst3.push(h.join("Library/Audio/Plug-Ins/VST3")); vst2.push(h.join("Library/Audio/Plug-Ins/VST")); }
        v.push((PluginFormat::Clap, clap)); v.push((PluginFormat::Vst3, vst3)); v.push((PluginFormat::Vst2, vst2));
    }
    #[cfg(target_os = "linux")]
    {
        let home = std::env::var_os("HOME").map(PathBuf::from);
        let mut clap = vec![PathBuf::from("/usr/lib/clap")];
        let mut vst3 = vec![PathBuf::from("/usr/lib/vst3")];
        let mut vst2 = vec![PathBuf::from("/usr/lib/vst")];
        if let Some(h) = home { clap.push(h.join(".clap")); vst3.push(h.join(".vst3")); vst2.push(h.join(".vst")); }
        v.push((PluginFormat::Clap, clap)); v.push((PluginFormat::Vst3, vst3)); v.push((PluginFormat::Vst2, vst2));
    }
    v
}

fn scan_dir_for_format(dir: &Path, format: PluginFormat, out: &mut Vec<PluginDescriptor>, depth: usize) {
    if depth > 2 { return; }
    let Ok(entries) = std::fs::read_dir(dir) else { return; };
    for entry in entries.flatten() {
        let path = entry.path();
        let is_dir = path.is_dir();
        let ext = path.extension().and_then(|e| e.to_str()).unwrap_or("").to_ascii_lowercase();
        let matches = match format {
            PluginFormat::Clap => ext == "clap",
            PluginFormat::Vst3 => ext == "vst3",
            PluginFormat::Vst2 => ext == "dll" || ext == "vst" || ext == "so",
        };
        if matches {
            let name = path.file_stem().and_then(|s| s.to_str()).unwrap_or("Unknown").to_string();
            out.push(PluginDescriptor {
                format,
                id: path.display().to_string(),
                name,
                vendor: None,
                version: None,
                path,
            });
        } else if is_dir {
            // VST3/.clap can be bundles (dirs) on some platforms; also recurse shallowly.
            scan_dir_for_format(&path, format, out, depth + 1);
        }
    }
}
