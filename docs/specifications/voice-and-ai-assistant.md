# Especificación Funcional y Arquitectónica: Voz Local (`TinyASR` + `whisper.cpp`) y Asistente de IA Híbrido

**Versión:** 0.5
**Fecha:** 2026-12-30
**Estado:** Fases 5 (`T25`, `T26`, `T26b`) y 6 (`T27`–`T30`) autorizadas el `2026-12-30` tras cerrar `AI-O01`–`AI-O07`.
**Documentos relacionados:** [Plan Maestro de Desarrollo](../master-plan.md) · [SRS](../srs.md) · [Plan Maestro de Diseño](../design-master-plan.md) · [Registro de decisiones (API)](../../../nightingale-api/docs/decisions.md) · [Plan Desktop](../../tasks/P-20261227-02-ux-automation-ai-desktop/plan.md) · [Plan API](../../../nightingale-api/tasks/P-20261227-02-ux-automation-ai-api/plan.md)

---

## 1. Propósito y Alcance

Reducir la sobrecarga cognitiva y el tiempo de escritura (*pajama time*) del profesional médico y su equipo mediante:
1. **Captura por voz 100% local y offline** (incluida sin costo adicional en el escritorio) detrás de `SpeechToTextPort`, con **`TinyASR` (`dkaraush/tinyasr`)** planificado como motor primario / de fábrica (`34,138,702` B / ~`32.56 MiB` comprimido, in-process en Rust, 0 `.wav` en disco) y **`whisper.cpp`** como alternativa opcional para vocabulario médico denso.
2. **Asistencia inteligente estructuradora y operativa** mediante un agente capaz de resumir antecedentes, estructurar notas dictadas/escuchadas en borradores revisables y asistir en comandos administrativos/agenda.
3. **Dos vías reales de acceso a modelos LLM** (descartando planes de tarifa plana con IA incluida):
   - **Opción 1 (Tu propia IA):** conexión de suscripción existente mediante **ACP (Agent Client Protocol)** (`agy acp`, Gemini CLI, Claude Code ACP, Codex ACP), **BYOK** (API Key propia en `keyring`) o **LLM local** (Ollama / LM Studio).
   - **Opción 2 (Créditos prepago Nightingale):** recargas en USD o VES (tasa BCV) operadas sobre `nightingale-api` hacia **OpenRouter** con **Zero Data Retention (ZDR)** obligatorio.

Esta especificación respeta íntegramente los invariantes vigentes de Nightingale: arquitectura hexagonal, operación local-first en Rust/SQLite, aislamiento de `billing`/`inventory`, los 12 `ClinicalPermissions`, **A02** (el médico decide), **R17** (nunca fabricar hallazgos `normal`), **D52/D58** (confidencialidad LOPNNA) y **D62** (cierre formal de consultas con adendas inmutables).

---

## 2. Principios e Invariantes Clínicos Obligatorios

1. **Human-in-the-Loop estricto (`A02` / `D43` / `D62`):** la IA **nunca** escribe directamente en SQLite/PostgreSQL ni ejecuta mutaciones irreversibles. Toda salida estructurada o comando operativo se presenta en una **Tarjeta de Borrador Revisable** donde el usuario marca, edita y confirma explícitamente qué guardar mediante los casos de uso normales de Rust y `sync_outbox`. En atenciones con `clinicalLockStatus === "closed"` (`D62`), la IA **solo puede proponer un borrador de adenda**, nunca editar la consulta cerrada.
2. **Cero diagnósticos o prescripciones autónomas (`SRS §6.2`, `A02`):** la IA organiza lo que el médico expresó, resume hechos ya registrados o prepara borradores editables (incluyendo códigos CIE-10 únicamente cuando el médico los mencionó explícitamente); nunca emite diagnósticos médicos automáticos ni recomendaciones terapéuticas propias.
3. **Respeto absoluto a `R17`:** ningún borrador generado por voz/IA puede pre-llenar campos de examen físico en `normal` ni inventar dosis, frecuencias o mediciones no mencionadas explícitamente en la transcripción.
4. **Permisos y Confidencialidad LOPNNA (`D52` / `D58`):**
   - El agente consume **únicamente** herramientas sobre los casos de uso autorizados para la sesión y permisos vigentes del actor (un asistente sin permiso clínico jamás puede pedir resúmenes clínicos).
   - Los registros con `is_adolescent_confidential = true` y `pediatric_adolescent_assessments` quedan **excluidos por defecto** de cualquier contexto enviado a LLMs externos.
