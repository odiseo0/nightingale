# P-20261222-01-clinical-ui-consistency: Consistencia Visual, Adaptación por Especialidad y Rediseño Anti-Burnout del Registro Clínico

**Status:** Completed (T01–T10 Done, C01–C05 Approved)
**Created:** 2026-12-22
**Updated:** 2026-12-23
**Task list:** [todo.md](todo.md)
**Related plans:** [P-20261221-01-pediatrics-ve-clinical-record-desktop](../P-20261221-01-pediatrics-ve-clinical-record-desktop/plan.md) (en checkpoint `C02`; este corte complementa ergonomía y consistencia visual), [P-20261213-02-dentistry-module-desktop](../P-20261213-02-dentistry-module-desktop/plan.md) (Completed), [P-20261214-01-pediatric-dentistry-synergy-desktop](../P-20261214-01-pediatric-dentistry-synergy-desktop/plan.md) (Completed), [P-20261221-02-registration-wizard-desktop](../P-20261221-02-registration-wizard-desktop/plan.md) (Completed)

## Overview

Unificar la consistencia visual y reducir la carga cognitiva diaria de los profesionales en los tres modos clínicos de Nightingale (**Medicina General / Base**, **Pediatría** y **Odontología**, además de la composición **Odontopediatría**):

1. **Cabecera y pestañas compartidas del paciente:** un único componente de cabecera (`PatientRecordHeader.tsx`) entre la vista clínica, la administrativa y la edición del paciente (`PatientEditorPage.tsx`), con tamaño de `h1` constante en **`var(--type-section)` (`24px` / `1.5rem`, Montserrat 600)**, badges/acciones coherentes y 2 pestañas superiores fijas priorizando **`Registro clínico`** primero y **`Datos y citas`** segundo (`/paciente/:patientId?vista=datos`). Elimina la 3.ª pestaña que desaparecía (`«Abrir historia pediátrica»`), retira el `HC-XXXXXX` y `«Ficha por completar»` de la cabecera (conservando el N° de expediente en `Datos y contacto`), comparte la tira de chips clínicos (`ClinicalSafetyStrip.tsx`) en ambas pestañas (con fecha sin hora en el chip de peso) para evitar saltos verticales, y corrige el scrollbar vertical en `.record-tabs`.
2. **Espacio de `Registro clínico` adaptado a la especialidad:** los módulos activos redefinen la vista inicial y la navegación lateral del expediente clínico (`Medicina General` → `Resumen clínico`; `Pediatría` sin `dentistry` → abre directo en `Pediatría` con 4 sub-pestañas sin duplicar `Resumen clínico` en el menú lateral; `Odontología` sin `pediatrics` → abre directo en `Odontología` promovida al grupo superior y renombrada desde `«Odontograma»`; `Odontopediatría` → abre en `Odontología` con `Pediatría` debajo en el grupo superior). Incluye la corrección de `?section=` → `?seccion=` al volver desde Plantillas clínicas.
3. **Rediseño anti-burnout de Pediatría:** sustituir el scroll vertical monolítico por 4 sub-pestañas enfocadas (**`Resumen y vitales`**, **`Crecimiento`**, **`Vacunas`**, **`Examen y desarrollo`**, más **`Adolescencia`** cuando esté activa o existan registros históricos), evaluación local-first instantánea en vitales y vacunas, mover los formularios largos de neurodesarrollo y tamizajes a `<Modal>` bajo demanda, contraer la tabla completa VPCD 0–9 años tras una divulgación `<details>` mostrando por defecto solo la etapa actual, añadir filtro rápido *Pendientes / Todas* en Vacunas, corregir la alineación vertical de íconos SVG afectada por Tailwind Preflight y los botones estirados en `.pediatric-summary`, y retirar jerga técnica expuesta (`R17`, `«Sin versión de referencia devuelta»`, `«Consulta en línea bajo permiso...»`).
4. **Gráficas clínicas legibles y local-first:** corregir los tokens CSS inexistentes (`--color-status-available-text`, `--color-status-busy-text`) que ocultaban las curvas `P50`, `P15` y `P85`; pintar de forma instantánea con `computeLocalGrowth` (con actualización en línea opcional y silenciosa sin vaciar la gráfica); mejorar la geometría SVG (`viewBox="0 0 760 320"`, franjas sombreadas `P15–P85` / `P3–P97`, etiquetas al borde derecho, eje X humano en meses/años, cm o semanas PMA, marcas Y redondeadas dentro del SVG, tooltips interactivos al hover/foco y CTA guiado si falta sexo o fecha de nacimiento); y corregir la deformación (`preserveAspectRatio="none"`) del gráfico de mediciones de Medicina General.
5. **Pulido de consistencia en Odontología y Base:** unificar el estilo de sub-pestañas en todo el expediente clínico, volver silencioso el banner de cruce sistémico cuando no existen alertas ni secciones sin permiso (destacándolo solo cuando hay hallazgos que revisar), y unificar la captura de `ClinicalDentalLabPanel` en `<Modal>` igual que Sesiones técnicas.
6. **Alta de paciente en modal tipo wizard (consideración de seguimiento):** convertir el flujo de `+ Nuevo paciente` en un `<Modal>` guiado por pasos (respetando LOPNNA `<18`, Pediatría VE *guardian-first* y el modo edición existente en `PatientEditorPage.tsx`).
7. **Impresión formal de Historia Clínica (Medicina General, Pediatría y Odontología):** vista/hoja imprimible dedicada que presente el expediente como una **Historia Clínica** formal lista para imprimir o guardar en PDF (membrete de práctica/profesional, ficha de identificación + N° de expediente + representante legal, antecedentes/alergias/condiciones, mediciones/vitales, atenciones y bloque especializado según el módulo activo), respetando `ClinicalPermissions`, excluyendo registros anulados y protegiendo notas confidenciales LOPNNA.

