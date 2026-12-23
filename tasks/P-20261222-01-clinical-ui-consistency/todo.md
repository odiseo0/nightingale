# Task List: P-20261222-01-clinical-ui-consistency

**Plan:** [plan.md](plan.md)
**Updated:** 2026-12-23

## T01: Extraer cabecera compartida de paciente y pestañas superiores consistentes

**Status:** Done

**Description:** Crear `src/features/patients/PatientRecordHeader.tsx` para unificar la cabecera de `PatientRecordPage.tsx`, `ClinicalRecordHeader.tsx` y el modo edición de `PatientEditorPage.tsx`. Garantizar que el `h1` conserve exactamente el mismo tamaño (`var(--type-section)` / `24px`, Montserrat `600`), retirar `HC-XXXXXX` y `«Ficha por completar»` de la cabecera (manteniendo `N° de expediente` en `Datos y contacto` y en el formulario de edición), compartir la tira de chips clínicos `ClinicalSafetyStrip.tsx` en **`Registro clínico`** y **`Datos y citas`** (con fecha sin hora en el chip de peso y permisos verificados independientemente en `usePatientClinicalStrip.ts`), y mostrar siempre las 2 pestañas superiores fijas (**`Registro clínico`** primero y **`Datos y citas`** segundo en `/paciente/:patientId?vista=datos`) con indicador activo por `::after` y sin scrollbar vertical. En `PatientEditorPage.tsx`, volver/guardar en modo edición navega a `?vista=datos` para evitar rebotes.

**Acceptance criteria:**
- [x] El `h1` del nombre del paciente mantiene el mismo tamaño (`var(--type-section)` / `24px`), peso e interlineado tanto en `Registro clínico` como en `Datos y citas` y `Editar datos`.
- [x] Existen siempre las mismas pestañas superiores (`Registro clínico` primero, `Datos y citas` segundo) con subrayado visible para la pestaña activa (`::after`), sin scrollbar vertical y sin la 3.ª pestaña `«Abrir historia pediátrica»`.
- [x] La cabecera no muestra `HC-XXXXXX` ni `«Ficha por completar»`; los chips clínicos (con peso en formato solo fecha) aparecen de forma consistente en `Registro clínico` y `Datos y citas` según los permisos del usuario, y `PatientEditorPage.tsx` (en modo edición) retorna a `?vista=datos` sin bucle.

**Verification:**
- [x] Focused tests: incluido en `pnpm test:ui` (`patients-directory`, `navigation`, `clinical-product`, `onboarding` en verde).
- [x] Build or broader check: `pnpm build` → exit `0`; `pnpm test:ui` → `228 passed; 0 failed`; `git -c core.whitespace=cr-at-eol diff --check` → exit `0`.
- [ ] Manual check: abrir un paciente con Pediatría activa y alternar entre `Registro clínico`, `Datos y citas` y `Editar datos` comprobando que el título, avatar, badges y pestañas permanecen estables y subrayados.

**Dependencies:** None

**Files likely touched:**
- `src/features/patients/PatientRecordHeader.tsx`
- `src/features/patients/PatientRecordPage.tsx`
- `src/features/patients/PatientEditorPage.tsx`
- `src/features/clinical/ClinicalRecordHeader.tsx`
- `src/styles/patients.css`
- `src/styles/clinical-core.css`

**Estimated scope:** M

---

## T02: Adaptar vista inicial y navegación lateral de `Registro clínico` a la especialidad

**Status:** Done

**Description:** Hacer que `PatientRecordPage.tsx` retenga el render hasta resolver `getClinicalAccess()` (sin *flash* visual) y redirija a `/paciente/:patientId/clinica` cuando el usuario tiene lectura clínica y no solicita explícitamente `?vista=datos`. En `record-helpers.ts`, `ClinicalRecordPage.tsx` y `ClinicalOverviewPanel.tsx`, adaptar la vista inicial (`defaultChartSectionForModules`) y el menú lateral según los módulos activos: **Medicina General** abre en `Resumen clínico` (`overview`); **Pediatría** (sin `dentistry`) abre directo en `Pediatría` omitiendo `Resumen clínico` redundante en el menú lateral; **Odontología** (sin `pediatrics`) abre directo en `Odontología` promovida al grupo superior y renombrada desde `«Odontograma»`; y **Odontopediatría** abre en `Odontología` con `Pediatría` justo debajo en el grupo superior. Actualizar enlaces de retorno de error/restringido en `ClinicalRecordPage.tsx` a `?vista=datos` y corregir `?section=` → `?seccion=` en `ClinicalTemplateSettingsPage.tsx`.