5. **Privacidad y Minimización de PII:**
   - Todo audio se procesa en memoria/archivo temporal local y **se elimina inmediatamente** al completar la transcripción. Nunca se persiste audio en SQLite ni se sincroniza.
   - Antes de enviar contexto clínico a un LLM en la nube (ACP externo o OpenRouter), la capa Rust aplica **seudonimización en dos capas**: elimina identificadores directos de los campos estructurados (nombre completo, cédula, teléfono, correo y dirección; conserva edad, sexo al nacer, alergias y texto clínico pertinente bajo alias `PACIENTE_ACTUAL`) **y** ejecuta un scrubbing *best-effort* en narrativa libre (reemplazo de coincidencias conocidas del paciente/contactos y patrones básicos de CI/teléfono/email). Dado que el texto libre puede contener referencias indirectas no estructuradas, se advierte honestamente su naturaleza *best-effort*.
   - En OpenRouter se exige en cada petición `provider: { "data_collection": "deny", "zdr": true, "allow_fallbacks": false }` más enforcement **ZDR-only** a nivel de cuenta/guardrail (excluyendo *Safety Retention*). `nightingale-api` **jamás** registra prompts clínicos, transcripciones ni respuestas del modelo en logs, métricas o auditoría.

---

## 3. Capa de Voz Local (`SpeechToTextPort`: `TinyASR` primario + `whisper.cpp` alternativo)

### 3.1 Captura Nativa, Arquitectura Dual, Empaquetado y Modelos
- **Puerto hexagonal y captura nativa:** `SpeechToTextPort` en `src-tauri/src/components/voice/` con captura de micrófono **nativa en Rust** (`cpal 0.18.2`, PCM 16 kHz mono, remuestreo puro en Rust) para evitar pasar buffers grandes por IPC del WebView, diferencias de códecs o gestión frágil de permisos en WebView2.
- **Motor primario / de fábrica (`TinyAsrAdapter`, `T26b`):** crate Rust puro **`tinyasr = { git = "https://github.com/dkaraush/tinyasr", rev = "c2e03f26442ab2e4b9e14c3919a85eede2f86d84" }`** (`dkaraush/tinyasr`, `edition = "2024"`, 0 dependencias externas, mayormente Rust seguro con `unsafe` acotado en `par.rs` y kernels SIMD; fijado a ese commit exacto por compatibilidad técnica con `ContextGraph`/`set_context`, `Models::load_file` y el formato v10 de los modelos actuales). Se ejecuta **in-process 100% en memoria RAM** (`Arc<tinyasr::Models>` cacheado, `Models::set_threads((available_parallelism / 2).clamp(1, 4))`, `audio_f32.fill(0.0)` antes de liberar como higiene PHI, **0 archivos `.wav` temporales en disco**, sin sidecar C++ ni `tauri-plugin-shell`). Usa `Transcription::new(&models, "es", tinyasr::DEFAULT_BEAM)` con `set_context` clínico inicial. Paquete español oficial `TelegramMessenger/TinyASR` (`34,138,702` B / ~`32.56 MiB` comprimido):
  - `en-es-it-pt.tzf.gz`: `32,201,841` B, SHA-256 `7f2dcfcf16abd076769291aff538afa48ae08697c1ec69b90c7b9896f28b2e20`.
  - `silero_vad.onnx.gz`: `1,936,861` B, SHA-256 `4f4fd094f7d05a852d037c5c190c91fd2c0b87047f4f788da63ad7322e7fbc13`.
  - Descompresión segura con `flate2` (ya presente en `Cargo.lock`) en staging atómico, separando la verificación SHA-256/tamaño de los `.gz` descargados de la validación en disco de los archivos descomprimidos (`en-es-it-pt.tzf` y `silero_vad.onnx`), con topes anti-bomba de descompresión (`128 MiB` para `.tzf`, `16 MiB` para `.onnx`) y validación de carga antes del swap. Resolución híbrida: (1) recursos empaquetados de fábrica en `resource_dir/voice/tinyasr/` vía `src-tauri/tauri.bundle.tinyasr.conf.json` (`bundle.resources` mapeando `"resources/voice/tinyasr/*": "voice/tinyasr/"`) + `scripts/fetch-tinyasr-models.ps1` (sin binarios en Git); (2) descarga guiada en 1 clic verificada por SHA-256 en `app_data_dir/voice/models/tinyasr/`. `VoiceModelInfo` expone `engine: VoiceEngine` (`"tiny_asr" | "whisper_cpp"`) y `bundled: boolean` (impidiendo eliminar modelos empaquetados). Cuando TinyASR está activo, `VoiceStatusView.ready` no exige `whisper-cli`, y la UI expone acceso explícito para abrir `VoiceSetupModal` aun con `ready === true` (p. ej. botón «Motor de voz» en `ConsultationCaptureBar` y/o sección en `AccountSettingsPage`). En `build_whisper_cli_args` se exige `engine == VoiceEngine::WhisperCpp` para bloquear archivos `.tzf`.
