import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const read = (rel) => readFileSync(path.join(ROOT, rel), "utf8");

test("T27–T30: ACL simétrica para ai_* y cero permisos shell:* en capabilities/default.json", () => {
  const libRs = read("src-tauri/src/lib.rs");
  const buildRs = read("src-tauri/build.rs");
  const caps = read("src-tauri/capabilities/default.json");

  assert.doesNotMatch(caps, /"shell:/, "capabilities/default.json no debe exponer shell:* al WebView");
  assert.doesNotMatch(caps, /shell:allow/, "capabilities/default.json no debe incluir shell:allow*");
  assert.match(caps, /"opener:allow-open-url"/, "capabilities/default.json debe permitir opener:allow-open-url");
  assert.match(caps, /"opener:allow-default-urls"/, "capabilities/default.json debe permitir opener:allow-default-urls");
  assert.doesNotMatch(caps, /"opener:allow-open-path"/, "capabilities/default.json no debe exponer opener:allow-open-path");

  const aiCommands = [
    ["ai_get_status", "allow-ai-get-status"],
    ["ai_save_config", "allow-ai-save-config"],
    ["ai_set_byok_key", "allow-ai-set-byok-key"],
    ["ai_detect_acp_adapters", "allow-ai-detect-acp-adapters"],
    ["ai_test_acp_adapter", "allow-ai-test-acp-adapter"],
    ["ai_list_ollama_models", "allow-ai-list-ollama-models"],
    ["ai_credits_get_balance", "allow-ai-credits-get-balance"],
    ["ai_credits_list_ledger", "allow-ai-credits-list-ledger"],
    ["ai_credits_get_quote", "allow-ai-credits-get-quote"],
    ["ai_credits_submit_topup_report", "allow-ai-credits-submit-topup-report"],
    ["ai_credits_list_topup_reports", "allow-ai-credits-list-topup-reports"],
    ["ai_credits_upload_topup_evidence", "allow-ai-credits-upload-topup-evidence"],
    ["ai_credits_download_topup_evidence", "allow-ai-credits-download-topup-evidence"],
    ["ai_generate_consultation_draft", "allow-ai-generate-consultation-draft"],
    ["ai_generate_pre_visit_briefing", "allow-ai-generate-pre-visit-briefing"],
    ["ai_interpret_command", "allow-ai-interpret-command"],
  ];

  for (const [cmd, perm] of aiCommands) {
    assert.match(libRs, new RegExp(`components::ai_assistant::ipc::${cmd}\\b`), `Falta ${cmd} en lib.rs`);
    assert.match(buildRs, new RegExp(`"${cmd}"`), `Falta ${cmd} en build.rs`);
    assert.match(caps, new RegExp(`"${perm}"`), `Falta ${perm} en capabilities/default.json`);
  }
});

test("T28–T30: componentes de IA cumplen reglas de diseño, AI-O02, AI-O06, AI-O07 y D62", () => {
  const aiFiles = [
    "src/shared/api/ai.ts",
    "src/features/settings/AiSettingsPage.tsx",
    "src/features/settings/AiCreditsPanel.tsx",
    "src/features/settings/PlatformPaymentDetailsCard.tsx",
    "src/features/ai/AiDraftReviewCard.tsx",
    "src/features/ai/AiPreVisitBriefing.tsx",
    "src/features/ai/AiEncounterDraftTrigger.tsx",
    "src/features/ai/AiCommandAssistPanel.tsx",
  ];

  for (const rel of aiFiles) {
    const src = read(rel);
    assert.doesNotMatch(src, /\bfetch\s*\(/, `fetch() prohibido en ${rel}`);
    assert.doesNotMatch(src, /\bsetInterval\s*\(/, `setInterval() prohibido en ${rel}`);
    assert.doesNotMatch(src, /style=\{\{/, `style={{}} prohibido en ${rel}`);
    assert.doesNotMatch(src, /#fff\b|#ffffff\b/i, `blanco puro prohibido en ${rel}`);
  }

  // AI-O02: Never expose model slugs or technical jargon in AiCreditsPanel
  const creditsPanel = read("src/features/settings/AiCreditsPanel.tsx");
  assert.doesNotMatch(creditsPanel, /gpt-6-luna|gemma-4|gemini-helium|deepseek-v4/);
  assert.match(creditsPanel, /OpenAI/);
  assert.match(creditsPanel, /Google/);
  assert.match(creditsPanel, /DeepSeek/);
  assert.match(creditsPanel, /Privacidad protegida/);

  // AI-O06: Explicit ACP consent checkbox + privacy badge + plain non-technical UI
  const aiSettings = read("src/features/settings/AiSettingsPage.tsx");
  assert.match(aiSettings, /acpPrivacyConsentAccepted/);
  assert.match(aiSettings, /acpConsentNotice/);
  assert.match(aiSettings, /disabled=\{saving \|\| !config\.acpPrivacyConsentAccepted\}/);
  assert.match(aiSettings, /className="page-header"/);
  assert.match(aiSettings, /className="settings-panel"/);
  assert.match(aiSettings, /className="ai-mode-grid"/);
  assert.match(aiSettings, /@tauri-apps\/plugin-opener/);
  assert.match(aiSettings, /handleOpenGuide/);
  for (const src of [aiSettings, creditsPanel]) {
    const jsx = src.slice(src.indexOf("return ("));
    assert.doesNotMatch(
      jsx,
      /Zero Data Retention|TinyASR|whisper\.cpp|\bBYOK\b|AI-O02|tier gratuito|proveedor LLM|\bspread\b/,
      "La configuración de IA no debe mostrar jerga técnica al usuario",
    );
  }

  // T30: HITL checkbox review card + D62 closed-encounter addendum support
  const reviewCard = read("src/features/ai/AiDraftReviewCard.tsx");
  assert.match(reviewCard, /Human-in-the-Loop/);
  assert.match(reviewCard, /Borrador de adenda inmutable/);
  assert.match(reviewCard, /Aplicar seleccionados/);

  const workspace = read("src/features/clinical/ClinicalConsultationWorkspace.tsx");
  assert.match(workspace, /<AiPreVisitBriefing\b/);
  assert.match(workspace, /<AiDraftReviewCard\b/);
  assert.match(workspace, /Proponer adenda con IA/);

  const visitModals = read("src/features/clinical/ClinicalVisitModals.tsx");
  assert.match(visitModals, /<AiEncounterDraftTrigger\b/);
  assert.ok(visitModals.split(/\r?\n/).length < 1000, "ClinicalVisitModals.tsx debe ser < 1000 líneas");

  // No nested <Modal> in inline AI triggers/panels
  const encTrigger = read("src/features/ai/AiEncounterDraftTrigger.tsx");
  assert.doesNotMatch(encTrigger, /<Modal\b/);
  assert.match(encTrigger, /encounterOnly/);

  const cmdAssist = read("src/features/ai/AiCommandAssistPanel.tsx");
  assert.doesNotMatch(cmdAssist, /<Modal\b/);
  assert.doesNotMatch(cmdAssist, /params\.set\("hora"/);
  assert.match(cmdAssist, /params\.set\("desde"/);
  assert.match(cmdAssist, /record_vitals/);
  assert.match(cmdAssist, /recordMeasurementsBatch/);

  const palette = read("src/features/search/CommandPalette.tsx");
  assert.doesNotMatch(palette, /clinical|listAppointments|role="option"|style=\{\{/);
  assert.match(palette, /setAiAssistQuery\(null\)/);

  const patientsPage = read("src/features/patients/PatientsPage.tsx");
  assert.ok(patientsPage.split(/\r?\n/).length < 1000, "PatientsPage.tsx debe ser < 1000 líneas");
  assert.match(patientsPage, /searchParams\.get\("q"\)/);

  const captureBar = read("src/features/voice/ConsultationCaptureBar.tsx");
  assert.match(captureBar, /privacyBadgeMeta/);
  assert.match(captureBar, /onRequestAiStructure && !isConfidentialEncounter/);

  assert.doesNotMatch(creditsPanel, /creditsTaskKind/);
  assert.match(creditsPanel, /5 \* 1024 \* 1024/);
  assert.match(creditsPanel, /<h3>Recargas recientes<\/h3>/);
  assert.match(creditsPanel, /aria-pressed=/);
  assert.match(creditsPanel, /PlatformPaymentDetailsCard/);
  assert.match(creditsPanel, /MultiCurrencyEquivalents/);
  assert.match(creditsPanel, /reconcileSelectedPaymentMethod/);
  assert.match(creditsPanel, /reportOpRef/);
  assert.match(creditsPanel, /scope="col"/);
  assert.doesNotMatch(creditsPanel, /type="file"[^>]*\bhidden\b/);

  assert.match(aiSettings, /tabIndex=\{topMode ===/);
  assert.match(aiSettings, /aria-pressed=\{ownMode ===/);
  assert.match(aiSettings, /setConfirmDeleteKey\(false\)/);
  assert.match(creditsPanel, /\/\^\\d\{4\}\$\//);
  assert.match(workspace, /canUseClosedAddendumAi/);
  assert.match(reviewCard, /raw === ""/);
  assert.match(cmdAssist, /\/clinica\?seccion=measurements/);
  assert.match(cmdAssist, /intent\.reason/);

  const aiApiSrc = read("src/shared/api/ai.ts");
  assert.match(aiApiSrc, /"mm\[Hg\]"/);
  assert.match(aiApiSrc, /"Cel"/);
  assert.match(aiApiSrc, /thoracic_circumference/);
  assert.match(aiApiSrc, /anterior_fontanelle/);
});

test("T28–T30: helpers puros de IA y conversión multi-moneda", async () => {
  const aiApi = await import("../../src/shared/api/ai.ts");
  assert.equal(aiApi.formatMicroUsd(1_500_000), "$1.50");
  assert.equal(aiApi.estimateConsultationsFromMicroUsd(4_800_000), 342);
  assert.equal(aiApi.privacyBadgeMeta("local").tone, "green");
  assert.equal(aiApi.privacyBadgeMeta("zero_data_retention").tone, "green");
  assert.equal(aiApi.privacyBadgeMeta("external").tone, "amber");

  const billingPres = await import("../../src/features/billing/presentation.ts");
  assert.equal(billingPres.convertUsdToVesExact("10.00", "400.000000"), "4000.00");
  assert.equal(billingPres.convertUsdToVesExact("10.00", "4e2"), "4000.00");
  assert.equal(billingPres.convertUsdToVesExact("10.00", "400.1234567"), "4001.23");
  assert.equal(billingPres.convertUsdToEurExact("18.00", "400.000000", "450.000000"), "16.00");
  assert.equal(billingPres.convertVesToEurExact("1200.00", "450.000000"), "2.67");
  assert.equal(billingPres.convertMicroUsdToVesExact(4_000, "400.000000"), "1.60");
  assert.equal(billingPres.convertMicroUsdToVesExact(5_000, "400.000000"), "2.00");
  assert.equal(billingPres.convertMicroUsdToEurExact(18_000_000, "400.000000", "450.000000"), "16.00");
  assert.equal(billingPres.formatEur("16.00"), "€16.00");
});
