use crate::components::voice::domain::{
    CLINICAL_SPANISH_PROMPT, CONSULTATION_BASE_SECS, CONSULTATION_EXTENSION_STEP_SECS,
    CONSULTATION_HARD_MAX_SECS, CONSULTATION_NEAR_LIMIT_WARN_SECS,
    CONSULTATION_SILENCE_AUTO_PAUSE_SECS, FRAME_DURATION_MS, FRAME_SAMPLES, PTT_MAX_SECS,
    PTT_SILENCE_AUTO_PAUSE_SECS, ResamplerState, SpeechChunker, SpeechToTextPort,
    TINYASR_ES_ASR_SPEC, TINYASR_ES_VAD_SPEC, VadCompressionConfig, VOICE_MODEL_CATALOG,
    VoiceActivityClassifier, VoiceEngine, VoiceError, VoiceMode, VoiceModelId, VoiceSessionScope,
    VoiceTargetKind, VoiceTimerState, build_whisper_cli_args, compute_voice_ready,
    downmix_and_resample_to_16khz_mono_i16, encode_wav_pcm16_mono_16khz, sanitize_whisper_output,
    validate_model_filename_multilingual,
};
use crate::components::voice::ephemeral::{
    EphemeralWavGuard, purge_ephemeral_voice_dir, purge_ephemeral_voice_dir_with_options,
    voice_tinyasr_dir, voice_tmp_dir,
};
use crate::components::voice::installer::{
    decompress_gzip_bounded, extract_verified_whisper_zip, remove_model_file,
    resolve_tinyasr_model_paths, resolve_whisper_cli, verify_file_sha256,
};
use crate::components::voice::vad::EarshotVad;
use sha2::{Digest, Sha256};
use std::fs::{self, File};
use std::io::Write;
use std::path::PathBuf;
use std::sync::atomic::{AtomicUsize, Ordering};
use uuid::Uuid;

struct ScriptedVad {
    pattern: Vec<bool>,
    cursor: usize,
}

impl VoiceActivityClassifier for ScriptedVad {
    fn is_voice_frame(&mut self, _frame: &[i16; FRAME_SAMPLES]) -> bool {
        let val = self.pattern.get(self.cursor).copied().unwrap_or(false);
        self.cursor += 1;
        val
    }
}

struct EphemeralMockStt {
    tmp_dir: PathBuf,
    invocations: AtomicUsize,
}

impl SpeechToTextPort for EphemeralMockStt {
    fn transcribe_pcm16_mono(
        &self,
        samples: &[i16],
        model_id: VoiceModelId,
        prompt: &str,
    ) -> Result<String, VoiceError> {
        self.invocations.fetch_add(1, Ordering::SeqCst);
        let _args = build_whisper_cli_args(model_id.spec().filename, "seg.wav", prompt)?;
        let guard = EphemeralWavGuard::write_pcm16_wav(&self.tmp_dir, samples)?;
        assert!(guard.path().is_file(), "temp wav must exist while transcribing");
        drop(guard);
        Ok("Paciente refiere cefalea frontal desde hace 48 horas.".to_owned())
    }
}

fn fresh_temp_dir(label: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!("ng-voice-test-{label}-{}", Uuid::now_v7()));
    fs::create_dir_all(&dir).expect("create temp test dir");
    dir
}

fn count_entries(dir: &PathBuf) -> usize {
    fs::read_dir(dir).map(|it| it.count()).unwrap_or(0)
}

#[test]
fn pure_silence_triggers_zero_whisper_invocations_and_zero_temp_files() {
    let tmp = fresh_temp_dir("pure-silence");
    let stt = EphemeralMockStt {
        tmp_dir: tmp.clone(),
        invocations: AtomicUsize::new(0),
    };
    let mut chunker = SpeechChunker::new(VadCompressionConfig::default());
    // 60 seconds of pure silence (3,750 frames of 16 ms).
    let total_frames = 3_750usize;
    let mut vad = ScriptedVad {
        pattern: vec![false; total_frames],
        cursor: 0,
    };
    let silent_frame = [0_i16; FRAME_SAMPLES];

    for _ in 0..total_frames {
        if let Some(chunk) = chunker.push_frame(&silent_frame, &mut vad) {
            let _ = stt.transcribe_pcm16_mono(
                &chunk.samples,
                VoiceModelId::SmallQ5_1,
                CLINICAL_SPANISH_PROMPT,
            );
        }
    }
    if let Some(chunk) = chunker.flush_remaining() {
        let _ = stt.transcribe_pcm16_mono(
            &chunk.samples,
            VoiceModelId::SmallQ5_1,
            CLINICAL_SPANISH_PROMPT,
        );
    }

    assert_eq!(stt.invocations.load(Ordering::SeqCst), 0);
    assert_eq!(chunker.total_speech_frames, 0);
    assert_eq!(chunker.total_discarded_silence_frames, total_frames as u64);
    assert_eq!(count_entries(&tmp), 0);
    let _ = fs::remove_dir_all(&tmp);
}