- **Motor alternativo opcional (`WhisperSidecarAdapter`, `T25` implementado):** `whisper.cpp` vía `tauri-plugin-shell 2.6.0` (solo en Rust, **cero permisos `shell:*` en `capabilities/default.json`**), recomendado en `VoiceSetupModal` como alternativa opcional para equipos con ≥8 GB RAM que prioricen mayor vocabulario médico/farmacológico sin LLM. Para no romper `cargo test --workspace --locked` cuando el binario no está en el repo, `src-tauri/tauri.conf.json` permanece sin `externalBin` obligatorio; el empaquetado de distribución usa `src-tauri/tauri.bundle.whisper.conf.json` (`externalBin: ["binaries/whisper-cli"]`, `resources: { "binaries/*.dll": "" }`) junto a `scripts/fetch-whisper-sidecar.ps1`. En runtime, Rust resuelve `whisper-cli` en orden seguro: (1) sidecar empaquetado junto al ejecutable, (2) binario instalado en `app_data_dir/voice/bin/` descargado y verificado por SHA-256 (`whisper-bin-x64.zip` `b5907`, `9,168,428` B, SHA-256 `ecca07b277d943e9b9f4712856a144b857271a6b333104e511e1988e80db582b`, desempaquetado con `zip 9.10.1` anti Zip-Slip), o (3) variable de entorno de proceso `NIGHTINGALE_WHISPER_CLI_PATH` para pruebas/dev.
- **VAD local y compresión activa de silencio (100% offline):** detector puro en Rust (`earshot 2.1.0`, sin descargas en build ni runtime, nativo a 16 kHz / frames de 16 ms = 256 muestras) que descarta todo silencio y ruido sin voz conservando solo un breve *pre-roll* (15 frames = 240 ms) y *hangover* (18 frames = 288 ms), compacta únicamente habla útil en bloques de **~15–25 s** (máximo 30 s, nunca acumulando 60+ min en RAM ni en disco) y los transcribe en segundo plano. Con `TinyAsrAdapter` no se escribe ningún `.wav` en disco; con `WhisperSidecarAdapter` cada segmento WAV temporal se elimina inmediatamente al terminar (guard RAII + borrado ante cancelación, error, `identity_logout`, cambio de cuenta, cierre de atención `D62` y barrido de huérfanos al arranque).
- **Modelos multilingües obligatorios (español, prohibidas variantes `.en`):** solo se permiten pesos multilingües verificados con **SHA-256**, **prohibiendo explícitamente variantes solo-inglés (`*.en`)**:
  - **TinyASR Español — De fábrica / Recomendado (`tinyasr_es`, `en-es-it-pt.tzf.gz` + `silero_vad.onnx.gz`, ~32.56 MiB comprimido):** motor primario in-process en Rust (~120 MiB RAM, 0 `.wav` en disco, idioma `"es"`).
  - **`whisper.cpp` Ligero (`ggml-small-q5_1.bin`, `190,085,487` B, ~190.1 MB):** SHA-256 `ae85e4a935d7a567bd102fe55afc16bb595bdb618e11b2fc7591bc08120411bb` (`https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-small-q5_1.bin`); alternativa multilingüe (`-l es`, `--prompt` clínico en español, `-nt`, `-np`).
  - **`whisper.cpp` Preciso (`ggml-large-v3-turbo-q5_0.bin`, `574,041,195` B, ~574.0 MB):** SHA-256 `394221709cd5ad1f40c46e6031ca61bce88931e6e088c188294c6d5a55ffa7e2` (`https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-large-v3-turbo-q5_0.bin`); alternativa multilingüe recomendada en equipos con ≥8 GB RAM para terminología médica y fármacos en español.

