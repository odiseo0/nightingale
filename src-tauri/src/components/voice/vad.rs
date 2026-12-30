//! Offline pure-Rust VAD adapter powered by `earshot 2.1.0`.
//! Operates natively on 16 kHz / 16 ms frames (256 samples), zero downloads.

use super::domain::{FRAME_SAMPLES, VoiceActivityClassifier};
use earshot::Detector;

pub struct EarshotVad {
    detector: Box<Detector>,
}

impl Default for EarshotVad {
    fn default() -> Self {
        Self::new()
    }
}

impl EarshotVad {
    pub fn new() -> Self {
        // Heap-allocate directly to avoid putting earshot's ~5 KiB state on the stack.
        // Source: https://docs.rs/earshot/2.1.0/earshot/struct.Detector.html#method.default_boxed
        Self {
            detector: Detector::default_boxed(),
        }
    }

    pub fn reset(&mut self) {
        self.detector.reset();
    }
}

impl VoiceActivityClassifier for EarshotVad {
    fn is_voice_frame(&mut self, frame: &[i16; FRAME_SAMPLES]) -> bool {
        self.detector.predict(&frame[..]).is_voice()
    }
}