**Acceptance criteria:**
- [x] Al abrir un paciente con permiso de lectura clínica sin `?vista=datos`, entra directo a `Registro clínico` sin parpadeo, mientras `Datos y citas` sigue accesible vía `?vista=datos`.
- [x] La vista inicial y el grupo superior del menú lateral se adaptan a Medicina General (`Resumen clínico`), Pediatría (`Pediatría`), Odontología (`Odontología`) y Odontopediatría (`Odontología` + `Pediatría`), preservando historial en solo lectura y permisos.
- [x] `PatientsPage.tsx` permanece intacto sin imports ni llamadas clínicas, y volver desde Plantillas clínicas usa `?seccion=`.

**Verification:**
- [x] Focused tests: incluido en `pnpm test:ui` (`clinical-record`, `patients-directory` en verde).
- [x] Build or broader check: `pnpm build` → exit `0`; `pnpm test:ui` → `228 passed; 0 failed`; `git -c core.whitespace=cr-at-eol diff --check` → exit `0` (`ClinicalRecordPage.tsx` = 977 líneas tras extraer `buildClinicalSafetySummary`).
- [ ] Manual check: verificar la navegación lateral y la vista inicial en cuentas simuladas de Medicina General, Pediatría, Odontología y Odontopediatría.

**Dependencies:** T01

**Files likely touched:**
- `src/features/clinical/record-helpers.ts`
- `src/features/clinical/ClinicalRecordPage.tsx`
- `src/features/clinical/ClinicalOverviewPanel.tsx`
- `src/features/patients/PatientRecordPage.tsx`
- `src/features/settings/ClinicalTemplateSettingsPage.tsx`

**Estimated scope:** M

---

### C01: Revisión de cabecera, pestañas y navegación por especialidad
- [x] `pnpm build` y `pnpm test:ui` pasan en verde (incluye pulido visual de C01 y revisión previa a Fase 2: `birthDate` simétrico, `clinicalAccessChecked`, `civilToday(zone)`, `contactsReady`, `stripData` agrupado)
- [x] `h1`, badges, chips clínicos y 2 pestañas fijas (`Registro clínico` | `Datos y citas`) verificados visualmente al cambiar entre vistas sin salto vertical
- [x] Navegación lateral verificada visualmente en Base, Pediatría, Odontología y Odontopediatría
- [x] User review is complete (aprobado el 2026-12-22)

---

## T03: Reorganizar Pediatría en 4 sub-pestañas enfocadas y corregir alineación visual

**Status:** Done

**Description:** Transformar `ClinicalPediatricSection.tsx` de un scroll vertical monolítico a un espacio con 4 sub-pestañas unificadas (`role="tablist"` con desplazamiento horizontal en una sola fila y soporte de teclado): **`Resumen y vitales`**, **`Crecimiento`**, **`Vacunas`**, **`Examen y desarrollo`** (más **`Adolescencia`** cuando el módulo esté activo o existan registros históricos). Actualizar `ClinicalPediatricVitalsPanel.tsx` para carga local-first instantánea (`computeLocalPediatricVitals` primero, con refresco remoto opcional silencioso). Retirar duplicación innecesaria de tarjetas de contexto ya presentes en la cabecera, corregir los íconos SVG apilados sobre títulos (regla `svg { display: block }` de Tailwind Preflight) y evitar que los botones de `.pediatric-summary` se estiren al 100% del ancho.