### 3.2 Tres Modalidades de Uso
1. **Dictado directo en campo (estilo Wispr Flow):** atajo global / botón de micrófono (*push-to-talk*) en cualquier campo narrativo o en `CommandPalette` (`Ctrl+K`). Transcribe localmente e inserta texto limpio en el cursor. **No requiere LLM externo.**
2. **Captura de consulta / flujo híbrido estilo Granola / Anarlog (dentro de `ClinicalConsultationWorkspace`):**
   - **Modo dictado post-consulta (recomendado por defecto):** el médico dicta 20–40 segundos al finalizar + opcionalmente sus apuntes rápidos.
   - **«Modo consulta» (escucha ambiental incremental, opt-in por consulta, `AI-O04` / `AI-O05`):** duración base de **60 minutos (`3600 s`)**, extensión explícita en UI de **`+15 min` (`900 s`) por clic** hasta tope duro de **`180 min` (`10800 s`)**, aviso suave no bloqueante **`5 min` antes del tope**, pausa limpia al alcanzar el tope conservando la transcripción intacta (con botón «Añadir +15 min y continuar»), **VAD local** (`earshot 2.1.0`) que comprime/descarta silencio antes de armar bloques de ~15–25 s, **indicador visual persistente e inequívoco** (icono + texto + cronómetro `tabular-nums` + controles Pausar/Reanudar, `+15 min`, Detener), aviso de consentimiento del paciente (`AI-O04`), pausa automática tras **5 min (`300 s`) de silencio continuo** (`AI-O05`), y anclaje estricto a `(accountId, patientId, encounterId)`. El dictado puntual *push-to-talk* tiene tope independiente de `5 min` y pausa automática tras `30 s` de silencio continuo.
   - **Fusión híbrida (apuntes rápidos como verdad ancla + transcripción):** mientras conversa con el paciente, el médico puede anotar breves puntos sueltos (cifras, fármacos, hallazgos); al cerrar, el LLM (si está configurado) fusiona esos apuntes con la transcripción local limpia — reduciendo alucinaciones en datos críticos — para generar la **Tarjeta de Borrador Revisable** (`A02`/`R17`). Con `TinyASR` el audio vive únicamente en RAM (0 `.wav` en disco); con `whisper.cpp` cada segmento WAV temporal se destruye al instante.
3. **Comandos por voz:** dictado directo en `CommandPalette` (`Ctrl+K`) para acciones operativas o consultas permitidas (*"Agéndale control a Ana Gómez el jueves a las 3 pm"*, *"Registra peso 72 kg y tensión 130/80"*).

### 3.3 Evolución de Vocabulario Médico y Fármacos (Post-`T26b`)
Fuera del alcance inicial de `T26b`, se contemplan dos vías incrementales para mejorar la precisión de TinyASR en nombres de fármacos e instrucciones médicas en español:
1. **Biasing contextual dinámico (`ContextGraph`):** aprovechar `set_context` / `set_context_phrases` (autómata Aho-Corasick sobre tokens BPE, hasta 32 frases por sesión) alimentándolo dinámicamente con términos frecuentes de la especialidad activa o principios activos seleccionados del Vademécum local.
2. **Eventual *fine-tuning* clínico en español:** dado que los checkpoints de `TelegramMessenger/TinyASR` son públicos, evaluar más adelante un ajuste fino con audio clínico en español (acentos LATAM/venezolano, fármacos y posología) si el uso real y el *biasing* contextual no bastan para dictado directo sin LLM.

---

## 4. Capa de IA Híbrida (`AiProviderPort`)

