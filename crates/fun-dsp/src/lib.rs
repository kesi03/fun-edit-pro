use serde::{Deserialize, Serialize};
use thiserror::Error;

#[derive(Debug, Error)]
pub enum DspError {
    #[error("invalid parameter: {0}")]
    InvalidParameter(String),
    #[error("processing error: {0}")]
    Processing(String),
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ParamDescriptor {
    pub id: String,
    pub name: String,
    pub min: f32,
    pub max: f32,
    pub default: f32,
    pub unit: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ParamValue {
    pub id: String,
    pub value: f32,
}

/// Real-time audio processor (effect). Implementations must be allocation-free in `process`.
pub trait AudioEffect: Send {
    fn name(&self) -> &str;
    fn params(&self) -> Vec<ParamDescriptor> {
        Vec::new()
    }
    fn set_param(&mut self, _id: &str, _value: f32) -> Result<(), DspError> {
        Ok(())
    }
    fn get_state(&self) -> Result<Vec<u8>, DspError> {
        Ok(Vec::new())
    }
    fn set_state(&mut self, _state: &[u8]) -> Result<(), DspError> {
        Ok(())
    }
    /// Prepare for playback. Called off the audio thread before processing starts.
    fn prepare(&mut self, _sample_rate: u32, _max_block_frames: usize) {}
    /// Reset internal state (clear tails/buffers).
    fn reset(&mut self) {}
    /// Process interleaved stereo frames in-place (`[L, R, L, R, ...]`).
    fn process(&mut self, frames: &mut [f32], channels: usize);
}

/// Simple built-in gain effect (example/baseline).
#[derive(Debug, Clone)]
pub struct GainEffect {
    gain_db: f32,
    linear: f32,
}

impl Default for GainEffect {
    fn default() -> Self {
        Self::new(0.0)
    }
}

impl GainEffect {
    pub fn new(gain_db: f32) -> Self {
        let mut s = Self { gain_db: 0.0, linear: 1.0 };
        let _ = s.set_gain_db(gain_db);
        s
    }

    pub fn set_gain_db(&mut self, gain_db: f32) -> Result<(), DspError> {
        if !gain_db.is_finite() {
            return Err(DspError::InvalidParameter("gain_db must be finite".into()));
        }
        self.gain_db = gain_db.clamp(-120.0, 24.0);
        self.linear = 10.0_f32.powf(self.gain_db / 20.0);
        Ok(())
    }
}

impl AudioEffect for GainEffect {
    fn name(&self) -> &str {
        "Gain"
    }

    fn params(&self) -> Vec<ParamDescriptor> {
        vec![ParamDescriptor {
            id: "gain_db".to_string(),
            name: "Gain".to_string(),
            min: -120.0,
            max: 24.0,
            default: 0.0,
            unit: "dB".to_string(),
        }]
    }

    fn set_param(&mut self, id: &str, value: f32) -> Result<(), DspError> {
        match id {
            "gain_db" => self.set_gain_db(value),
            _ => Err(DspError::InvalidParameter(id.to_string())),
        }
    }

    fn process(&mut self, frames: &mut [f32], channels: usize) {
        if channels == 0 {
            return;
        }
        let g = self.linear;
        for s in frames.iter_mut() {
            *s *= g;
        }
    }
}