**Acceptance criteria:**
- [x] `ClinicalPediatricSection.tsx` renderiza una única sub-pestaña activa por vez con teclado (`ArrowLeft`/`ArrowRight`/`Home`/`End`) y estilo de subrayado unificado.
- [x] Los íconos de títulos en `ClinicalPediatricSection.tsx` y `ClinicalPediatricVitalsPanel.tsx` quedan alineados en línea con su encabezado y los botones de tarjetas resumen tienen ancho intrínseco (`justify-self: start` / `justify-items: start`).
- [x] Si el módulo de Pediatría está desactivado, se conserva el historial en solo lectura y el aviso discreto sin bloquear la navegación entre sub-pestañas.

**Verification:**
- [x] Focused tests: `node --test tests/ui/clinical-pediatrics.test.mjs`
- [x] Build or broader check: `pnpm build` y `pnpm test:ui`
- [ ] Manual check: recorrer las sub-pestañas de Pediatría comprobando que el contenido es compacto, sin scroll infinito ni botones estirados.

**Dependencies:** T02

**Files likely touched:**
- `src/features/clinical/ClinicalPediatricSection.tsx`
- `src/features/clinical/ClinicalPediatricVitalsPanel.tsx`
- `src/features/clinical/ClinicalRecordSectionView.tsx`
- `src/styles/clinical-dental.css`

**Estimated scope:** M

---

## T04: Corregir tokens rotos y rediseñar curvas de crecimiento OMS/INTERGROWTH-21st local-first

**Status:** Done

**Description:** Definir en `src/styles/tokens.css` `:root` los tokens semánticos de curvas de crecimiento y reemplazar las referencias rotas (`--color-status-available-text`, `--color-status-busy-text`) en `src/styles/clinical-dental.css`. Actualizar `ClinicalGrowthPanel.tsx` para pintar inmediatamente desde `computeLocalGrowth` (sin esperar timeout remoto ni mostrar `«Sin versión de referencia devuelta»` ni spinner bloqueante) con refresco en línea opcional y silencioso. Mejorar `buildGrowthChartGeometry` en `pediatric-helpers.ts` y el SVG de `ClinicalGrowthPanel.tsx`: `viewBox="0 0 760 320"` alineado con sus coordenadas, franjas sombreadas suaves (`P15–P85`, `P3–P97`), etiquetas `P3–P97` al borde derecho, eje X legible (meses/años, cm o semanas PMA), marcas Y redondeadas dentro del SVG, tooltips interactivos al hover/foco y mensaje guiado con CTA directo al perfil cuando falte sexo al nacer o fecha de nacimiento.

**Acceptance criteria:**
- [x] Las 5 curvas de referencia (`P3`, `P15`, `P50`, `P85`, `P97`) y sus bandas suaves se renderizan con tokens reales definidos en `tokens.css :root` (sin depender solo del color gracias a patrones de trazo y etiquetas).
- [x] Al abrir la sub-pestaña `Crecimiento` o cambiar de indicador, los datos locales OMS/INTERGROWTH-21st se muestran al instante sin vaciar el gráfico por espera remota ni exponer jerga de permisos/red.
- [x] El eje X muestra unidades humanas (meses/años, cm o semanas PMA), los puntos ofrecen detalle interactivo accesible al hover/foco y la ausencia de sexo o fecha de nacimiento ofrece una acción directa hacia Perfil clínico.

**Verification:**
- [x] Focused tests: `node --test tests/ui/clinical-pediatrics.test.mjs tests/ui/architecture-and-design-rules.test.mjs`
- [x] Build or broader check: `pnpm build` y `pnpm test:ui`
- [ ] Manual check: inspeccionar los 5 indicadores de crecimiento con y sin red, y comprobar un paciente sin sexo registrado y otro con tomas múltiples.

**Dependencies:** T02

**Files likely touched:**
- `src/features/clinical/ClinicalGrowthPanel.tsx`
- `src/features/clinical/pediatric-helpers.ts`
- `src/styles/tokens.css`
- `src/styles/clinical-dental.css`

**Estimated scope:** M

---