#[test]
fn speech_with_long_pauses_is_compacted_removing_silence_and_wiping_temp_files() {
    let tmp = fresh_temp_dir("compaction");
    let stt = EphemeralMockStt {
        tmp_dir: tmp.clone(),
        invocations: AtomicUsize::new(0),
    };
    let config = VadCompressionConfig::default();
    let mut chunker = SpeechChunker::new(config);

    // [10 s silence] + [8 s speech] + [45 s silence] + [9 s speech] + [20 s silence]
    // Total: 92 s (5,750 frames). Voiced: 17 s (1,062 frames). Silence: 75 s (4,688 frames).
    let sil_10s = 625usize;
    let sp_8s = 500usize;
    let sil_45s = 2_813usize;
    let sp_9s = 562usize;
    let sil_20s = 1_250usize;

    let mut pattern = Vec::new();
    pattern.extend(std::iter::repeat_n(false, sil_10s));
    pattern.extend(std::iter::repeat_n(true, sp_8s));
    pattern.extend(std::iter::repeat_n(false, sil_45s));
    pattern.extend(std::iter::repeat_n(true, sp_9s));
    pattern.extend(std::iter::repeat_n(false, sil_20s));
    let total_frames = pattern.len();

    let mut vad = ScriptedVad { pattern, cursor: 0 };
    let silent_frame = [0_i16; FRAME_SAMPLES];
    let voiced_frame = [1200_i16; FRAME_SAMPLES];
    let mut chunks = Vec::new();

    for i in 0..total_frames {
        let is_sp = (i >= sil_10s && i < sil_10s + sp_8s)
            || (i >= sil_10s + sp_8s + sil_45s && i < sil_10s + sp_8s + sil_45s + sp_9s);
        let frame = if is_sp { &voiced_frame } else { &silent_frame };
        if let Some(chunk) = chunker.push_frame(frame, &mut vad) {
            chunks.push(chunk);
        }
    }
    if let Some(chunk) = chunker.flush_remaining() {
        chunks.push(chunk);
    }

    assert!(!chunks.is_empty());
    let total_kept_frames: usize = chunks.iter().map(|c| c.kept_frames).sum();
    let total_kept_ms = (total_kept_frames as u64) * FRAME_DURATION_MS;
    let expected_voice_ms = ((sp_8s + sp_9s) as u64) * FRAME_DURATION_MS;
    let expected_overhead_max_ms =
        2 * ((config.pre_roll_frames + config.hangover_frames) as u64) * FRAME_DURATION_MS;

    assert!(
        total_kept_ms <= expected_voice_ms + expected_overhead_max_ms,
        "kept {total_kept_ms} ms must not retain long silence (max {})",
        expected_voice_ms + expected_overhead_max_ms
    );
    assert!(
        chunker.total_discarded_silence_frames >= 4_500,
        "must discard >72 s of intermediate/trailing silence"
    );

    for chunk in &chunks {
        let text = stt
            .transcribe_pcm16_mono(
                &chunk.samples,
                VoiceModelId::LargeV3TurboQ5_0,
                CLINICAL_SPANISH_PROMPT,
            )
            .expect("mock transcription ok");
        assert!(!text.is_empty());
    }
    assert_eq!(stt.invocations.load(Ordering::SeqCst), chunks.len());
    assert_eq!(count_entries(&tmp), 0, "all ephemeral WAVs must be removed");
    let _ = fs::remove_dir_all(&tmp);
}

#[test]
fn earshot_detector_classifies_silence_as_non_voice_on_16khz_frames() {
    let mut vad = EarshotVad::new();
    let silence = [0_i16; FRAME_SAMPLES];
    let mut voice_hits = 0usize;
    for _ in 0..25 {
        if vad.is_voice_frame(&silence) {
            voice_hits += 1;
        }
    }
    assert_eq!(voice_hits, 0, "earshot must classify digital silence as non-voice");
}

#[test]
fn consultation_timer_supports_60min_base_15min_extensions_180min_cap_and_silence_pause() {
    let mut timer = VoiceTimerState::new(VoiceMode::Consultation);
    assert_eq!(timer.limit_secs, CONSULTATION_BASE_SECS);
    assert_eq!(timer.hard_max_secs, CONSULTATION_HARD_MAX_SECS);
    assert_eq!(timer.extension_step_secs, CONSULTATION_EXTENSION_STEP_SECS);
    assert_eq!(timer.silence_auto_pause_secs, CONSULTATION_SILENCE_AUTO_PAUSE_SECS);
    assert!(!timer.is_near_limit());
    assert!(!timer.has_reached_limit());

    // Normal pauses compressed by VAD (< 300 s) never trigger auto-pause.
    timer.record_silence_secs(120);
    assert!(!timer.should_auto_pause_silence());
    timer.reset_consecutive_silence();
    timer.record_silence_secs(299);
    assert!(!timer.should_auto_pause_silence());
    timer.record_silence_secs(1);
    assert!(timer.should_auto_pause_silence());

    // Near-limit warning at -5 min.
    timer.advance_elapsed_secs(CONSULTATION_BASE_SECS - CONSULTATION_NEAR_LIMIT_WARN_SECS);
    assert!(timer.is_near_limit());
    assert!(!timer.has_reached_limit());

    // Reaching 60 min cap pauses cleanly and allows +15 min extension.
    timer.advance_elapsed_secs(CONSULTATION_NEAR_LIMIT_WARN_SECS);
    assert!(timer.has_reached_limit());
    assert!(timer.can_extend());
    assert_eq!(timer.extend().unwrap(), 4_500);
    assert!(!timer.has_reached_limit());
    assert_eq!(timer.extensions_used, 1);

    // Extend until hard cap (180 min = 8 extensions total).
    for _ in 0..7 {
        timer.extend().unwrap();
    }
    assert_eq!(timer.limit_secs, CONSULTATION_HARD_MAX_SECS);
    assert!(!timer.can_extend());
    assert!(timer.extend().is_err());

    // Push-to-talk has independent limits and cannot be extended.
    let mut ptt = VoiceTimerState::new(VoiceMode::PushToTalk);
    assert_eq!(ptt.limit_secs, PTT_MAX_SECS);
    assert_eq!(ptt.silence_auto_pause_secs, PTT_SILENCE_AUTO_PAUSE_SECS);
    assert!(ptt.extend().is_err());
}