## Source of Truth

- [AGENTS.md](../../AGENTS.md) y [tasks/README.md](../README.md) (comprobaciones de arquitectura §§94–111).
- [DESIGN.md](../../DESIGN.md), [DESIGN-RULES.md](../../DESIGN-RULES.md) y [.agents/laws-of-ux/SKILL.md](../../.agents/laws-of-ux/SKILL.md).
- **Modern Web Guidance** (`tabs`, `accordion`, `content-first-noise-reduction`).
- [docs/specifications/specialty-clinical-modules.md](../../docs/specifications/specialty-clinical-modules.md).
- Código actual verificado: `src/features/patients/PatientRecordPage.tsx`, `src/features/clinical/ClinicalRecordHeader.tsx`, `src/features/clinical/ClinicalRecordPage.tsx`, `src/features/clinical/ClinicalOverviewPanel.tsx`, `src/features/clinical/ClinicalPediatricSection.tsx`, `src/features/clinical/ClinicalGrowthPanel.tsx`, `src/features/clinical/ClinicalPediatricVitalsPanel.tsx`, `src/features/clinical/ClinicalImmunizationSchedulePanel.tsx`, `src/features/clinical/ClinicalPediatricPhysicalExamPanel.tsx`, `src/features/clinical/ClinicalPediatricDevelopmentPanel.tsx`, `src/features/clinical/ClinicalPediatricVpcdPanel.tsx`, `src/features/clinical/ClinicalMeasurementsSection.tsx`, `src/features/clinical/ClinicalDentalSection.tsx`, `src/features/clinical/ClinicalDentalSystemicBanner.tsx`, `src/features/clinical/ClinicalDentalLabPanel.tsx`, `src/features/clinical/record-helpers.ts`, `src/features/clinical/pediatric-helpers.ts`, `src/features/clinical/visit-helpers.ts`, `src/styles/tokens.css`, `src/styles/patients.css`, `src/styles/clinical-core.css`, `src/styles/clinical-dental.css`, `src/styles/clinical-documents.css` y `tests/ui/`.

## Architecture Decisions