## T05: Simplificar Vacunas, Examen físico, Neurodesarrollo y VPCD anti-burnout

**Status:** Done

**Description:** En `ClinicalImmunizationSchedulePanel.tsx`, aplicar carga local-first instantánea (`evaluateLocalImmunizationSchedule` primero, refresco remoto opcional silencioso), añadir un filtro rápido (`Pendientes / Todas`) y alinear el ícono `<Syringe>` en línea con el título, manteniendo la acción rápida `«Registrar dosis»`. En `ClinicalPediatricPhysicalExamPanel.tsx`, corregir la alineación del ícono `<Stethoscope>` y retirar el código interno `«(R17)»` del texto visible manteniendo intacto el default clínico `«No examinado»`. En `ClinicalPediatricDevelopmentPanel.tsx`, mover los dos formularios largos inline (evaluación de 4 esferas y tamizajes puntuados) a `<Modal>` bajo demanda dejando tablas/resúmenes limpios y escaneables. En `ClinicalPediatricVpcdPanel.tsx`, corregir la alineación de `<summary>` dentro de `.cd-disclosure` (`clinical-documents.css`) y mostrar por defecto solo la etapa VPCD actual con el calendario completo 0–9 años contraído tras `<details>`.

**Acceptance criteria:**
- [x] En Vacunas es posible filtrar entre dosis pendientes y esquema completo sin perder el botón rápido de registro.
- [x] En `Examen y desarrollo`, los formularios de neurodesarrollo y tamizajes se abren en `<Modal>` bajo demanda, preservando la vinculación a `encounterId` y la validación existente.
- [x] El calendario VPCD completo (0–9 años) inicia contraído mostrando primero la etapa actual del paciente, y ningún texto visible expone el código interno `R17`.

**Verification:**
- [x] Focused tests: `node --test tests/ui/clinical-pediatrics.test.mjs`
- [x] Build or broader check: `pnpm build` y `pnpm test:ui`
- [ ] Manual check: probar el filtro de vacunas, abrir ambos modales de desarrollo/tamizaje, verificar que el examen físico inicia en `«No examinado»` y expandir/contraer el calendario VPCD.

**Dependencies:** T02

**Files likely touched:**
- `src/features/clinical/ClinicalImmunizationSchedulePanel.tsx`
- `src/features/clinical/ClinicalPediatricPhysicalExamPanel.tsx`
- `src/features/clinical/ClinicalPediatricDevelopmentPanel.tsx`
- `src/features/clinical/ClinicalPediatricVpcdPanel.tsx`
- `src/styles/clinical-documents.css`

**Estimated scope:** M

---

## T06: Corregir gráfico de Mediciones y limpiar ruido técnico en Medicina General

**Status:** Done

**Description:** Corregir la deformación de los puntos y trazos del gráfico SVG en `ClinicalMeasurementsSection.tsx` eliminando `preserveAspectRatio="none"` y ajustando el `viewBox`/coordenadas en `visit-helpers.ts` y `src/styles/clinical-core.css` para mantener círculos y cuadrados nítidos en cualquier ancho de pantalla. Limpiar textos técnicos de sincronización/cobertura (`«Cobertura actual local en este equipo»`, `«Consultar serie completa en línea»`) reemplazándolos por una experiencia silenciosa conforme a `DESIGN-RULES.md`.

**Acceptance criteria:**
- [x] El gráfico de evolución en `ClinicalMeasurementsSection.tsx` mantiene círculos/cuadrados proporcionados sin distorsión horizontal en pantallas anchas.
- [x] Se eliminan los avisos técnicos de cobertura local/remota del uso diario en la cabecera de la gráfica.
- [x] El historial y la lectura remota bajo demanda siguen operativos ante errores de red con mensajes discretos.

**Verification:**
- [x] Focused tests: `node --test tests/ui/clinical-record.test.mjs tests/ui/clinical-visit.test.mjs`
- [x] Build or broader check: `pnpm build` y `pnpm test:ui`
- [ ] Manual check: abrir `Mediciones` en Medicina General con presión arterial y peso en ventana ancha y estrecha comprobando que los marcadores no se deforman.