#[test]
fn multilingual_catalog_rejects_english_only_models_and_enforces_spanish_cli_flags() {
    for spec in VOICE_MODEL_CATALOG {
        assert_eq!(validate_model_filename_multilingual(spec.filename).unwrap(), spec.id);
        assert_eq!(spec.sha256.len(), 64);
        assert!(!spec.filename.contains(".en"));
    }

    for rejected in [
        "ggml-small.en.bin",
        "ggml-base.en.bin",
        "ggml-medium.en-q5_0.bin",
        "../ggml-small-q5_1.bin",
        "whisper/ggml-small-q5_1.bin",
        "ggml-tiny.bin",
    ] {
        assert!(validate_model_filename_multilingual(rejected).is_err(), "{rejected} must be rejected");
    }

    assert!(VoiceModelId::parse_id("small.en").is_err());
    assert!(build_whisper_cli_args("C:\\models\\ggml-small.en.bin", "a.wav", "").is_err());
    assert!(build_whisper_cli_args("C:\\models\\ggml-small-q5_1.bin", "a.mp3", "").is_err());

    let args = build_whisper_cli_args(
        "C:\\models\\ggml-small-q5_1.bin",
        "C:\\tmp\\seg.wav",
        "",
    )
    .expect("valid args");
    assert_eq!(&args[0..6], &["-m", "C:\\models\\ggml-small-q5_1.bin", "-f", "C:\\tmp\\seg.wav", "-l", "es"]);
    assert_eq!(args[6], "--prompt");
    assert_eq!(args[7], CLINICAL_SPANISH_PROMPT);
    assert_eq!(&args[8..10], &["-nt", "-np"]);

    assert_eq!(sanitize_whisper_output("[BLANK_AUDIO]  (música)  \n"), "");
    assert_eq!(
        sanitize_whisper_output("  [Silence] Presión   arterial 120/80 mmHg. "),
        "Presión arterial 120/80 mmHg."
    );
}

#[test]
fn sha256_verification_and_zip_extraction_block_tampering_and_zip_slip() {
    let tmp = fresh_temp_dir("integrity");
    let sample = b"nightingale-voice-integrity-check";
    let file_path = tmp.join("model.bin");
    fs::write(&file_path, sample).unwrap();
    let expected_hash = format!("{:x}", Sha256::digest(sample));
    assert!(verify_file_sha256(&file_path, sample.len() as u64, &expected_hash).is_ok());
    assert!(verify_file_sha256(&file_path, sample.len() as u64, &"0".repeat(64)).is_err());
    assert!(verify_file_sha256(&file_path, (sample.len() + 1) as u64, &expected_hash).is_err());

    // Build valid zip containing nested whisper-cli.exe and a DLL plus unrelated file.
    let valid_zip = tmp.join("valid.zip");
    {
        let f = File::create(&valid_zip).unwrap();
        let mut zw = zip::ZipWriter::new(f);
        let opts = zip::write::SimpleFileOptions::default();
        zw.start_file("Release/whisper-cli.exe", opts).unwrap();
        zw.write_all(b"cli").unwrap();
        zw.start_file("Release/ggml.dll", opts).unwrap();
        zw.write_all(b"dll").unwrap();
        zw.start_file("Release/README.txt", opts).unwrap();
        zw.write_all(b"skip").unwrap();
        zw.finish().unwrap();
    }
    let bin_dir = tmp.join("bin");
    let count = extract_verified_whisper_zip(&valid_zip, &bin_dir).unwrap();
    assert_eq!(count, 2);
    assert!(bin_dir.join("whisper-cli.exe").is_file());
    assert!(bin_dir.join("ggml.dll").is_file());
    assert!(!bin_dir.join("README.txt").exists());

    // Build Zip-Slip archive and confirm rejection.
    let evil_zip = tmp.join("evil.zip");
    {
        let f = File::create(&evil_zip).unwrap();
        let mut zw = zip::ZipWriter::new(f);
        let opts = zip::write::SimpleFileOptions::default();
        zw.start_file("../escape.dll", opts).unwrap();
        zw.write_all(b"evil").unwrap();
        zw.finish().unwrap();
    }
    let evil_out = tmp.join("evil_bin");
    assert!(extract_verified_whisper_zip(&evil_zip, &evil_out).is_err());
    assert!(!tmp.join("escape.dll").exists());

    let _ = fs::remove_dir_all(&tmp);
}