- **Solo capa de presentación y navegación frontend:** ningún cambio a reglas de dominio Rust, migraciones SQLite ni `docs/contracts/api-v1/`. Se reutilizan todos los comandos Tauri IPC tipados existentes (`clinical_compute_local_growth`, `clinical_get_growth`, `clinical_compute_local_pediatric_vitals`, `clinical_evaluate_local_immunization_schedule`, etc.).
- **Prioridad al `Registro clínico` desde la ficha del paciente:** la cabecera compartida (`PatientRecordHeader.tsx`, `h1` en `var(--type-section)` `24px`) muestra siempre `Registro clínico` primero y `Datos y citas` segundo (`/paciente/:patientId?vista=datos`). En `PatientRecordPage.tsx`, cuando el usuario tiene permiso de lectura clínica y no llega `?vista=datos`, se retiene el render hasta resolver `getClinicalAccess()` (sin *flash*) y se redirige a `/paciente/:patientId/clinica` sin tocar `PatientsPage.tsx` (preservando la frontera de privacidad administrativa). `PatientEditorPage.tsx` (en modo edición) y los enlaces de retorno de `ClinicalRecordPage.tsx` apuntan a `?vista=datos` para evitar rebotes.
- **Sub-pestañas unificadas siguiendo Modern Web Guidance:** estilo único de pestañas con indicador inferior por borde (`aria-selected="true"` / `aria-current="page"`), desplazamiento horizontal en una sola fila sin wrapping, y sin cambiar dimensiones/peso entre estados.
- **Carga local-first silenciosa en gráficas, vitales y vacunas:** `ClinicalGrowthPanel.tsx`, `ClinicalPediatricVitalsPanel.tsx` y `ClinicalImmunizationSchedulePanel.tsx` consultan primero el motor local (`computeLocalGrowth`, `computeLocalPediatricVitals`, `evaluateLocalImmunizationSchedule`) para evitar esperas y spinners bloqueantes (Doherty Threshold), con comprobación remota opcional sin borrar datos ni exponer mensajes técnicos de red o sincronización.
- **Leyes de UX aplicadas:** *Cognitive Load* y *Chunking* (4 sub-pestañas pediátricas y formularios en `<Modal>`), *Hick's Law* (VPCD contraído salvo la etapa actual, filtros rápidos en Vacunas), *Jakob's Law* (cabecera y pestañas predecibles al cambiar de vista), *Doherty Threshold* (gráficas OMS instantáneas desde SQLite local) y *Selective Attention* (cruce sistémico dental silencioso cuando no hay alertas).
- **Gobernanza visual estricta:** solo tema claro (`#F8FAFC`/`#FCFDFE`), `Montserrat` para títulos y `Mulish` para UI/lectura, escala `var(--type-*)` de 4 en 4, cero hex fuera de `src/styles/tokens.css :root`, cero `#fff`, solo `@phosphor-icons/react` (`14|16|18|24`, peso regular), `<Select>` compartido, `tabular-nums`, y nunca depender solo del color para significado clínico.

## Architecture Checks (`tasks/README.md` §§94–111)

- **Propietarios e interfaces públicas:**
  - `src/features/patients/` (`PatientRecordHeader.tsx` nuevo, `PatientRecordPage.tsx`): cabecera compartida y redirección opcional hacia `/clinica`. `PatientsPage.tsx` no se modifica.
  - `src/features/clinical/`: adaptación de navegación por especialidad, rediseño anti-burnout de Pediatría, gráficas OMS/INTERGROWTH-21st y Mediciones, y pulido de Odontología.
  - `src/styles/`: nuevos tokens de curvas en `tokens.css :root` y estilos consolidados en `patients.css`, `clinical-core.css`, `clinical-dental.css` y `clinical-documents.css`.
  - `tests/ui/`: actualización de guardas estructurales y cobertura de consistencia visual.
- **SQLite local, offline y recuperación:**
  - Las gráficas de crecimiento, vitales pediátricos y evaluación de vacunas renderizan instantáneamente offline a partir de SQLite local y las tablas verificadas SHA-256 ya embebidas en Rust.
  - Todas las mutaciones continúan escribiendo en `sync_outbox` y sobreviven reinicios sin cambios.
- **Propietario en nube y exclusiones:**
  - `nightingale-api` permanece como única autoridad de sincronización, contratos HTTPS, permisos vigentes y Patient Hub.
  - Cero fugas clínicas en `PatientsPage.tsx` (sin imports de `shared/api/clinical` ni llamadas `clinical_`); cero facturación o precios dentro de módulos clínicos; se preserva el default clínico `«No examinado»` en examen físico pediátrico (retirando únicamente el código interno `R17` del texto visible).
- **Pruebas de fallo y recuperación relevantes:**
  - Verificar en la UI: falta de red en gráficas OMS/vitales/vacunas (render instantáneo local sin error bloqueante), paciente sin `sexo al nacer` o sin `fecha de nacimiento` (mensaje claro con CTA directo al perfil), módulo desactivado (historial en solo lectura visible), y permisos parciales por sección (oculta pestañas/bloques denegados).
