# Especificación Funcional y Arquitectónica: Voz Local (`whisper.cpp`) y Asistente de IA Híbrido

**Versión:** 0.2  
**Fecha:** 2026-12-29  
**Estado:** Propuesta para revisión (no autoriza implementación, dependencias ni migraciones).  
**Documentos relacionados:** [Plan Maestro de Desarrollo](../master-plan.md) · [SRS](../srs.md) · [Plan Maestro de Diseño](../design-master-plan.md) · [Registro de decisiones (API)](../../../nightingale-api/docs/decisions.md) · [Plan Desktop](../../tasks/P-20261227-02-ux-automation-ai-desktop/plan.md) · [Plan API](../../../nightingale-api/tasks/P-20261227-02-ux-automation-ai-api/plan.md)

---

## 1. Propósito y Alcance

Reducir la sobrecarga cognitiva y el tiempo de escritura (*pajama time*) del profesional médico y su equipo mediante:
1. **Captura por voz 100% local y offline** basada en `whisper.cpp` (incluida sin costo adicional en el escritorio).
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

## 3. Capa de Voz Local (`SpeechToTextPort` + `whisper.cpp`)

### 3.1 Captura Nativa, Empaquetado y Modelos
- **Puerto hexagonal y captura nativa:** `SpeechToTextPort` en `src-tauri/src/components/voice/` con captura de micrófono **nativa en Rust** (`cpal`, PCM/WAV 16 kHz mono) para evitar pasar buffers grandes por IPC del WebView, diferencias de códecs o gestión frágil de permisos en WebView2.
- **Empaquetado sidecar:** `WhisperSidecarAdapter` usa `tauri-plugin-shell` y `bundle.externalBin` de Tauri (el binario ligero `whisper-cli` va empaquetado en el instalador; los pesos cuantizados no inflan el instalador base).
- **Descarga *opt-in* verificada:** los pesos cuantizados (`GGUF`/`ggml`) se descargan bajo demanda desde el módulo de Voz/IA y se verifican con **SHA-256**:
  - **Perfil Ligero (`small-q5`, ~190 MB):** recomendado para equipos sin GPU dedicada o dictado rápido.
  - **Perfil Preciso (`large-v3-turbo-q5`, ~550 MB):** mayor precisión en terminología médica en español cuando el hardware lo permite.

### 3.2 Tres Modalidades de Uso
1. **Dictado directo en campo (estilo Wispr Flow):** atajo global / botón de micrófono (*push-to-talk*) en cualquier campo narrativo o en `CommandPalette` (`Ctrl+K`). Transcribe localmente e inserta texto limpio en el cursor. **No requiere LLM externo.**
2. **Captura de consulta / dictado post-consulta (estilo Granola):**
   - **Modo dictado post-consulta (recomendado por defecto):** el médico dicta 20–40 segundos al finalizar + opcionalmente sus apuntes rápidos.
   - **Modo escucha ambiental (opcional):** grabación durante la consulta con **indicador visual persistente de grabación** y recordatorio de consentimiento verbal del paciente.
   - En ambos casos, `whisper.cpp` genera texto local y destruye el audio al instante; luego el LLM (si está configurado) estructura la **Tarjeta de Borrador Revisable**.
3. **Comandos por voz:** dictado directo en `CommandPalette` (`Ctrl+K`) para acciones operativas o consultas permitidas (*"Agéndale control a Ana Gómez el jueves a las 3 pm"*, *"Registra peso 72 kg y tensión 130/80"*).

---

## 4. Capa de IA Híbrida (`AiProviderPort`)

### 4.1 Opción 1 · Tu propia IA (sin costo por Nightingale)
Pensada para médicos que ya pagan un proveedor de IA o requieren ejecución local:

1. **Conectar suscripción existente vía ACP (`Agent Client Protocol`):**
   - Nightingale Desktop actúa como **Cliente ACP** (`JSON-RPC 2.0` sobre `stdio`, crate `agent-client-protocol`) lanzando el adaptador oficial elegido por el médico:
     - **Google:** `agy acp` (Antigravity / Google AI Pro / Google Workspace / Gemini Enterprise) o Gemini CLI.
     - **Anthropic:** Claude Code ACP.
     - **OpenAI:** Codex ACP.
   - **Aislamiento de seguridad obligatorio (guardrail ACP):**
     - Nightingale ejecuta el subproceso en un directorio `cwd` vacío y aislado (nunca la carpeta de SQLite ni archivos del usuario).
     - El Cliente ACP de Nightingale **deniega automáticamente** cualquier solicitud `fs/*` o `terminal/*` del agente para leer/escribir archivos locales o ejecutar comandos de terminal.
     - Además, **cada adaptador CLI se lanza con sus flags/configuración estricta de solo-MCP** deshabilitando herramientas nativas de archivo y shell, dado que el subproceso se ejecuta bajo el mismo usuario del sistema operativo que Nightingale y el SO por sí solo no bloquea el acceso a `%APPDATA%` si el binario conserva herramientas locales activas.
     - En `session/new`, Nightingale inyecta únicamente su **servidor MCP interno (`stdio`)** con herramientas tipadas, seudonimizadas y acotadas a los permisos de la sesión.
     - La instalación y autenticación se gestionan desde una interfaz gráfica guiada en *Configuración → Inteligencia Artificial* (**cero terminal** para el médico).
   - **Aviso de gobernanza:** al conectar una cuenta personal de consumo (frente a Workspace/Enterprise o ZDR), la interfaz informará claramente las implicaciones de retención del proveedor elegido y los límites de aislamiento del subproceso en el SO (`AI-O06`).