#[test]
fn scope_isolation_ephemeral_purge_resampler_and_wav_header_work() {
    let scope = VoiceSessionScope {
        account_id: "acc-1".to_owned(),
        patient_id: Some("pat-1".to_owned()),
        encounter_id: Some("enc-1".to_owned()),
        target_id: Some("soap-hpi".to_owned()),
        target_kind: VoiceTargetKind::Consultation,
    };
    assert!(scope.validate_for_mode(VoiceMode::Consultation).is_ok());
    assert!(scope.matches_encounter("acc-1", "enc-1"));
    assert!(!scope.matches_encounter("acc-2", "enc-1"));
    assert!(!scope.matches_encounter("acc-1", "enc-2"));
    assert!(scope.matches_encounter_or_patient("acc-1", Some("pat-1"), "enc-1", false));
    assert!(!scope.matches_encounter_or_patient("acc-1", Some("pat-1"), "enc-2", false));

    let new_consult = VoiceSessionScope {
        account_id: "acc-1".to_owned(),
        patient_id: Some("pat-1".to_owned()),
        encounter_id: None,
        target_id: Some("consultation-mode".to_owned()),
        target_kind: VoiceTargetKind::Consultation,
    };
    assert!(new_consult.matches_encounter_or_patient("acc-1", Some("pat-1"), "enc-9", false));
    assert!(!new_consult.matches_encounter_or_patient("acc-1", Some("pat-2"), "enc-9", false));
    assert!(!new_consult.matches_encounter_or_patient("acc-2", Some("pat-1"), "enc-9", false));

    let mut addendum = scope.clone();
    addendum.target_kind = VoiceTargetKind::Addendum;
    assert!(!addendum.matches_encounter("acc-1", "enc-1"));
    assert!(!addendum.matches_encounter_or_patient("acc-1", Some("pat-1"), "enc-1", false));
    assert!(addendum.matches_encounter_or_patient("acc-1", Some("pat-1"), "enc-1", true));

    let no_patient = VoiceSessionScope {
        account_id: "acc-1".to_owned(),
        patient_id: None,
        encounter_id: None,
        target_id: None,
        target_kind: VoiceTargetKind::Consultation,
    };
    assert!(no_patient.validate_for_mode(VoiceMode::Consultation).is_err());

    // Orphan sweeper deletes leftover temp files.
    let tmp = fresh_temp_dir("orphan");
    let orphan = tmp.join("seg-stale.wav");
    fs::write(&orphan, b"stale-audio").unwrap();
    assert_eq!(purge_ephemeral_voice_dir(&tmp), 1);
    assert!(!orphan.exists());
    let _ = fs::remove_dir_all(&tmp);

    // Resampler: 48 kHz stereo -> 16 kHz mono produces ~1/3 frames.
    let mut state = ResamplerState::default();
    let stereo_48k: Vec<f32> = vec![0.25; 4800 * 2];
    let mut out = Vec::new();
    downmix_and_resample_to_16khz_mono_i16(&stereo_48k, 2, 48_000, &mut state, &mut out);
    assert!((1598..=1602).contains(&out.len()));

    // WAV header sanity.
    let wav = encode_wav_pcm16_mono_16khz(&out[..160]);
    assert_eq!(&wav[0..4], b"RIFF");
    assert_eq!(&wav[8..12], b"WAVE");
    assert_eq!(u32::from_le_bytes(wav[24..28].try_into().unwrap()), 16_000);
    assert_eq!(wav.len(), 44 + 160 * 2);
}

#[test]
fn capabilities_expose_voice_commands_symmetrically_with_zero_shell_permissions() {
    let manifest_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    let caps = fs::read_to_string(manifest_dir.join("capabilities/default.json")).unwrap();
    let build_rs = fs::read_to_string(manifest_dir.join("build.rs")).unwrap();
    let lib_rs = fs::read_to_string(manifest_dir.join("src/lib.rs")).unwrap();

    assert!(
        !caps.contains("\"shell:") && !caps.contains("shell:allow"),
        "zero shell:* permissions may be exposed to the WebView"
    );

    let commands = [
        ("voice_get_status", "allow-voice-get-status"),
        ("voice_install_model", "allow-voice-install-model"),
        ("voice_select_model", "allow-voice-select-model"),
        ("voice_remove_model", "allow-voice-remove-model"),
        ("voice_start_session", "allow-voice-start-session"),
        ("voice_pause_session", "allow-voice-pause-session"),
        ("voice_resume_session", "allow-voice-resume-session"),
        ("voice_extend_session", "allow-voice-extend-session"),
        ("voice_stop_session", "allow-voice-stop-session"),
    ];
    for (cmd, perm) in commands {
        assert!(build_rs.contains(&format!("\"{cmd}\"")), "missing {cmd} in build.rs");
        assert!(lib_rs.contains(cmd), "missing {cmd} in lib.rs");
        assert!(caps.contains(&format!("\"{perm}\"")), "missing {perm} in default.json");
    }
}