- **Contratos compartidos antes de paralelo:**
  - `T01` y `T02` fijan el componente compartido de cabecera y las reglas de navegación/especialidad antes de `T03`–`T07`.

## Dependency Order

```text
T01 (Cabecera compartida + pestañas consistentes)
  └──► T02 (Registro clínico adaptado a especialidad + navegación lateral)
         └──► C01 (Revisión de cabecera, pestañas y navegación por especialidad)
                ├──► T03 (Pediatría: 4 sub-pestañas + Resumen y vitales + íconos/botones)
                ├──► T04 (Curvas OMS/INTERGROWTH-21st local-first + tokens + SVG interactivo)
                ├──► T05 (Vacunas con filtro + Examen/Desarrollo en modales + VPCD compacto)
                └──► T06 (Mediciones Base: gráfico sin deformación y limpieza de ruido sync)
                       └──► C02 (Revisión de Pediatría anti-burnout y gráficas clínicas)
                              └──► T07 (Odontología: sub-pestañas unificadas, banner silencioso y Lab modal)
                                      └──► T08 (Pruebas UI/design-system y compuerta completa)
                                             └──► C03 (Aceptación final de consistencia visual)
                                                    └──► T09 (Modal wizard de registro de paciente nuevo)
                                                           └──► C04 (Revisión del alta en wizard modal)
                                                                  └──► T10 (Historia Clínica imprimible formal por especialidad)
                                                                         └──► C05 (Revisión visual e impresión de Historia Clínica)
```

## Task List

### Phase 1: Cabecera Compartida y Adaptación por Especialidad
- [x] T01: Extraer cabecera compartida de paciente (`PatientRecordHeader.tsx`) con `h1` constante y 2 pestañas fijas (`Registro clínico` primero, `Datos y citas` segundo)
- [x] T02: Adaptar la vista inicial y navegación lateral de `Registro clínico` según el módulo activo (`Medicina General`, `Pediatría`, `Odontología`, `Odontopediatría`)

### C01: Revisión de cabecera, pestañas y navegación por especialidad
- [x] `pnpm build`, `pnpm test:ui` y `git diff --check` en verde; `ClinicalRecordPage.tsx` `< 1000` líneas; 10 hallazgos de auditoría + pulido visual + revisión previa a Fase 2 corregidos (sin `HC-`/«Ficha por completar» en cabecera, `ClinicalSafetyStrip` compartido en ambas pestañas con peso sin hora, `birthDate` nulo simétrico, `clinicalAccessChecked` en `PatientRecordPage`, `civilToday(zone)` y `contactsReady` en `usePatientClinicalStrip`, y `.record-tabs` sin scrollbar vertical)
- [x] Verificar visualmente que el tamaño del `h1`, los badges/acciones, los chips clínicos y las 2 pestañas superiores se mantienen idénticos al cambiar entre `Registro clínico`, `Datos y citas` y `Editar datos`, sin saltos de layout ni scrollbar vertical
- [x] Revisión del usuario completada (aprobado el 2026-12-22)

### Phase 2: Rediseño Anti-Burnout de Pediatría y Gráficas Clínicas
- [x] T03: Reorganizar `ClinicalPediatricSection.tsx` en 4 sub-pestañas enfocadas (`Resumen y vitales`, `Crecimiento`, `Vacunas`, `Examen y desarrollo` + `Adolescencia` condicional) y corregir íconos SVG y botones estirados
- [x] T04: Corregir tokens rotos, cambiar `ClinicalGrowthPanel.tsx` a carga local-first instantánea y mejorar la gráfica SVG OMS/INTERGROWTH-21st (bandas sombreadas, etiquetas, eje X humano y tooltips)
- [x] T05: Añadir filtro rápido *Pendientes / Todas* en Vacunas, mover formularios de neurodesarrollo/tamizajes a `<Modal>`, contraer calendario VPCD dejando la etapa actual visible y limpiar jerga técnica (`R17`)
- [x] T06: Corregir deformación del gráfico de `ClinicalMeasurementsSection.tsx` y retirar mensajes técnicos de cobertura/sincronización en Medicina General

