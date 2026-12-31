import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const read = (rel) => readFileSync(path.join(ROOT, rel), "utf8");

test("T25: ACL simétrica para voice_* y cero permisos shell:* en capabilities/default.json", () => {
  const libRs = read("src-tauri/src/lib.rs");
  const buildRs = read("src-tauri/build.rs");
  const caps = read("src-tauri/capabilities/default.json");

  assert.doesNotMatch(caps, /"shell:/, "capabilities/default.json no debe exponer shell:* al WebView");
  assert.doesNotMatch(caps, /shell:allow/, "capabilities/default.json no debe incluir shell:allow*");
  assert.match(caps, /"core:event:allow-listen"/, "capabilities/default.json debe permitir listen de eventos");
  assert.match(caps, /"core:event:allow-unlisten"/, "capabilities/default.json debe permitir unlisten de eventos");
  assert.doesNotMatch(caps, /"core:event:allow-emit"/, "capabilities/default.json no debe exponer core:event:allow-emit");

  const voiceCommands = [
    ["voice_get_status", "allow-voice-get-status"],
    ["voice_install_model", "allow-voice-install-model"],
    ["voice_select_model", "allow-voice-select-model"],
    ["voice_remove_model", "allow-voice-remove-model"],
    ["voice_start_session", "allow-voice-start-session"],
    ["voice_pause_session", "allow-voice-pause-session"],
    ["voice_resume_session", "allow-voice-resume-session"],
    ["voice_extend_session", "allow-voice-extend-session"],
    ["voice_stop_session", "allow-voice-stop-session"],
  ];

  for (const [cmd, perm] of voiceCommands) {
    assert.match(libRs, new RegExp(`components::voice::ipc::${cmd}\\b`), `Falta ${cmd} en lib.rs`);
    assert.match(buildRs, new RegExp(`"${cmd}"`), `Falta ${cmd} en build.rs`);
    assert.match(caps, new RegExp(`"${perm}"`), `Falta ${perm} en capabilities/default.json`);
  }

  const tauriConf = read("src-tauri/tauri.conf.json");
  assert.doesNotMatch(
    tauriConf,
    /"externalBin"/,
    "tauri.conf.json base no debe exigir externalBin para no romper cargo test --locked",
  );
  const bundleConf = JSON.parse(read("src-tauri/tauri.bundle.whisper.conf.json"));
  assert.deepEqual(bundleConf.bundle.externalBin, ["binaries/whisper-cli"]);
  assert.equal(bundleConf.bundle.resources["binaries/*.dll"], "");

  const ipcRs = read("src-tauri/src/components/voice/ipc.rs");
  assert.doesNotMatch(
    ipcRs,
    /if let Ok\(view\) = records\.read/,
    "authorize_voice_scope_conn debe fallar cerrado cuando records.read falla",
  );
  assert.match(ipcRs, /let view = records\s*\.read\(Section::Encounters, encounter_id\)\s*\.map_err/);
});

test("T25: componentes de voz no usan fetch(), setInterval(), style={{}} ni colores puros", () => {
  const voiceFiles = [
    "src/shared/api/voice.ts",
    "src/features/voice/VoiceSetupModal.tsx",
    "src/features/voice/VoiceDictationButton.tsx",
    "src/features/voice/ConsultationCaptureBar.tsx",
  ];
  for (const rel of voiceFiles) {
    const src = read(rel);
    assert.doesNotMatch(src, /\bfetch\s*\(/, `fetch() prohibido en ${rel}`);
    assert.doesNotMatch(src, /\bsetInterval\s*\(/, `setInterval() prohibido en ${rel}`);
    assert.doesNotMatch(src, /style=\{\{/, `style={{}} prohibido en ${rel}`);
    assert.doesNotMatch(src, /#fff\b|#ffffff\b/i, `blanco puro prohibido en ${rel}`);
  }
});

test("T26: «Modo consulta» extensible (60 min + +15 min hasta 180 min), AI-O04, AI-O05 y D62", () => {
  const bar = read("src/features/voice/ConsultationCaptureBar.tsx");
  assert.match(bar, /Modo consulta activo/);
  assert.match(bar, /Modo consulta en pausa/);
  assert.match(bar, /60:00/);
  assert.match(bar, /\+15 min/);
  assert.match(bar, /180:00|180 min/);
  assert.match(bar, /Añadir \+15 min y continuar/);
  assert.match(bar, /Reanudar Modo consulta/);
  assert.match(bar, /5 min de silencio continuo/);
  assert.match(bar, /Recuerde informar al paciente/);
  assert.match(bar, /VOICE_CONSULTATION_CONSENT_NOTICE/);
  assert.match(bar, /silencio descartado/);
  assert.match(bar, /role="toolbar"/);
  assert.match(bar, /tabular/);
  // Live region must only wrap the status label, NOT the 1 s ticking clock or toolbar.
  assert.doesNotMatch(
    bar,
    /<div\s+className=\{`voice-live-banner[^>]*aria-live=/,
    "voice-live-banner no debe envolver cronómetro ni toolbar dentro de aria-live",
  );
  assert.match(bar, /<strong role="status" aria-live="polite">\s*\{liveStatusLabel\}\s*<\/strong>/);
  assert.match(bar, /isNearLimit && !limitReached && \(\s*<div className="notice voice-alert-row" role="status">/);

  // Integración en workspace respetando D62 (cerrada -> no captura ambiental, solo adendas) y blocker.
  const workspace = read("src/features/clinical/ClinicalConsultationWorkspace.tsx");
  assert.match(
    workspace,
    /!c\.isEncounterClosed && !c\.isEncounterInvalidated && c\.canWriteEncounters[\s\S]*?<ConsultationCaptureBar/,
  );
  assert.match(workspace, /voiceUnsavedRef\.current/);
  assert.match(workspace, /onUnsavedCaptureChange=\{setVoiceUnsaved\}/);

  const controlsCss = read("src/styles/controls.css");
  assert.match(controlsCss, /\.field > \.voice-field-head > label/);
  assert.match(controlsCss, /\.voice-dictate-btn\.is-active:not\(:disabled\)/);
  const voiceCssStart = controlsCss.indexOf("/* Voz local offline");
  const voiceControlsCss = controlsCss.slice(voiceCssStart);
  assert.doesNotMatch(voiceControlsCss, /#[0-9a-fA-F]{3,8}\b/, "sin colores hex fuera de tokens.css");
  assert.doesNotMatch(voiceControlsCss, /font-size:\s*\d+px/, "sin font-size px raw");

  const soap = read("src/features/clinical/ConsultationSoapCard.tsx");
  assert.equal((soap.match(/<VoiceFieldHeader\b/g) ?? []).length, 4);

  const addenda = read("src/features/clinical/EncounterAddendaPanel.tsx");
  assert.match(addenda, /targetKind="addendum"/);
  assert.match(addenda, /disabled=\{saving \|\| !canAddAddendum\}/);

  const visitModals = read("src/features/clinical/ClinicalVisitModals.tsx");
  assert.match(visitModals, /<VoiceFieldHeader\b/);
  assert.match(visitModals, /disabled=\{saving \|\| isClosedEncounter\}/);
  assert.ok(
    visitModals.split(/\r?\n/).length < 1000,
    "ClinicalVisitModals.tsx debe permanecer menor a 1000 líneas",
  );

  const noteModal = read("src/features/clinical/ClinicalNoteModal.tsx");
  assert.match(noteModal, /<VoiceFieldHeader\b/);

  const palette = read("src/features/search/CommandPalette.tsx");
  assert.match(palette, /targetKind="command_palette"/);
  assert.match(palette, /disabled=\{!canSearch \|\| !open\}/);
});

test("T26: helpers puros de voz (reloj, inserción en cursor y aislamiento de alcance)", async () => {
  const voiceApi = await import("../../src/shared/api/voice.ts");

  assert.equal(voiceApi.formatVoiceClock(0), "00:00");
  assert.equal(voiceApi.formatVoiceClock(754), "12:34");
  assert.equal(voiceApi.formatVoiceClock(3600), "60:00");
  assert.equal(voiceApi.formatVoiceClock(4500), "75:00");
  assert.equal(voiceApi.formatVoiceClock(10800), "180:00");

  // Inserción al final y en medio sin sobrescribir texto existente (A02).
  assert.deepEqual(
    voiceApi.insertTextAtCursor("Paciente febril", "con tos seca", 15, 15),
    { value: "Paciente febril con tos seca", caret: 28 },
  );
  assert.deepEqual(
    voiceApi.insertTextAtCursor("TA mmHg", "120/80", 3, 3),
    { value: "TA 120/80 mmHg", caret: 9 },
  );
  assert.deepEqual(
    voiceApi.insertTextAtCursor("Hola mundo", "   ", 4, 4),
    { value: "Hola mundo", caret: 4 },
  );

  const baseScope = {
    accountId: "acc-1",
    patientId: "pat-1",
    encounterId: "enc-1",
    targetId: "consultation-mode",
    targetKind: "consultation",
  };
  assert.equal(voiceApi.isVoiceEventForScope(baseScope, baseScope), true);
  assert.equal(
    voiceApi.isVoiceEventForScope({ ...baseScope, patientId: "pat-2" }, baseScope),
    false,
  );
  assert.equal(
    voiceApi.isVoiceEventForScope({ ...baseScope, accountId: "acc-2" }, baseScope),
    false,
  );
  assert.equal(
    voiceApi.isVoiceEventForScope({ ...baseScope, encounterId: "enc-2" }, baseScope),
    false,
  );
  assert.equal(
    voiceApi.isVoiceEventForScope({ ...baseScope, targetId: "soap-hpi" }, baseScope),
    false,
  );

  // insertTextAtCursorWithLimit respeta maxLength y señala truncated.
  assert.deepEqual(
    voiceApi.insertTextAtCursorWithLimit("Hola", "mundo", 4, 4, 20),
    { value: "Hola mundo", caret: 10, truncated: false },
  );
  assert.deepEqual(
    voiceApi.insertTextAtCursorWithLimit("Hola", "mundo cruel", 4, 4, 10),
    { value: "Hola mundo", caret: 10, truncated: true },
  );
  assert.deepEqual(
    voiceApi.insertTextAtCursorWithLimit("TA mmHg", "120/80 extra", 3, 3, 14),
    { value: "TA 120/80 mmHg", caret: 9, truncated: true },
  );
  assert.deepEqual(
    voiceApi.insertTextAtCursorWithLimit("12345", "abc", 5, 5, 5),
    { value: "12345", caret: 5, truncated: true },
  );
  // Sin partir pares subrogados UTF-16 y sin recortar texto previo ante snippet vacío.
  assert.deepEqual(
    voiceApi.insertTextAtCursorWithLimit("123456", "   ", 6, 6, 5),
    { value: "123456", caret: 6, truncated: false },
  );
  assert.deepEqual(
    voiceApi.insertTextAtCursorWithLimit("A", "😀", 1, 1, 3),
    { value: "A", caret: 1, truncated: true },
  );
  assert.deepEqual(
    voiceApi.insertTextAtCursorWithLimit("AB", "x😀", 2, 2, 5),
    { value: "AB x", caret: 4, truncated: true },
  );
});

test("T25–T26: regresiones de auditoría exhaustiva C05", () => {
  const visitModals = read("src/features/clinical/ClinicalVisitModals.tsx");
  assert.equal(
    (visitModals.match(/disabled=\{saving \|\| isClosedEncounter \|\| isInvalidatedEncounter \|\| !open\}/g) ?? []).length,
    5,
    "Los 5 VoiceFieldHeader de ClinicalEncounterModal deben deshabilitarse cuando !open, cerrada o anulada",
  );

  const noteModal = read("src/features/clinical/ClinicalNoteModal.tsx");
  assert.match(noteModal, /isLinkedEncounterLocked/);
  assert.match(noteModal, /recordStatus === "entered-in-error"/);
  assert.match(noteModal, /disabled=\{saving \|\| isLinkedEncounterLocked \|\| !open\}/);

  const gpModal = read("src/features/clinical/ClinicalGeneralConsultationModal.tsx");
  assert.match(
    gpModal,
    /<ConsultationSoapCard\s+patientId=\{patientId\}\s+encounterId=\{c\.activeEncounterId\}/,
    "ClinicalGeneralConsultationModal debe pasar patientId y encounterId a ConsultationSoapCard",
  );
  assert.match(gpModal, /disabled=\{!open \|\| stepIndex !== 0 \|\| !c\.canWriteEncounters \|\| c\.saving\}/);

  const workspace = read("src/features/clinical/ClinicalConsultationWorkspace.tsx");
  assert.match(
    workspace,
    /return \(c\.dirtyRef\.current && !c\.savedExitRef\.current\) \|\| voiceUnsavedRef\.current;/,
    "useBlocker no debe omitir voiceUnsaved por savedExitRef",
  );
  assert.match(
    workspace,
    /if \(!\(\(c\.dirty \|\| c\.docsDirty\) && !c\.savedExitRef\.current\) && !voiceUnsaved\) return;/,
    "beforeunload tampoco debe omitir voiceUnsaved por savedExitRef",
  );
  assert.match(workspace, /disabled=\{c\.saving \|\| c\.dirty \|\| c\.docsDirty \|\| voiceUnsaved\}/);
  assert.match(workspace, /insertTextAtCursorWithLimit\(c\.hpi, text, null, null, 4000\)/);

  const bar = read("src/features/voice/ConsultationCaptureBar.tsx");
  assert.match(bar, /lastInsertedPayload/);
  assert.match(bar, /if \(!truncated\)/);
  assert.match(bar, /Limpiar borrador/);
  assert.match(bar, /\{setupOpen && \(\s*<VoiceSetupModal/);

  const dictateBtn = read("src/features/voice/VoiceDictationButton.tsx");
  assert.match(dictateBtn, /ke\.isComposing/);
  assert.match(dictateBtn, /ke\.repeat/);
  assert.match(dictateBtn, /insertTextAtCursorWithLimit/);
  assert.match(dictateBtn, /\{setupOpen && \(\s*<VoiceSetupModal/);

  const setupModal = read("src/features/voice/VoiceSetupModal.tsx");
  assert.match(setupModal, /openRef\.current/);
  assert.match(setupModal, /onReadyRef\.current/);
  assert.match(setupModal, /busyModelRef\.current/);
  assert.match(setupModal, /evt\.phase === "ready"/);
  assert.match(setupModal, /status\?\.installing/);

  const voiceApi = read("src/shared/api/voice.ts");
  assert.match(voiceApi, /subscribeAccountChanges/);
  assert.match(voiceApi, /cacheEpoch/);
  assert.match(voiceApi, /clipUtf16Safe/);

  const installerRs = read("src-tauri/src/components/voice/installer.rs");
  assert.match(installerRs, /\.read_timeout\(READ_TIMEOUT\)/);
  assert.doesNotMatch(installerRs, /\.timeout\(DOWNLOAD_TIMEOUT\)/);
  assert.match(installerRs, /has_required_local_whisper_files/);

  const managerRs = read("src-tauri/src/components/voice/manager.rs");
  assert.match(managerRs, /chunk_tx\.try_send\(pending_chunk\)/);
  assert.match(managerRs, /drop\(chunk_tx\);\s*if let Some\(msg\) = pending_device_error/);
  assert.match(managerRs, /drop\(finish_guard\);\s*emit_idle_if_no_session\(app_target, state_target\);/);
  assert.match(managerRs, /purge_temp_preserving_active_download/);

  const ephemeralRs = read("src-tauri/src/components/voice/ephemeral.rs");
  assert.match(ephemeralRs, /purge_ephemeral_voice_dir_with_options/);

  const specDoc = read("docs/specifications/voice-and-ai-assistant.md");
  assert.match(specDoc, /resources:\s*\{\s*"binaries\/\*\.dll":\s*""\s*\}/);
});

test("T26b: TinyASR como motor primario / de fábrica y whisper.cpp como alternativa opcional", async () => {
  const rootCargoToml = read("Cargo.toml");
  assert.match(rootCargoToml, /\[profile\.dev\.package\.tinyasr\][\s\S]*?opt-level\s*=\s*3/);
  assert.match(rootCargoToml, /\[profile\.dev\.package\.earshot\][\s\S]*?opt-level\s*=\s*3/);

  const cargoToml = read("src-tauri/Cargo.toml");
  assert.match(cargoToml, /tinyasr\s*=\s*\{\s*git\s*=\s*"https:\/\/github\.com\/dkaraush\/tinyasr",\s*rev\s*=\s*"c2e03f26442ab2e4b9e14c3919a85eede2f86d84"/);
  assert.match(cargoToml, /flate2\s*=/);

  const tinyBundle = JSON.parse(read("src-tauri/tauri.bundle.tinyasr.conf.json"));
  assert.equal(tinyBundle.bundle.resources["resources/voice/tinyasr/*"], "voice/tinyasr/");

  const fetchScript = read("scripts/fetch-tinyasr-models.ps1");
  assert.match(fetchScript, /7f2dcfcf16abd076769291aff538afa48ae08697c1ec69b90c7b9896f28b2e20/);
  assert.match(fetchScript, /4f4fd094f7d05a852d037c5c190c91fd2c0b87047f4f788da63ad7322e7fbc13/);
  assert.match(fetchScript, /Expand-GzipBounded/);

  const adapterRs = read("src-tauri/src/components/voice/tinyasr_adapter.rs");
  assert.match(adapterRs, /Models::load_file/);
  assert.match(adapterRs, /set_threads/);
  assert.match(adapterRs, /audio_f32\.fill\(0\.0\)/);
  assert.match(adapterRs, /DEFAULT_BEAM/);
  assert.match(adapterRs, /set_context/);
  assert.match(adapterRs, /fn warm_up\(/);
  assert.doesNotMatch(adapterRs, /EphemeralWavGuard/, "TinyAsrAdapter no debe escribir archivos WAV temporales");

  const managerRs = read("src-tauri/src/components/voice/manager.rs");
  assert.match(managerRs, /stt\.warm_up\(\);/);
  assert.match(managerRs, /system_ram_gb:\s*detect_system_ram_gb\(\)/);
  assert.match(
    managerRs,
    /session\.stop_flag\.store\(true, Ordering::Relaxed\);\s*if let Some\(capture\) = session\.capture\.take\(\)/,
    "stop_session debe activar stop_flag antes de capture.stop()",
  );

  const voiceTs = read("src/shared/api/voice.ts");
  assert.match(voiceTs, /export type VoiceEngine = "tiny_asr" \| "whisper_cpp";/);
  assert.match(voiceTs, /"tinyasr_es"/);
  assert.match(voiceTs, /bundled:\s*boolean/);
  assert.match(voiceTs, /activeEngine:\s*VoiceEngine \| null/);
  assert.match(voiceTs, /systemRamGb:\s*number \| null/);

  const voiceApi = await import("../../src/shared/api/voice.ts");
  const sampleModels = [
    { id: "tinyasr_es", recommendedRamGb: 2 },
    { id: "small_q5_1", recommendedRamGb: 4 },
    { id: "large_v3_turbo_q5_0", recommendedRamGb: 8 },
  ];
  assert.equal(voiceApi.recommendedVoiceModelId(sampleModels, null), "tinyasr_es");
  assert.equal(voiceApi.recommendedVoiceModelId(sampleModels, 2), "tinyasr_es");
  assert.equal(voiceApi.recommendedVoiceModelId(sampleModels, 4), "small_q5_1");
  assert.equal(voiceApi.recommendedVoiceModelId(sampleModels, 8), "large_v3_turbo_q5_0");
  assert.equal(voiceApi.recommendedVoiceModelId(sampleModels, 16), "large_v3_turbo_q5_0");
  assert.deepEqual(
    voiceApi.evaluateVoiceModelFit(sampleModels[0], sampleModels, null),
    { kind: "recommended", label: "Recomendado", tone: "blue" },
  );
  assert.equal(voiceApi.evaluateVoiceModelFit(sampleModels[1], sampleModels, null), null);
  assert.deepEqual(
    voiceApi.evaluateVoiceModelFit(sampleModels[0], sampleModels, 4),
    { kind: "compatible", label: "Apto para tu equipo", tone: "neutral" },
  );
  assert.deepEqual(
    voiceApi.evaluateVoiceModelFit(sampleModels[1], sampleModels, 4),
    { kind: "recommended", label: "Recomendado para tu equipo", tone: "blue" },
  );
  assert.deepEqual(
    voiceApi.evaluateVoiceModelFit(sampleModels[2], sampleModels, 4),
    { kind: "low_ram", label: "Requiere más RAM", tone: "amber" },
  );

  const setupModal = read("src/features/voice/VoiceSetupModal.tsx");
  assert.match(setupModal, /evaluateVoiceModelFit/);
  assert.match(setupModal, /Incluido/);
  assert.match(setupModal, /de descarga · RAM sugerida/);
  assert.match(setupModal, /!model\.bundled &&/);
  assert.match(setupModal, /busyModelRef\.current === null/);
  assert.match(setupModal, /showMissingWhisperSidecar/);
  assert.match(setupModal, /status\?\.activeEngine === "whisper_cpp"/);
  assert.doesNotMatch(setupModal, /\bfetch\s*\(|style=\{\{|#fff\b|#ffffff\b/i);
  assert.doesNotMatch(
    setupModal,
    /TinyASR|whisper\.cpp|whisper-cli|Rust puro|SHA-256|ggml-|\bLLM\b/,
    "VoiceSetupModal no debe mostrar jerga técnica al usuario",
  );

  const bar = read("src/features/voice/ConsultationCaptureBar.tsx");
  assert.match(bar, /Opciones de voz/);
  assert.match(bar, /disabled=\{busy \|\| isOurSession \|\| isOtherSessionActive\}/);
  assert.match(bar, /setupReturnToConsentRef/);

  const dictateBtn = read("src/features/voice/VoiceDictationButton.tsx");
  assert.match(dictateBtn, /if \(changed\) \{[\s\S]*getSharedVoiceSnapshot\(\)/);

  const accountSettings = read("src/features/settings/AccountSettingsPage.tsx");
  assert.match(accountSettings, /Voz local offline/);
  assert.match(accountSettings, /Configurar voz local/);
  assert.match(accountSettings, /subscribeVoiceDownloadProgress/);
  assert.match(accountSettings, /<VoiceSetupModal/);
  assert.doesNotMatch(accountSettings, /\bfetch\s*\(|style=\{\{|#fff\b|#ffffff\b/i);
  assert.doesNotMatch(
    accountSettings,
    /TinyASR|whisper\.cpp|whisper-cli|Rust puro|SHA-256|ggml-|\bLLM\b/,
    "AccountSettingsPage no debe mostrar jerga técnica de voz al usuario",
  );
  assert.ok(
    accountSettings.split(/\r?\n/).length < 1000,
    "AccountSettingsPage.tsx debe permanecer menor a 1000 líneas",
  );
});