2. **BYOK (API Key propia):** ingreso de API key propia (Gemini API de pago, OpenAI, Anthropic u OpenRouter) almacenada de forma segura en el `keyring` del sistema operativo (ya presente en `Cargo.toml`). Se advierte explícitamente no usar claves de tiers gratuitos que entrenen con los datos.
3. **LLM Local (Ollama / LM Studio):** conexión por `http://localhost` para consultorios que exijan 100% procesamiento local offline (modelos abiertos compatibles como Qwen, Llama, Gemma/MedGemma).

### 4.2 Opción 2 · Créditos Prepago Nightingale (vía OpenRouter ZDR)
Pensada para médicos en Venezuela/LATAM que desean **cero configuración** y pago local:
- **Infraestructura:** componente `ai_credits` en `nightingale-api` actuando como **proxy stateless** hacia OpenRouter con enrutamiento **Zero Data Retention estricto** en cada petición (`provider: { "data_collection": "deny", "zdr": true, "allow_fallbacks": false }`) más enforcement ZDR-only a nivel de cuenta/guardrail en OpenRouter (excluyendo *Safety Retention*).
- **Gestión comercial, reservas y recargas:**
  - Ledger inmutable en **micro-USD** (`1 USD = 1_000_000 micro_usd`) con reserva atómica previa *worst-case* (`SELECT ... FOR UPDATE`, estado `pending` con `expires_at` para TTL/reconciliación automática ante caídas en vuelo) y liquidación exacta al recibir el consumo real de tokens.
  - Gobernanza de gasto por rol configurable según cierre de `AI-O07` (`owner`-only por defecto vs. habilitación opt-in con límite para asistentes).
  - Recargas prepago en **USD o VES a tasa BCV vigente** reutilizando el flujo probado de reporte y verificación manual de `subscriptions` (`D15`, `D22`, `D24`).
- **UX sin sobrecarga cognitiva (Ley de Hick):**
  - Dos perfiles por defecto: **Rápido / Diario** (estructurar notas, vitales, comandos; costo mínimo por consulta) y **Profundo / Resúmenes** (historiales extensos), más un selector avanzado colapsado con el catálogo curado de **slugs públicos exactos de OpenRouter** (`provider/model-slug` con `zdr: true` verificado en `/api/v1/models`) a definir en `AI-O02`.
  - Saldo visible en formato comprensible: **saldo en USD + estimado de consultas disponibles** (ej. `\$4.80 · ~350 consultas`).

### 4.3 Opción 3 · Plan Tarifa Plana con IA Incluida (Descartada)
Se **descarta** incluir cuotas ilimitadas o fijas de IA dentro de los planes comerciales actuales (`D21`: \$18/mes independiente, \$24/mes consultorio pequeño):
- Rompería el principio `SU-D08` (todas las capacidades iguales entre planes salvo asientos) y generaría riesgo de margen negativo ante uso intensivo.
- Por decisión del usuario (2026-12-27, cierra `AI-O01`), **no habrá micro-bono único de bienvenida**: el acceso a Créditos IA requiere recarga prepago o el uso de la Opción 1 (ACP/BYOK/Local) + voz local gratuita (`whisper.cpp`).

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
| `AI-O02` | **Abierta (antes de `API T09` / `Desktop T29`):** catálogo ZDR exacto y margen operativo | Definir los **slugs públicos exactos de OpenRouter** (`provider/model-slug` con `zdr: true` verificado en `/api/v1/models`) para los perfiles *Rápido* y *Profundo* —en sustitución de las etiquetas informales previas— y el margen operativo transparente sobre OpenRouter. |
| `AI-O03` | Distribución y manifiesto SHA-256 de adaptadores ACP | Repositorio/CDN de manifiesto verificado para descarga guiada sin terminal de `agy acp` / adapters. |
| `AI-O04` | Texto de aviso de consentimiento en escucha ambiental | Redacción breve visible en pantalla para informar al paciente antes de activar micrófono continuo. |
| `AI-O05` | Tiempo máximo y silencio automático en grabación | Límite por sesión (ej. 30–45 min) y pausa automática ante silencio prolongado para proteger memoria. |
| `AI-O06` | Texto de advertencia de retención y aislamiento ACP | Aclarar diferencia legal/privacidad entre cuenta personal de consumo vs. Workspace/Enterprise o OpenRouter ZDR y límites del subproceso bajo el usuario del SO. |
| `AI-O07` | **Abierta (antes de `API T09` / `Desktop T29`):** política de gasto de `ai_credits` por rol | Definir si solo el `owner` puede consumir saldo prepago o si se habilita acceso opt-in para asistentes con cuota diaria/mensual configurable. |