#[test]
fn authorize_voice_scope_fails_closed_for_d52_d62_missing_and_field_without_patient() {
    use crate::components::identity::{
        domain::{AccessRole, AccessStatus, AccountAccess, IdentityContext},
        repository::{AccessStore, SqliteAccessStore},
    };
    use crate::components::voice::ipc::authorize_voice_scope_conn;
    use crate::platform::sqlite;
    use rusqlite::params;
    use serde_json::json;

    let tmp = fresh_temp_dir("auth");
    let mut conn = sqlite::open(&tmp.join("auth.sqlite")).expect("open sqlite");

    let account = "019a1234-0000-7000-8000-000000000001";
    let owner = "019a1234-0000-7000-8000-000000000002";
    let assistant = "019a1234-0000-7000-8000-000000000009";
    let device = "019a1234-0000-7000-8000-000000000003";
    let patient = "019a1234-0000-7000-8000-000000000011";
    let enc_open = "019a1234-0000-7000-8000-000000000021";
    let enc_closed = "019a1234-0000-7000-8000-000000000022";
    let enc_conf = "019a1234-0000-7000-8000-000000000023";
    let enc_err = "019a1234-0000-7000-8000-000000000024";

    let set_user = |c: &mut rusqlite::Connection, uid: &str, role: AccessRole, enc_perm: &str, notes_perm: &str| {
        let access = AccountAccess {
            context: serde_json::from_value(json!({
                "accountId": account, "userId": uid, "deviceId": device, "permissionEpoch": 1
            })).unwrap(),
            role,
            status: AccessStatus::Active,
            allowed_actions: vec![],
            clinical_permissions: Some(serde_json::from_value(json!({
                "clinicalProfile": "none", "conditions": "none", "allergies": "none",
                "encounters": enc_perm, "notes": notes_perm, "measurements": "none",
                "immunizations": "none", "antecedents": "none", "carePlans": "none",
                "declaredMedications": "none", "diagnosticReports": "none", "specialtyTemplates": "none"
            })).unwrap()),
            clinical_document_permissions: None,
            inventory_permissions: None,
            billing_permissions: None,
            checked_at_millis: 1,
        };
        let identity = IdentityContext {
            issuer: "https://issuer.test".to_owned(),
            subject: uid.to_owned(),
            user_id: serde_json::from_value(json!(uid)).unwrap(),
            selected_account_id: Some(serde_json::from_value(json!(account)).unwrap()),
        };
        let tx = c.transaction().unwrap();
        SqliteAccessStore.save_access(&tx, &access).unwrap();
        SqliteAccessStore.save_context(&tx, &identity).unwrap();
        tx.commit().unwrap();
    };

    let insert_enc = |c: &mut rusqlite::Connection, uid: &str, eid: &str, lock_status: &str, rec_status: &str, confidential: bool| {
        let state = json!({
            "encounterId": eid,
            "patientId": patient,
            "recordStatus": rec_status,
            "clinicalLockStatus": lock_status,
            "isAdolescentConfidential": confidential
        }).to_string();
        c.execute(
            "INSERT INTO clinical_encounter_view (account_id, user_id, device_id, entity_id, patient_id, state, version)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, 1)",
            params![account, uid, device, eid, patient, state],
        ).unwrap();
    };

    // Owner with all 4 encounters.
    set_user(&mut conn, owner, AccessRole::Owner, "read_write", "read_write");
    insert_enc(&mut conn, owner, enc_open, "open", "valid", false);
    insert_enc(&mut conn, owner, enc_closed, "closed", "valid", false);
    insert_enc(&mut conn, owner, enc_conf, "open", "valid", true);
    insert_enc(&mut conn, owner, enc_err, "open", "entered-in-error", false);

    let make_scope = |pid: Option<&str>, eid: Option<&str>, kind: VoiceTargetKind| VoiceSessionScope {
        account_id: account.to_owned(),
        patient_id: pid.map(str::to_owned),
        encounter_id: eid.map(str::to_owned),
        target_id: Some("t".to_owned()),
        target_kind: kind,
    };

    // Open allowed; closed blocked for consultation but allowed for addendum; invalidated blocked.
    assert!(authorize_voice_scope_conn(&mut conn, VoiceMode::Consultation, &make_scope(Some(patient), Some(enc_open), VoiceTargetKind::Consultation)).is_ok());
    assert!(authorize_voice_scope_conn(&mut conn, VoiceMode::Consultation, &make_scope(Some(patient), Some(enc_closed), VoiceTargetKind::Consultation)).is_err());
    assert!(authorize_voice_scope_conn(&mut conn, VoiceMode::PushToTalk, &make_scope(Some(patient), Some(enc_closed), VoiceTargetKind::Addendum)).is_ok());
    assert!(authorize_voice_scope_conn(&mut conn, VoiceMode::PushToTalk, &make_scope(Some(patient), Some(enc_open), VoiceTargetKind::Addendum)).is_err());
    assert!(authorize_voice_scope_conn(&mut conn, VoiceMode::Consultation, &make_scope(Some(patient), Some(enc_err), VoiceTargetKind::Consultation)).is_err());
    // Missing encounter MUST fail closed.
    assert!(authorize_voice_scope_conn(&mut conn, VoiceMode::Consultation, &make_scope(Some(patient), Some("019a1234-0000-7000-8000-000000009999"), VoiceTargetKind::Consultation)).is_err());
    // Wrong patient MUST fail closed.
    assert!(authorize_voice_scope_conn(&mut conn, VoiceMode::Consultation, &make_scope(Some("019a1234-0000-7000-8000-000000008888"), Some(enc_open), VoiceTargetKind::Consultation)).is_err());
    // Confidential allowed for owner.
    assert!(authorize_voice_scope_conn(&mut conn, VoiceMode::Consultation, &make_scope(Some(patient), Some(enc_conf), VoiceTargetKind::Consultation)).is_ok());

    // Assistant with Encounters RW cannot dictate into confidential (D52) — fails closed.
    set_user(&mut conn, assistant, AccessRole::Assistant, "read_write", "none");
    insert_enc(&mut conn, assistant, enc_conf, "open", "valid", true);
    assert!(authorize_voice_scope_conn(&mut conn, VoiceMode::Consultation, &make_scope(Some(patient), Some(enc_conf), VoiceTargetKind::Consultation)).is_err());

    // Assistant with Notes RW only and NO Encounters perm MUST fail closed when encounter_id is set.
    set_user(&mut conn, assistant, AccessRole::Assistant, "none", "read_write");
    assert!(authorize_voice_scope_conn(&mut conn, VoiceMode::PushToTalk, &make_scope(Some(patient), Some(enc_open), VoiceTargetKind::Field)).is_err());

    // User with NO clinical permissions cannot dictate Field with encounter_id even when patient_id is None.
    set_user(&mut conn, assistant, AccessRole::Assistant, "none", "none");
    assert!(authorize_voice_scope_conn(&mut conn, VoiceMode::PushToTalk, &make_scope(None, Some(enc_open), VoiceTargetKind::Field)).is_err());
    // CommandPalette remains allowed without clinical write permissions.
    assert!(authorize_voice_scope_conn(&mut conn, VoiceMode::PushToTalk, &make_scope(None, None, VoiceTargetKind::CommandPalette)).is_ok());

    drop(conn);
    let _ = fs::remove_dir_all(&tmp);
}