**Dependencies:** T02

**Files likely touched:**
- `src/features/clinical/ClinicalMeasurementsSection.tsx`
- `src/features/clinical/visit-helpers.ts`
- `src/styles/clinical-core.css`

**Estimated scope:** S

---

## C02: Revisión de Pediatría anti-burnout y gráficas clínicas
- [x] `pnpm build`, `pnpm test:ui` (`231 passed; 0 failed`) y `git diff --check` en verde (11 hallazgos de revisión corregidos)
- [x] Pediatría organizada en 4 sub-pestañas limpias con formularios en modal y sin scroll infinito
- [x] Curvas OMS/INTERGROWTH-21st instantáneas con bandas `P3–P97` visibles y gráfico de Mediciones sin deformación
- [x] User review is complete (aprobado el 2026-12-22)

---

## T07: Unificar sub-pestañas, banner sistémico silencioso y modal de Laboratorio en Odontología

**Status:** Done

**Description:** Alinear el estilo de la barra de sub-pestañas de `ClinicalDentalSection.tsx` (`dental-tablist`) con el patrón unificado de subrayado usado en `ClinicalPairTabs` y `ClinicalPediatricSection`. En `ClinicalDentalSystemicBanner.tsx`, suprimir el banner permanente cuando no existen alertas ni secciones omitidas por permisos (manteniendo un indicador compacto discreto o silencio visual) y conservar el detalle expandible cuando sí haya hallazgos. En `ClinicalDentalLabPanel.tsx`, mover el formulario inline de creación de órdenes a `<Modal>` para mantener paridad con `ClinicalDentalSessionsPanel.tsx`.

**Acceptance criteria:**
- [x] Las sub-pestañas de Odontología comparten el mismo lenguaje visual de subrayado inferior que el resto de sub-pestañas clínicas.
- [x] Cuando el cruce sistémico tiene 0 alertas y 0 secciones sin permiso, no ocupa espacio como un aviso prominente en cada consulta.
- [x] La creación de órdenes de laboratorio dental se abre en `<Modal>` consistente con el flujo de sesiones técnicas.

**Verification:**
- [x] Focused tests: `node --test tests/ui/clinical-specialty.test.mjs`
- [x] Build or broader check: `pnpm build` y `pnpm test:ui`
- [ ] Manual check: abrir Odontología con paciente sin alertas y con paciente con alergia declarada, verificar pestañas y crear una orden de laboratorio en modal.

**Dependencies:** T03

**Files likely touched:**
- `src/features/clinical/ClinicalDentalSection.tsx`
- `src/features/clinical/ClinicalDentalSystemicBanner.tsx`
- `src/features/clinical/ClinicalDentalLabPanel.tsx`
- `src/styles/clinical-dental.css`

**Estimated scope:** M

---

## T08: Actualizar pruebas UI / design-system y ejecutar compuerta completa

**Status:** Done

**Description:** Actualizar y ampliar las pruebas automatizadas en `tests/ui/` para reflejar la cabecera compartida, el orden fijo de pestañas (`Registro clínico` | `Datos y citas`), la navegación lateral adaptada por especialidad, las 4 sub-pestañas pediátricas, los tokens reales de curvas OMS/INTERGROWTH-21st, el silencio visual de sincronización y el modal de laboratorio dental. Ejecutar la compuerta completa frontend (`pnpm build`, `pnpm test:ui`) y `git -c core.whitespace=cr-at-eol diff --check`.

**Acceptance criteria:**
- [x] Las pruebas cubren la consistencia de cabecera/pestañas, ausencia de tokens rotos en CSS, ausencia de `R17` en UI pediátrica y paridad de módulos Base/Pediatría/Odontología.
- [x] `pnpm build` y `pnpm test:ui` pasan en verde sin advertencias nuevas de `architecture-and-design-rules.test.mjs`.
- [x] `git -c core.whitespace=cr-at-eol diff --check` finaliza sin errores.

