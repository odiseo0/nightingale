pub mod capture;
pub mod domain;
pub mod ephemeral;
pub mod installer;
pub mod ipc;
pub mod manager;
pub mod tinyasr_adapter;
pub mod vad;
pub mod whisper_sidecar;

pub use manager::{
    VoiceManager, purge_orphaned_voice_temp_dir, stop_and_purge_ephemeral_audio,
    stop_and_purge_ephemeral_audio_async, stop_session_for_encounter,
};
