//! Native microphone capture adapter using `cpal 0.18.2`.
//! Captures audio off the WebView in Rust, downmixes to mono, resamples to
//! 16 kHz PCM16, and streams fixed 16 ms frames (`[i16; 256]`) over a bounded
//! channel so memory usage stays strictly constant even during long consultations.

use super::domain::{
    FRAME_SAMPLES, ResamplerState, VoiceError, downmix_and_resample_to_16khz_mono_i16,
};
use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use cpal::{SampleFormat, StreamConfig};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{self, Receiver, SyncSender};
use std::sync::Arc;
use std::thread::{self, JoinHandle};

/// Bounded buffer between audio callback and VAD thread (~4 seconds max).
const FRAME_CHANNEL_CAPACITY: usize = 256;
const INIT_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(5);

#[derive(Debug)]
// Avoid per-frame heap allocation inside the real-time audio callback thread.
#[allow(clippy::large_enum_variant)]
pub enum CaptureEvent {
    Frame([i16; FRAME_SAMPLES]),
    DeviceError(String),
}

pub fn is_microphone_available() -> bool {
    cpal::default_host()
        .default_input_device()
        .and_then(|d| d.default_input_config().ok())
        .is_some()
}

/// Handle owning the dedicated capture thread. Dropping it stops and releases
/// the OS audio stream immediately (avoiding `Send` restrictions on `cpal::Stream`).
pub struct AudioCaptureHandle {
    stop_flag: Arc<AtomicBool>,
    paused_flag: Arc<AtomicBool>,
    join_handle: Option<JoinHandle<()>>,
}

impl AudioCaptureHandle {
    pub fn start() -> Result<(Self, Receiver<CaptureEvent>), VoiceError> {
        let (frame_tx, frame_rx) = mpsc::sync_channel::<CaptureEvent>(FRAME_CHANNEL_CAPACITY);
        let (ready_tx, ready_rx) = mpsc::sync_channel::<Result<(), VoiceError>>(1);
        let stop_flag = Arc::new(AtomicBool::new(false));
        let paused_flag = Arc::new(AtomicBool::new(false));
        let stop_worker = Arc::clone(&stop_flag);
        let paused_worker = Arc::clone(&paused_flag);

        let join_handle = thread::Builder::new()
            .name("ng-voice-capture".to_owned())
            .spawn(move || {
                let host = cpal::default_host();
                let Some(device) = host.default_input_device() else {
                    let _ = ready_tx.send(Err(VoiceError::audio_device(
                        "No se encontró ningún micrófono predeterminado en este equipo.",
                    )));
                    return;
                };
                let supported = match device.default_input_config() {
                    Ok(cfg) => cfg,
                    Err(_) => {
                        let _ = ready_tx.send(Err(VoiceError::audio_device(
                            "No se pudo leer la configuración del micrófono.",
                        )));
                        return;
                    }
                };
                let sample_format = supported.sample_format();
                let config: StreamConfig = supported.config();
                let channels = config.channels as usize;
                let sample_rate = config.sample_rate;

                let stream_result = match sample_format {
                    SampleFormat::F32 => build_stream::<f32>(
                        &device,
                        config,
                        channels,
                        sample_rate,
                        |s| s,
                        Arc::clone(&paused_worker),
                        frame_tx.clone(),
                    ),
                    SampleFormat::I16 => build_stream::<i16>(
                        &device,
                        config,
                        channels,
                        sample_rate,
                        |s| (s as f32) / (i16::MAX as f32),
                        Arc::clone(&paused_worker),
                        frame_tx.clone(),
                    ),
                    SampleFormat::U16 => build_stream::<u16>(
                        &device,
                        config,
                        channels,
                        sample_rate,
                        |s| ((s as f32) - 32768.0) / 32768.0,
                        Arc::clone(&paused_worker),
                        frame_tx.clone(),
                    ),
                    SampleFormat::I32 => build_stream::<i32>(
                        &device,
                        config,
                        channels,
                        sample_rate,
                        |s| (s as f32) / (i32::MAX as f32),
                        Arc::clone(&paused_worker),
                        frame_tx.clone(),
                    ),
                    _ => Err(VoiceError::audio_device(
                        "El formato de audio del micrófono no es compatible.",
                    )),
                };

                let stream = match stream_result {
                    Ok(s) => s,
                    Err(err) => {
                        let _ = ready_tx.send(Err(err));
                        return;
                    }
                };

                if stream.play().is_err() {
                    let _ = ready_tx.send(Err(VoiceError::audio_device(
                        "No se pudo iniciar la captura de audio del micrófono.",
                    )));
                    return;
                }
                let _ = ready_tx.send(Ok(()));

                let mut was_paused = false;
                while !stop_worker.load(Ordering::Relaxed) {
                    let is_paused = paused_worker.load(Ordering::Relaxed);
                    if is_paused != was_paused {
                        if is_paused {
                            let _ = stream.pause();
                        } else if stream.play().is_err() {
                            let _ = frame_tx.try_send(CaptureEvent::DeviceError(
                                "No se pudo reanudar el micrófono.".to_owned(),
                            ));
                            break;
                        }
                        was_paused = is_paused;
                    }
                    thread::sleep(std::time::Duration::from_millis(40));
                }
                let _ = stream.pause();
                drop(stream);
            })
            .map_err(|_| VoiceError::internal("No se pudo iniciar el hilo de captura de audio."))?;

        match ready_rx.recv_timeout(INIT_TIMEOUT) {
            Ok(Ok(())) => Ok((
                Self {
                    stop_flag,
                    paused_flag,
                    join_handle: Some(join_handle),
                },
                frame_rx,
            )),
            Ok(Err(err)) => {
                stop_flag.store(true, Ordering::Relaxed);
                let _ = join_handle.join();
                Err(err)
            }
            Err(_) => {
                stop_flag.store(true, Ordering::Relaxed);
                let _ = join_handle.join();
                Err(VoiceError::audio_device(
                    "La inicialización del micrófono superó el tiempo de espera o se interrumpió.",
                ))
            }
        }
    }