**Verification:**
- [x] Focused tests: `node --test tests/ui/clinical-record.test.mjs tests/ui/clinical-pediatrics.test.mjs tests/ui/patients-directory.test.mjs tests/ui/clinical-specialty.test.mjs tests/ui/ui-hardening.test.mjs`
- [x] Build or broader check: `pnpm build` y `pnpm test:ui`
- [ ] Manual check: revisión final del diff confirmando cero cambios en `src-tauri/` ni `docs/contracts/api-v1/`.

**Dependencies:** T04, T05, T06, T07

**Files likely touched:**
- `tests/ui/clinical-record.test.mjs`
- `tests/ui/clinical-pediatrics.test.mjs`
- `tests/ui/patients-directory.test.mjs`
- `tests/ui/clinical-specialty.test.mjs`
- `tests/ui/ui-hardening.test.mjs`

**Estimated scope:** M

---

## C03: Aceptación final de consistencia visual
- [x] `pnpm build`, `pnpm test:ui` (`231 passed; 0 failed`) y `git -c core.whitespace=cr-at-eol diff --check` pasan en verde
- [x] Revisión visual interactiva completada en los 3 módulos (`Medicina General`, `Pediatría`, `Odontología`)
- [x] User review is complete (aprobado el 2026-12-22)

---

## T09: Convertir el alta de paciente nuevo (`+ Nuevo paciente`) en modal tipo wizard

**Status:** Done

**Description:** Consideración registrada por el usuario durante `C01`. Diseñar e implementar un `<Modal>` guiado tipo wizard por pasos para registrar pacientes nuevos (identificación/datos básicos → documentos opcionales → representante legal cuando aplique LOPNNA `<18` o modo *guardian-first* en Pediatría VE → confirmación), reutilizando la lógica de validación y persistencia existente en `src/features/patients/presentation.ts` y manteniendo `PatientEditorPage.tsx` operativo para el modo edición. Mantener `PatientsPage.tsx` 100% libre de imports clínicos.

**Acceptance criteria:**
- [x] El botón `+ Nuevo paciente` abre un `<Modal>` tipo wizard con pasos claros, validación por paso, navegación atrás/siguiente y soporte de cierre seguro cuando hay cambios sin guardar.
- [x] Soporta adulto con documento propio, menor con documento propio (LOPNNA `<18`) y menor sin documento con representante legal, incluyendo flujo adaptado cuando Pediatría está activa.
- [x] El modo edición de `PatientEditorPage.tsx` continúa funcionando intacto y `PatientsPage.tsx` mantiene cero imports o llamadas `clinical_`.

**Verification:**
- [x] Focused tests: `node --test tests/ui/patients-directory.test.mjs`
- [x] Build or broader check: `pnpm build` y `pnpm test:ui`
- [ ] Manual check: registrar un paciente adulto y un menor pediátrico desde el wizard modal y confirmar que abre correctamente en su ficha.

**Dependencies:** C03

**Files likely touched:**
- `src/features/patients/PatientRegistrationWizardModal.tsx` (nuevo)
- `src/features/patients/PatientsPage.tsx`
- `src/features/patients/PatientEditorPage.tsx`
- `src/styles/patients.css`

**Estimated scope:** L

---

## C04: Revisión del alta de paciente en modal tipo wizard
- [x] Flujo wizard verificado visualmente para adulto, menor con documento y menor sin documento (Pediatría VE)
- [x] Correcciones de auditoría C04 aplicadas (Rules of Hooks en `PatientsPage.tsx`, `wasOpenRef`, teléfono opcional del contacto, guardado parcial seguro, `selectedContactSnapshot`, stepper solo hacia atrás, alerta inline `.patient-wizard-alert`, `Enter` en búsqueda, `closedBy`/`aria-invalid` en laboratorio dental)
- [x] `pnpm build`, `pnpm test:ui` (`232 passed; 0 failed`) y `git -c core.whitespace=cr-at-eol diff --check` en verde
- [x] User review is complete (aprobado el 2026-12-22)

---

## T10: Implementar vista e impresión formal de Historia Clínica (General, Pediatría y Odontología)