### 4.1 Opción 1 · Tu propia IA (sin costo por Nightingale)
Pensada para médicos que ya pagan un proveedor de IA o requieren ejecución local:

1. **Conectar suscripción existente vía ACP (`Agent Client Protocol`):**
   - Nightingale Desktop actúa como **Cliente ACP** (`JSON-RPC 2.0` sobre `stdio`, implementado directamente en Rust sin dependencias externas adicionales) lanzando el adaptador oficial elegido por el médico:
     - **Google:** `agy acp` (Antigravity / Google AI Pro / Google Workspace / Gemini Enterprise) o Gemini CLI.
     - **Anthropic:** Claude Code ACP.
     - **OpenAI:** Codex ACP.
   - **Aislamiento de seguridad obligatorio (guardrail ACP):**
     - Nightingale ejecuta el subproceso en un directorio `cwd` vacío y aislado (nunca la carpeta de SQLite ni archivos del usuario).
     - El Cliente ACP de Nightingale **deniega automáticamente** cualquier solicitud `fs/*` o `terminal/*` del agente para leer/escribir archivos locales o ejecutar comandos de terminal.
     - Además, **cada adaptador CLI se lanza con sus flags/configuración estricta de solo-MCP** deshabilitando herramientas nativas de archivo y shell, dado que el subproceso se ejecuta bajo el mismo usuario del sistema operativo que Nightingale y el SO por sí solo no bloquea el acceso a `%APPDATA%` si el binario conserva herramientas locales activas.
     - En `session/new`, Nightingale inyecta únicamente su **servidor MCP interno (`stdio`)** con herramientas tipadas, seudonimizadas y acotadas a los permisos de la sesión.
     - La detección en `PATH`/rutas estándar, selección manual de binario, prueba de *handshake* ACP en vivo y guía de instalación oficial se gestionan desde *Configuración → Inteligencia Artificial* (**cero terminal** para el médico, `AI-O03`).
   - **Aviso de gobernanza (`AI-O06`):** al activar cualquier adaptador ACP se exige confirmar explícitamente el consentimiento de retención y aislamiento bajo el usuario del SO, y la UI muestra un indicador persistente por modo (**Local**, **Zero Data Retention**, **Externo**).
2. **BYOK (API Key propia):** ingreso de API key propia (Gemini API de pago, OpenAI, Anthropic u OpenRouter) almacenada de forma segura en el `keyring` del sistema operativo (ya presente en `Cargo.toml`). Se advierte explícitamente no usar claves de tiers gratuitos que entrenen con los datos.
3. **LLM Local (Ollama / LM Studio):** conexión por `http://localhost` para consultorios que exijan 100% procesamiento local offline (modelos abiertos compatibles como Qwen, Llama, Gemma/MedGemma).

### 4.2 Opción 2 · Créditos Prepago Nightingale (vía OpenRouter ZDR)
Pensada para médicos en Venezuela/LATAM que desean **cero configuración** y pago local:
- **Infraestructura:** componente `ai_credits` en `nightingale-api` actuando como **proxy stateless** hacia OpenRouter con enrutamiento **Zero Data Retention estricto** en cada petición (`provider: { "data_collection": "deny", "zdr": true, "allow_fallbacks": false }`) más enforcement ZDR-only a nivel de cuenta/guardrail en OpenRouter (excluyendo *Safety Retention*).
- **Gestión comercial, reservas y recargas:**
  - Ledger inmutable en **micro-USD** (`1 USD = 1_000_000 micro_usd`) con saldo prepago 100% gastable (ej. \$20 cargados = \$20 visibles), reserva atómica previa *worst-case* (`SELECT ... FOR UPDATE`, estado `pending` con `expires_at` para TTL/reconciliación automática ante caídas en vuelo) y liquidación exacta al recibir el consumo real de tokens, registrando `model_slug`, `provider_preference`, `task_kind`, `provider_cost_micro_usd` (costo real de OpenRouter), `billed_micro_usd` (débito al saldo del usuario) y `margin_micro_usd = billed_micro_usd - provider_cost_micro_usd`.
  - **Sin cuotas ni topes de gasto por rol** (`AI-O07` cerrada el `2026-12-30`): el uso de IA corre directamente sobre el saldo de la cuenta médica, manteniendo siempre los permisos clínicos vigentes y `D52` al armar contexto.
  - Recargas prepago en **USD o VES a tasa BCV vigente** con **+20% de spread cambiario VES configurable** (`API_AI_CREDITS_VES_SPREAD_BPS = 2000`) para cubrir el costo real de compra de USD, y margen operativo extra configurable sobre consumo de tokens (**+20%**, `API_AI_CREDITS_MARKUP_BPS = 2000`), reutilizando el flujo probado de reporte y verificación manual de `subscriptions` (`D15`, `D22`, `D24`).