    pub fn set_paused(&self, paused: bool) {
        self.paused_flag.store(paused, Ordering::Relaxed);
    }

    pub fn stop(mut self) {
        self.stop_flag.store(true, Ordering::Relaxed);
        if let Some(handle) = self.join_handle.take() {
            let _ = handle.join();
        }
    }
}

impl Drop for AudioCaptureHandle {
    fn drop(&mut self) {
        self.stop_flag.store(true, Ordering::Relaxed);
        if let Some(handle) = self.join_handle.take() {
            let _ = handle.join();
        }
    }
}

fn build_stream<T>(
    device: &cpal::Device,
    config: StreamConfig,
    channels: usize,
    sample_rate: u32,
    to_f32: fn(T) -> f32,
    paused_flag: Arc<AtomicBool>,
    frame_tx: SyncSender<CaptureEvent>,
) -> Result<cpal::Stream, VoiceError>
where
    T: cpal::SizedSample + Send + 'static,
{
    let mut resampler = ResamplerState::default();
    let mut f32_buf: Vec<f32> = Vec::with_capacity(2048);
    let mut pcm16_buf: Vec<i16> = Vec::with_capacity(2048);
    let mut frame_acc: Vec<i16> = Vec::with_capacity(FRAME_SAMPLES * 4);
    let err_tx = frame_tx.clone();

    device
        .build_input_stream(
            config,
            move |data: &[T], _| {
                if paused_flag.load(Ordering::Relaxed) {
                    resampler.reset();
                    frame_acc.clear();
                    return;
                }
                f32_buf.clear();
                f32_buf.extend(data.iter().copied().map(to_f32));
                pcm16_buf.clear();
                downmix_and_resample_to_16khz_mono_i16(
                    &f32_buf,
                    channels,
                    sample_rate,
                    &mut resampler,
                    &mut pcm16_buf,
                );
                frame_acc.extend_from_slice(&pcm16_buf);
                while frame_acc.len() >= FRAME_SAMPLES {
                    let mut frame = [0_i16; FRAME_SAMPLES];
                    frame.copy_from_slice(&frame_acc[..FRAME_SAMPLES]);
                    frame_acc.drain(..FRAME_SAMPLES);
                    // Non-blocking send keeps real-time audio callback lock-free and bounded.
                    let _ = frame_tx.try_send(CaptureEvent::Frame(frame));
                }
            },
            move |err| {
                let _ = err_tx.try_send(CaptureEvent::DeviceError(err.to_string()));
            },
            None,
        )
        .map_err(|_| VoiceError::audio_device("No se pudo abrir el flujo de entrada de audio."))
}