**Status:** Done

**Description:** Consideración registrada por el usuario al aprobar `C02`. Crear un apartado/vista imprimible dedicada de **Historia Clínica** accesible desde el expediente (botón `«Imprimir historia»` o pestaña/modal de vista previa de impresión) que genere un documento con apariencia real de Historia Clínica para **Medicina General**, **Pediatría** y **Odontología** (incluyendo Odontopediatría): membrete de la práctica y profesional, datos de identificación del paciente (`N° de expediente`, edad, fecha de nacimiento, documento, representante legal cuando aplique), perfil clínico, alergias y condiciones activas, antecedentes, mediciones/signos vitales, atenciones y notas cronológicas, más el anexo especializado (Pediatría: base perinatal, tabla resumida de crecimiento/percentiles, esquema de vacunación, examen físico por sistemas y hitos VPCD; Odontología: resumen de hallazgos FDI, periodontograma, sesiones y laboratorio). Debe respetar estrictamente las 12 `ClinicalPermissions`, excluir registros anulados (`entered-in-error`), ocultar notas confidenciales LOPNNA cuando el lector no sea titular, usar solo tokens de impresión limpios (`@media print`, saltos de página `break-inside: avoid`, papel A4/Carta) y mantener `PatientsPage.tsx` intacto.

**Acceptance criteria:**
- [x] El usuario puede abrir la vista previa e imprimir la Historia Clínica con formato formal en Medicina General, Pediatría y Odontología.
- [x] La hoja impresa oculta toda la navegación/botones de la app, respeta saltos de página y mantiene legibilidad en blanco y negro / PDF (`tabular-nums`, sin recortes de tablas).
- [x] Respeta estrictamente `ClinicalPermissions`, excluye registros anulados (`entered-in-error`) y protege atenciones/evaluaciones confidenciales LOPNNA.

**Verification:**
- [x] Focused tests: incluido en `pnpm test:ui` (`tests/ui/clinical-record.test.mjs`, `ui-hardening.test.mjs`, `navigation.test.mjs` en verde).
- [x] Build or broader check: `pnpm build` → exit `0`; `pnpm test:ui` → `233 passed; 0 failed`; `git -c core.whitespace=cr-at-eol diff --check` → exit `0`.
- [ ] Manual check: imprimir a PDF una Historia Clínica de Medicina General, una pediátrica y una odontológica verificando que cada una luzca como un documento clínico formal.

**Dependencies:** C03

**Files likely touched:**
- `src/features/clinical/ClinicalHistoryPrintModal.tsx` (nuevo o ruta dedicada)
- `src/features/clinical/ClinicalRecordHeader.tsx`
- `src/styles/print.css`

**Estimated scope:** L

---

## C05: Revisión de impresión formal de Historia Clínica
- [x] Vista previa y exportación PDF verificadas en Medicina General, Pediatría y Odontología
- [x] Correcciones de auditoría C05 aplicadas (paginación `@media print` en bloque sin `break-inside: avoid-page` en `.ch-section` y ocultando `dialog.modal`, limpieza de anexos al cerrar/cambiar paciente, `countConfidentialRecords` acotado por modo/permisos, `civilDateInZone` en crecimiento, numeración correlativa + título condicional + `Informes diagnósticos`, `ISOLATION_KIND_LABELS`, hallazgos focales pediátricos, `issuedAtIso` fijo al abrir, botón condicionado a `hasAnyClinicalRead(permissions, null)`)
- [x] Revisión integral post-C05 corregida (Rules of Hooks y reset por `patientId` en `PatientRecordPage.tsx`, sincronización segura de defaults en wizard sin tocar, teléfono opcional en `PatientEditorPage.tsx`, spinner inline y `.notice > svg`, `civilToday(zone)` en `ClinicalRecordPage.tsx`)
- [x] `pnpm build`, `pnpm test:ui` (`233 passed; 0 failed`) y `git -c core.whitespace=cr-at-eol diff --check` en verde
- [x] User review is complete (aprobado el 2026-12-23)