- **UX transparente sin jerga de modelos (Ley de Hick, `AI-O02` cerrada el `2026-12-30`):**
  - El médico solo elige la **familia de proveedor** (**OpenAI**, **Google** o **DeepSeek**), sin exponer slugs ni nombres técnicos de modelos. `nightingale-api` enruta de forma configurable en servidor `(provider_preference, task_kind)` hacia slugs fijos con `zdr: true` verificado (sin aliases `~*-latest` que reportan `zdr=0`; MedGemma 2 no existe en OpenRouter y queda disponible solo vía Opción 1 local/Ollama):
    - **OpenAI:** `fast` → `openai/gpt-6-luna` (\$0.10/\$0.50 por 1M) · `deep` → `openai/gpt-6-luna-pro` (\$0.10/\$0.50 por 1M).
    - **Google:** `fast` → `google/gemma-4-31b-it` (\$0.06/\$0.10 por 1M) · `deep` → `google/gemini-helium` (\$1.50/\$7.50 por 1M).
    - **DeepSeek:** `fast` → `deepseek/deepseek-v4.1-flash` (\$0.05/\$0.24 por 1M) · `deep` → `deepseek/deepseek-v4.1-flash-1214` (\$0.15/\$0.60 por 1M).
  - Saldo visible en formato comprensible: **saldo en USD + estimado de consultas disponibles** (ej. `\$4.80 · ~350 consultas`).

### 4.3 Opción 3 · Plan Tarifa Plana con IA Incluida (Descartada)
Se **descarta** incluir cuotas ilimitadas o fijas de IA dentro de los planes comerciales actuales (`D21`: \$18/mes independiente, \$24/mes consultorio pequeño):
- Rompería el principio `SU-D08` (todas las capacidades iguales entre planes salvo asientos) y generaría riesgo de margen negativo ante uso intensivo.
- Por decisión del usuario (2026-12-27, cierra `AI-O01`), **no habrá micro-bono único de bienvenida**: el acceso a Créditos IA requiere recarga prepago o el uso de la Opción 1 (ACP/BYOK/Local) + voz local gratuita (`TinyASR` primario / `whisper.cpp` alternativo).

---

## 5. Tarjeta de Borrador Revisable (Salida Única del Agente)

Toda invocación estructuradora (notas estilo Granola o comando de voz compuesto, integrada en `ClinicalConsultationWorkspace`, `ClinicalVisitModals` y `CommandPalette`) devuelve una tarjeta unificada con casillas seleccionables:
- `[✓]` **Atención clínica** (Motivo, HPI, Hallazgos, Valoración e Indicaciones editables; si la atención ya está `closed` por `D62`, solo se ofrece borrador de **adenda** inmutable).
- `[✓]` **Mediciones detectadas** (solo valores mencionados explícitamente, en lote `R17`).
- `[ ]` **Diagnósticos CIE-10 mencionados por el médico** (extracción editable únicamente de lo dictado, jamás diagnóstico autónomo `A02`).
- `[ ]` **Borrador de récipe / orden diagnóstica** (siempre en `draft`, jamás emitido automáticamente).
- `[ ]` **Borrador de cita de control** (prellenado editable en Agenda, jamás reservado sin confirmación).

Al pulsar **«Aplicar seleccionados»**, Rust valida permisos y ejecuta los casos de uso correspondientes en SQLite / `sync_outbox`.

---

## 6. Decisiones Abiertas (`AI-O01` – `AI-O07`)