### C02: Revisión de Pediatría anti-burnout y gráficas clínicas
- [x] `pnpm build`, `pnpm test:ui` (`231 passed; 0 failed`) y `git diff --check` en verde; 11 hallazgos de revisión corregidos (guardas de merge local-first, `401/403` en vitales, escala SVG sin encogimiento, ticks X sin duplicados, etiquetas `P97–P3` con separación `>= 13px`, `form-actions` en vacunas, `civilToday(zone)`, reset al cambiar paciente, foco/clic SVG accesible, limpieza de CSS muerto y texto)
- [x] Verificar flujo diario pediátrico sin scroll infinito, render local instantáneo de curvas con `P3–P97` visibles y legibilidad de gráficas en Medicina General (aprobado el 2026-12-22)

### Phase 3: Pulido de Odontología y Compuerta de Verificación
- [x] T07: Unificar estilo de sub-pestañas en `ClinicalDentalSection.tsx`, silenciar el banner de cruce sistémico sin alertas y mover el formulario de `ClinicalDentalLabPanel.tsx` a `<Modal>`
- [x] T08: Actualizar y ampliar las pruebas en `tests/ui/` y pasar la compuerta completa (`pnpm build` y `pnpm test:ui`)

### C03: Aceptación final de consistencia visual
- [x] `pnpm build`, `pnpm test:ui` (`231 passed; 0 failed`) y `git diff --check` en verde; higiene `@media print` actualizada para ocultar barras de navegación y sub-pestañas
- [x] Revisión visual interactiva de los tres modos (`Medicina General`, `Pediatría`, `Odontología`) aceptada por el usuario (aprobado el 2026-12-22)

### Phase 4: Registro de Paciente Nuevo en Modal Tipo Wizard
- [x] T09: Convertir `+ Nuevo paciente` en un `<Modal>` guiado tipo wizard por pasos (preservando LOPNNA `<18`, Pediatría VE y el modo edición en `PatientEditorPage.tsx`)

### C04: Revisión del alta de paciente en modal tipo wizard
- [ ] Verificar flujo completo de registro (adulto con documento, menor con documento y menor sin documento) y aceptación del usuario

### Phase 5: Historia Clínica Formal Imprimible por Especialidad
- [ ] T10: Diseñar e implementar la vista/hoja imprimible formal de Historia Clínica para **Medicina General**, **Pediatría** y **Odontología** (incluye composición Odontopediatría), respetando `ClinicalPermissions`, excluyendo registros anulados y protegiendo confidencialidad LOPNNA

### C05: Revisión de impresión formal de Historia Clínica
- [ ] Verificar vista previa de impresión/PDF en los 3 módulos (membrete, identificación, antecedentes, vitales/gráficas, atenciones y bloque de especialidad) y aceptación del usuario

## Risks and Mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| Romper la guarda de privacidad en `PatientsPage.tsx` (`patients-directory.test.mjs`) | High | No modificar `PatientsPage.tsx`; realizar el acceso prioritario a `/clinica` solo dentro de `PatientRecordPage.tsx` cuando falte `?vista=datos` y `canReadClinical === true`. |
| Desalinear aserciones existentes en `tests/ui/` (`?seccion=pediatric`, `getGrowth`, `pediatric-growth`, `visibleChartSectionGroups`) | Medium | Conservar las llamadas IPC existentes (local-first primero + refresco remoto opcional silencioso) y actualizar las aserciones estructurales de manera explícita en `T08`. |
| Fallar la guarda de tokens CSS en `architecture-and-design-rules.test.mjs` (hex fuera de `tokens.css :root` o `font-size` en `px`) | Medium | Definir todos los nuevos colores de curvas/bandas únicamente en `src/styles/tokens.css` `:root` y usar solo `var(--type-*)`. |
| Ocultar historial al desactivar un módulo de especialidad o revocar permisos | High | Mantener visibilidad de solo lectura para registros históricos y respetar estrictamente el gating de las 12 `ClinicalPermissions`. |
| Interferencia visual con `P-20261221-01-pediatrics-ve-clinical-record-desktop` (en `C02`) | Medium | Respetar toda la funcionalidad clínica venezolana ya entregada en `T01–T07` de `P-20261221-01` (PMA, examen físico `«No examinado»`, consulta dual) y limitarse a presentación/navegación. |

## Open Questions

- Ninguna: la prioridad de pestañas (`Registro clínico` primero y adaptado a la especialidad), la distribución de 4 sub-pestañas en Pediatría con formularios en modal y el cierre de `P-20261221-02-registration-wizard-desktop` fueron confirmados por el usuario el 2026-12-22.