#[test]
fn speech_chunker_flushes_short_phrase_on_long_pause_drops_clicks_and_accounts_preroll() {
    let config = VadCompressionConfig::default();
    let mut chunker = SpeechChunker::new(config);

    // 1) Pre-roll accounting: 20 silent frames (only 15 kept as pre-roll) + 125 voiced frames (~2 s)
    //    + 268 silent frames (18 hangover + 250 long_pause_flush_silence_frames).
    let sil_before = 20usize;
    let sp_2s = 125usize;
    let sil_after = config.hangover_frames + config.long_pause_flush_silence_frames;
    let mut pattern = Vec::new();
    pattern.extend(std::iter::repeat_n(false, sil_before));
    pattern.extend(std::iter::repeat_n(true, sp_2s));
    pattern.extend(std::iter::repeat_n(false, sil_after));

    let mut vad = ScriptedVad { pattern, cursor: 0 };
    let silent = [0_i16; FRAME_SAMPLES];
    let voiced = [1000_i16; FRAME_SAMPLES];
    let mut emitted = Vec::new();
    for i in 0..(sil_before + sp_2s + sil_after) {
        let frame = if i >= sil_before && i < sil_before + sp_2s {
            &voiced
        } else {
            &silent
        };
        if let Some(chunk) = chunker.push_frame(frame, &mut vad) {
            emitted.push(chunk);
        }
    }
    assert_eq!(
        emitted.len(),
        1,
        "short ~2 s phrase followed by ~4 s pause must flush without waiting for 15 s of speech"
    );
    assert_eq!(emitted[0].speech_frames, sp_2s);
    assert_eq!(
        emitted[0].kept_frames,
        config.pre_roll_frames + sp_2s + config.hangover_frames
    );
    // 20 silent before - 15 reclaimed into pre_roll = 5, plus 250 silent after hangover = 255.
    assert_eq!(
        chunker.total_discarded_silence_frames,
        ((sil_before - config.pre_roll_frames) + config.long_pause_flush_silence_frames) as u64
    );

    // 2) Isolated sub-threshold clicks (2 voiced frames + 30 silent frames) repeated 100 times
    //    must produce ZERO chunks and leave buffers cleared.
    let mut click_chunker = SpeechChunker::new(config);
    let mut click_pattern = Vec::new();
    for _ in 0..100 {
        click_pattern.extend(std::iter::repeat_n(true, 2));
        click_pattern.extend(std::iter::repeat_n(false, 30));
    }
    let total_click_frames = click_pattern.len();
    let mut click_vad = ScriptedVad {
        pattern: click_pattern,
        cursor: 0,
    };
    let mut click_chunks = 0usize;
    for i in 0..total_click_frames {
        let is_click = (i % 32) < 2;
        let frame = if is_click { &voiced } else { &silent };
        if click_chunker.push_frame(frame, &mut click_vad).is_some() {
            click_chunks += 1;
        }
    }
    if click_chunker.flush_remaining().is_some() {
        click_chunks += 1;
    }
    assert_eq!(click_chunks, 0, "isolated noise clicks must never accumulate into a chunk");
}

#[test]
fn resolve_whisper_cli_requires_companion_dll_in_managed_bin_on_windows() {
    let tmp = fresh_temp_dir("dll-check");
    let bin_dir = tmp.join("voice").join("bin");
    fs::create_dir_all(&bin_dir).unwrap();
    let cli_name = if cfg!(windows) {
        "whisper-cli.exe"
    } else {
        "whisper-cli"
    };
    fs::write(bin_dir.join(cli_name), b"stub").unwrap();

    if cfg!(windows) {
        assert!(
            resolve_whisper_cli(&tmp, None).is_none(),
            "missing companion DLLs must force sidecar repair on Windows"
        );
        fs::write(bin_dir.join("whisper.dll"), b"dll").unwrap();
    }
    assert!(resolve_whisper_cli(&tmp, None).is_some());
    let _ = fs::remove_dir_all(&tmp);
}

#[test]
fn ephemeral_purge_skips_active_part_downloads_only_when_requested() {
    let tmp = fresh_temp_dir("skip-part");
    let seg = tmp.join("seg-123.wav");
    let part = tmp.join("dl-abc.part");
    fs::write(&seg, b"audio-phi").unwrap();
    fs::write(&part, b"public-model").unwrap();

    assert_eq!(purge_ephemeral_voice_dir_with_options(&tmp, true), 1);
    assert!(!seg.exists(), "audio segment must always be deleted");
    assert!(part.exists(), "in-flight dl-*.part must be preserved while installing");

    assert_eq!(purge_ephemeral_voice_dir(&tmp), 1);
    assert!(!part.exists(), "startup/exit purge must remove orphaned dl-*.part");
    let _ = fs::remove_dir_all(&tmp);
}

#[test]
fn tinyasr_is_primary_catalog_model_and_ready_without_whisper_cli() {
    assert_eq!(VOICE_MODEL_CATALOG[0].id, VoiceModelId::TinyAsrEs);
    assert_eq!(VOICE_MODEL_CATALOG[0].engine, VoiceEngine::TinyAsr);
    assert_eq!(VoiceModelId::parse_id("tinyasr_es").unwrap(), VoiceModelId::TinyAsrEs);
    assert!(compute_voice_ready(Some(VoiceModelId::TinyAsrEs), false));
    assert!(compute_voice_ready(Some(VoiceModelId::TinyAsrEs), true));
    assert!(!compute_voice_ready(Some(VoiceModelId::SmallQ5_1), false));
    assert!(compute_voice_ready(Some(VoiceModelId::SmallQ5_1), true));
    assert!(!compute_voice_ready(Some(VoiceModelId::LargeV3TurboQ5_0), false));
    assert!(!compute_voice_ready(None, true));

    // whisper-cli must reject TinyASR `.tzf` files explicitly.
    assert!(build_whisper_cli_args("C:\\models\\en-es-it-pt.tzf", "seg.wav", "").is_err());
    assert!(build_whisper_cli_args("C:\\models\\ggml-small.en.bin", "seg.wav", "").is_err());
}