| ID | Decisión pendiente | Opciones / Criterio |
|---|---|---|
| `AI-O01` | **Cerrada (2026-12-27):** sin micro-bono de bienvenida | Decidido por el usuario: **no** habrá micro-bono único de bienvenida en Créditos IA. |
| `AI-O02` | **Cerrada (2026-12-30):** selector transparente, catálogo ZDR, spread VES y margen | Selector visible solo por proveedor (**OpenAI**, **Google**, **DeepSeek**). Enrutamiento configurable en servidor `(provider_preference, task_kind)` a slugs fijos ZDR (`openai`: `gpt-6-luna` / `gpt-6-luna-pro`; `google`: `gemma-4-31b-it` / `gemini-helium`; `deepseek`: `deepseek-v4.1-flash` / `deepseek-v4.1-flash-1214`; sin aliases `~*-latest`; MedGemma 2 solo vía Ollama/local). Saldo 100% gastable con trazabilidad exacta (`provider_cost_micro_usd`, `billed_micro_usd`, `margin_micro_usd`), **+20% spread VES sobre BCV** (`API_AI_CREDITS_VES_SPREAD_BPS = 2000`) y **+20% margen operativo extra** (`API_AI_CREDITS_MARKUP_BPS = 2000`). |
| `AI-O03` | **Cerrada (2026-12-30):** detección local de adaptadores ACP | Detección local en `PATH` y rutas estándar del sistema + selector manual de ruta de binario en UI + verificación en vivo del *handshake* ACP `initialize` + enlace a documentación oficial de instalación (sin CDN propio en v1; extensible luego a manifiesto remoto firmado Ed25519 + SHA-256). Quien prefiera cero instalación cuenta con **Créditos Nightingale (OpenRouter ZDR)** y **BYOK**. |
| `AI-O04` | **Cerrada (2026-12-30):** texto de aviso de consentimiento en «Modo consulta» | Al activar: *«Modo consulta (transcripción local): informe al paciente antes de iniciar la escucha. El audio se procesa únicamente en este equipo y cada segmento se elimina al instante tras transcribirse.»* Indicador persistente: *«Modo consulta activo · MM:SS / MM:SS · Audio local efímero · Recuerde informar al paciente»* (icono + texto + cronómetro `tabular-nums`, nunca solo color). |
| `AI-O05` | **Cerrada (2026-12-30):** duración extensible, compresión VAD y pausa por silencio | «Modo consulta»: **60 min (`3600 s`) base**, botón explícito **`+15 min` (`900 s`) por clic**, aviso suave a **`-5 min` (`300 s`)**, tope duro de **`180 min` (`10800 s`)**, y pausa automática tras **`5 min` (`300 s`) de silencio continuo** (los silencios normales son descartados/comprimidos por `earshot 2.1.0` con 0 invocaciones al motor de transcripción). Dictado *push-to-talk*: tope **`5 min` (`300 s`)** y pausa automática a **`30 s`** de silencio continuo. |
| `AI-O06` | **Cerrada (2026-12-30):** consentimiento ACP y badge de privacidad | Confirmación explícita obligatoria al activar ACP con texto: *«Conexión con agente externo (ACP): Nightingale seudonimiza los campos estructurados del paciente, aplica redacción best-effort sobre texto libre y excluye registros confidenciales LOPNNA por defecto. Las cuentas personales de consumo pueden estar sujetas a retención o entrenamiento según la política de su proveedor; para uso clínico sin retención se recomienda una cuenta Workspace/Enterprise con retención cero, Créditos Nightingale (OpenRouter ZDR) o un modelo local (Ollama). Aunque el adaptador corre en una carpeta aislada con herramientas de archivo y terminal desactivadas, se ejecuta bajo su mismo usuario del sistema operativo.»* Además, indicador persistente (icono + texto) diferenciando **Local (Ollama)**, **Zero Data Retention (Créditos Nightingale)** y **Externo (ACP/BYOK · sujeto a su proveedor)**. |
| `AI-O07` | **Cerrada (2026-12-30):** sin cuotas ni topes de gasto por rol | Decidido por el usuario: sin límites ni cuotas diarias/mensuales por rol; el consumo corre directamente sobre el saldo de la cuenta médica, manteniendo permisos clínicos vigentes y `D52` al armar contexto. |