#[test]
fn decompress_gzip_bounded_handles_valid_corrupt_and_oversized_payloads() {
    use flate2::Compression;
    use flate2::write::GzEncoder;

    let tmp = fresh_temp_dir("gzip-bounded");
    let payload = b"nightingale-tinyasr-bounded-gzip-check-payload";
    let gz_path = tmp.join("ok.gz");
    {
        let f = File::create(&gz_path).unwrap();
        let mut enc = GzEncoder::new(f, Compression::default());
        enc.write_all(payload).unwrap();
        enc.finish().unwrap();
    }

    let out_ok = tmp.join("ok.bin");
    let n = decompress_gzip_bounded(&gz_path, &out_ok, payload.len() as u64).unwrap();
    assert_eq!(n, payload.len() as u64);
    assert_eq!(fs::read(&out_ok).unwrap(), payload);

    // Anti-bomb cap rejects payload larger than max_bytes and cleans destination.
    let out_bomb = tmp.join("bomb.bin");
    assert!(decompress_gzip_bounded(&gz_path, &out_bomb, (payload.len() - 1) as u64).is_err());
    assert!(!out_bomb.exists());

    // Corrupt gzip rejected and cleaned.
    let bad_gz = tmp.join("bad.gz");
    fs::write(&bad_gz, b"not-a-gzip").unwrap();
    let out_bad = tmp.join("bad.bin");
    assert!(decompress_gzip_bounded(&bad_gz, &out_bad, 1024).is_err());
    assert!(!out_bad.exists());

    let _ = fs::remove_dir_all(&tmp);
}

#[test]
fn resolve_and_remove_tinyasr_prioritize_bundled_and_protect_factory_files() {
    let app_data = fresh_temp_dir("tinyasr-app");
    let res_dir = fresh_temp_dir("tinyasr-res");

    let valid_tzf = b"TZF7\0\0\0\0tinyasr-stub-payload-1234";
    let valid_onnx: [u8; 20] = [
        0x08, 0x07, b's', b'i', b'l', b'e', b'r', b'o', b'-', b'v', b'a', b'd', b'-', b's', b't',
        b'u', b'b', 0, 0, 0,
    ];

    let user_dir = voice_tinyasr_dir(&app_data);
    fs::create_dir_all(&user_dir).unwrap();
    // Truncated / invalid magic headers must be rejected.
    fs::write(user_dir.join(TINYASR_ES_ASR_SPEC.extracted_name), b"BAD1\0\0\0\0too-short").unwrap();
    fs::write(user_dir.join(TINYASR_ES_VAD_SPEC.extracted_name), b"bad").unwrap();
    assert!(resolve_tinyasr_model_paths(&app_data, None).is_none());

    fs::write(user_dir.join(TINYASR_ES_ASR_SPEC.extracted_name), valid_tzf).unwrap();
    fs::write(user_dir.join(TINYASR_ES_VAD_SPEC.extracted_name), valid_onnx).unwrap();

    let resolved_user = resolve_tinyasr_model_paths(&app_data, Some(&res_dir)).unwrap();
    assert!(!resolved_user.bundled);
    assert_eq!(resolved_user.asr_path, user_dir.join(TINYASR_ES_ASR_SPEC.extracted_name));

    let bundled_dir = res_dir.join("voice").join("tinyasr");
    fs::create_dir_all(&bundled_dir).unwrap();
    fs::write(bundled_dir.join(TINYASR_ES_ASR_SPEC.extracted_name), valid_tzf).unwrap();
    fs::write(bundled_dir.join(TINYASR_ES_VAD_SPEC.extracted_name), valid_onnx).unwrap();

    let resolved_bundled = resolve_tinyasr_model_paths(&app_data, Some(&res_dir)).unwrap();
    assert!(resolved_bundled.bundled);
    assert_eq!(
        resolved_bundled.asr_path,
        bundled_dir.join(TINYASR_ES_ASR_SPEC.extracted_name)
    );

    // Bundled factory model cannot be deleted.
    assert!(remove_model_file(&app_data, Some(&res_dir), VoiceModelId::TinyAsrEs).is_err());

    // User-installed model (when no bundled dir) can be removed cleanly.
    assert!(remove_model_file(&app_data, None, VoiceModelId::TinyAsrEs).is_ok());
    assert!(!user_dir.exists());

    let _ = fs::remove_dir_all(&app_data);
    let _ = fs::remove_dir_all(&res_dir);
}

#[test]
fn voice_config_preserves_existing_whisper_selection_and_defaults_fresh_install_to_tinyasr() {
    use crate::components::voice::ephemeral::voice_models_dir;
    use crate::components::voice::installer::{VoiceConfig, list_model_info, save_voice_config};

    let app_data = fresh_temp_dir("cfg-compat");
    let valid_tzf = b"TZF7\0\0\0\0tinyasr-stub-payload-1234";
    let valid_onnx: [u8; 20] = [
        0x08, 0x07, b's', b'i', b'l', b'e', b'r', b'o', b'-', b'v', b'a', b'd', b'-', b's', b't',
        b'u', b'b', 0, 0, 0,
    ];

    // Install both TinyASR and whisper SmallQ5_1.
    let tiny_dir = voice_tinyasr_dir(&app_data);
    fs::create_dir_all(&tiny_dir).unwrap();
    fs::write(tiny_dir.join(TINYASR_ES_ASR_SPEC.extracted_name), valid_tzf).unwrap();
    fs::write(tiny_dir.join(TINYASR_ES_VAD_SPEC.extracted_name), valid_onnx).unwrap();

    let whisper_path = voice_models_dir(&app_data).join(VoiceModelId::SmallQ5_1.spec().filename);
    let whisper_file = File::create(&whisper_path).unwrap();
    whisper_file.set_len(VoiceModelId::SmallQ5_1.spec().size_bytes).unwrap();
    drop(whisper_file);

    // Without config.json, TinyASR is prioritized.
    let (_, fresh_active) = list_model_info(&app_data, None);
    assert_eq!(fresh_active, Some(VoiceModelId::TinyAsrEs));

    // Existing config.json pointing to SmallQ5_1 is preserved.
    save_voice_config(
        &app_data,
        &VoiceConfig {
            active_model_id: Some(VoiceModelId::SmallQ5_1),
        },
    )
    .unwrap();
    let (models, preserved_active) = list_model_info(&app_data, None);
    assert_eq!(preserved_active, Some(VoiceModelId::SmallQ5_1));
    assert!(models.iter().any(|m| m.id == VoiceModelId::SmallQ5_1 && m.active));

    let _ = fs::remove_dir_all(&app_data);
}

#[test]
fn tinyasr_adapter_rejects_whisper_models_handles_empty_or_cancelled_and_cache_evict() {
    use crate::components::voice::tinyasr_adapter::{TinyAsrAdapter, TinyAsrCache};
    use std::sync::Arc;
    use std::sync::atomic::AtomicBool;

    let cache = Arc::new(TinyAsrCache::new());
    let cancel = Arc::new(AtomicBool::new(false));
    let adapter = TinyAsrAdapter::new(
        Arc::clone(&cache),
        PathBuf::from("nonexistent.tzf"),
        PathBuf::from("nonexistent.onnx"),
        Arc::clone(&cancel),
    );

    assert!(
        adapter
            .transcribe_pcm16_mono(&[100_i16; 32], VoiceModelId::SmallQ5_1, "")
            .is_err()
    );
    assert_eq!(
        adapter
            .transcribe_pcm16_mono(&[], VoiceModelId::TinyAsrEs, "")
            .unwrap(),
        ""
    );

    cancel.store(true, Ordering::Relaxed);
    assert_eq!(
        adapter
            .transcribe_pcm16_mono(&[100_i16; 64], VoiceModelId::TinyAsrEs, "")
            .unwrap(),
        ""
    );

    cache.evict();
}

struct InMemoryMockStt {
    calls: AtomicUsize,
}

impl SpeechToTextPort for InMemoryMockStt {
    fn transcribe_pcm16_mono(
        &self,
        _samples: &[i16],
        model_id: VoiceModelId,
        _prompt: &str,
    ) -> Result<String, VoiceError> {
        assert_eq!(model_id.spec().engine, VoiceEngine::TinyAsr);
        self.calls.fetch_add(1, Ordering::SeqCst);
        Ok("Control pediátrico sin fiebre.".to_owned())
    }
}

#[test]
fn in_memory_tinyasr_pipeline_handles_short_ptt_and_creates_zero_wav_files_in_tmp_dir() {
    let app_data = fresh_temp_dir("tinyasr-no-wav");
    let tmp_dir = voice_tmp_dir(&app_data);
    fs::create_dir_all(&tmp_dir).unwrap();
    let stt = InMemoryMockStt {
        calls: AtomicUsize::new(0),
    };
    let mut chunker = SpeechChunker::new(VadCompressionConfig::default());
    // ~512 ms short utterance (32 frames < 1 s), simulating push-to-talk "120/80".
    let mut pattern = Vec::new();
    pattern.extend(std::iter::repeat_n(false, 10));
    pattern.extend(std::iter::repeat_n(true, 32));
    pattern.extend(std::iter::repeat_n(false, 10));
    let mut vad = ScriptedVad { pattern, cursor: 0 };
    let silent = [0_i16; FRAME_SAMPLES];
    let voiced = [900_i16; FRAME_SAMPLES];

    for i in 0..52usize {
        let frame = if (10..42).contains(&i) { &voiced } else { &silent };
        assert!(chunker.push_frame(frame, &mut vad).is_none());
    }
    let flushed = chunker
        .flush_remaining()
        .expect("short <1s push-to-talk utterance must flush cleanly");
    let text = stt
        .transcribe_pcm16_mono(&flushed.samples, VoiceModelId::TinyAsrEs, CLINICAL_SPANISH_PROMPT)
        .unwrap();
    assert!(!text.is_empty());
    assert_eq!(stt.calls.load(Ordering::SeqCst), 1);
    assert_eq!(count_entries(&tmp_dir), 0, "TinyASR path must create zero temp WAV files");
    let _ = fs::remove_dir_all(&app_data);
}

#[test]
fn voice_model_catalog_uses_plain_non_technical_labels_and_descriptions() {
    let labels: Vec<&str> = VOICE_MODEL_CATALOG.iter().map(|s| s.label).collect();
    assert_eq!(labels, vec!["Pequeño", "Estándar", "Preciso"]);

    for spec in VOICE_MODEL_CATALOG {
        let combined = format!("{} {}", spec.label, spec.description).to_ascii_lowercase();
        for forbidden in ["rust", "tinyasr", "whisper", "ggml", "sha-256", "llm"] {
            assert!(
                !combined.contains(forbidden),
                "catalog copy for {:?} must not contain technical term {forbidden:?}: {combined}",
                spec.id
            );
        }
    }
}
