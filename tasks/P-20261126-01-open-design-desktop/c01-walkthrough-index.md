# C01 walkthrough index

Inventory of the repository copy. The live checks below and in the [verification record](evidence-t01.md) cover all three areas. The remaining action variants are traced from the source. The desktop parents below come from src/App.tsx and the approved task list.

| ID | Reference entry and controls | Return to check | Desktop parent and task |
| --- | --- | --- | --- |
| A01 | Agenda · Día, Semana, Mes, date arrows and Ir a una fecha. Include free, blocked, closed and overlapping time. | Choose a day from Mes or an appointment from Semana. Retain the date. | /agenda · appointment and scheduling reads · T07–T09 |
| A02 | Nueva cita from toolbar, free slot and patient. Choose service, patient, date and time. Check Motivo de la cita and availability suggestions. | Cancel to the caller. Register during booking and return with the draft and selected patient. | /cita/nueva · appointment and patient writes · T10–T12 |
| A03 | Appointment detail · patient link, preparation, confirmation, rescheduling, attendance, no-show and cancellation. | Return to the selected appointment, day or patient. | /cita/:appointmentId · appointment and permission-scoped clinical reads · T13–T14 |
| A04 | Revisar horario · compare both times, retain the current time or choose another. | Dismiss to Agenda or continue to rescheduling. | /cita/:appointmentId and /cambios · native resolution · T15 |
| P01 | Pacientes · query, filters, paging, row menu, register and edit. Include minor, responsible contact and incomplete record. | Close an editor or appointment and return to the originating directory or record. | /pacientes and /paciente/:patientId · patient and contact commands · T16–T18 |
| P02 | Registro clínico · identity, overview, history, profile, conditions and allergies. | Return from detail or correction to the same patient and section. | /paciente/:patientId/clinica · scoped profile and history reads · T19–T21 |
| P03 | Encounter editor, correction and notes. Background, vaccines and measurements. | Follow a booking to the encounter, save, reopen the visit and return to the record. | Clinical parent and editor routes · clinical commands · T22–T24 |
| P04 | Declared medication, encounter instructions, care plans and goals. | Return from editor or detail to the active clinical section. | Clinical parent and editor routes · clinical commands · T25–T27 |
| P05 | Diagnostic reports, typed results, correction history and private attachments. | Return to the report after opening a result or attachment. | Clinical parent and editor routes · report commands and authorized attachment operations · T28–T30 |
| P06 | Specialty record, odontogram, pediatric first visit and follow-up, four growth indicators and source measurement links. | Return from template settings to the same patient. Return from growth source to the active indicator. | Clinical parent and settings · template, specialty and measurement operations · T31–T36 |
| S01 | Configuración → Cuenta y preferencias · edit account and switch 12/24-hour display. | Return to account section and compare time in Agenda. | /configuracion/cuenta · account and device preference · T37 |
| S02 | Configuración → Servicios · edit service, offering and duration. | Return to service list and check Nueva cita. | /configuracion/servicios · service and offering commands · T38 |
| S03 | Configuración → Horarios y bloqueos · weekly hours, exception and block. | Return to the schedule section and compare the affected day. | /configuracion/horarios · scheduling commands · T39 |
| S04 | Configuración → Comunicaciones · reminder/link preferences and preview. | Close preview to the same section. | Settings parent · shared preferences contract gap · T40 |
| S05 | Configuración → Equipo y permisos · invite, withdraw, re-invite, remove and section access. | Close each prompt to the same member or invitation list. | /configuracion/permisos-clinicos · identity and permission commands · T41 |
| S06 | Configuración → Dispositivos · revoke and Comprobar estado. | Return to the same device list or pending action. | Settings parent · identity commands · T42 |
| S07 | Configuración → Plantillas clínicas · preview, download and update. | Close to the catalog or return to the originating patient. | Settings and clinical parents · catalog and local installation gap · T31–T34 |

Source paths to check live include the owner, assistant, clinical reader and offline examples in app.js. At narrow widths, check Crear and Perfil, the directory's 44rem container rule, the clinical selector and Configuración's Sección de configuración selector. Compare Escape, focus return, and unsaved-change prompts. Settings writes are owner-only in the fixture, and the template section also checks specialty template read access.

## Role checks from the source

| Role fixture | Read and action checks | Source |
| --- | --- | --- |
| Médica · Titular | Opens all clinical sections and can run clinical write actions. Can change shared settings. | app.js, clinical-access.js, settings.js |
| Asistente | Opens the clinical workspace if at least one section grants access. Each section uses its own read or read_write level. Odontogram uses specialtyTemplates. Encounter measurement capture checks both encounters and measurements. | clinical-access.js |
| Consulta clínica | Can open readable clinical sections. The fixture excludes diagnostic reports and declared medication. Check absent write controls. | clinical-access.js |
| Consulta sin conexión | Can read clinical sections. Full version history displays a connection message. Report file actions and template downloads require connection. Settings text permits local device preferences. | clinical-access.js, settings.js, settings-templates.js |

## Settings dialogs and return targets

| Entry | Trigger and result to check | Return target |
| --- | --- | --- |
| S04a | Editar avisos → Guardar avisos. Incluir enlace a la cita depends on Activar recordatorios de cita. | Comunicaciones, with refreshed preview. |
| S05a | Invitar asistente → Registrar invitación, with a required email. | Equipo y permisos, pending invitation row. |
| S05b | Permisos clínicos → Guardar permisos, with separate access levels by section. | Same member in Equipo y permisos. Reopen as assistant to check the changed section. |
| S05c | Retirar acceso a la consulta → Retirar acceso. | Team list after confirmation or cancellation. |
| S05d | Retirar invitación for a pending row. Invitar de nuevo for an expired row. | Invitation list after the selected action. |
| S06a | Revocar acceso del equipo → Solicitar revocación. | Devices list showing the request result. |
| S06b | Comprobar revocación → Comprobar estado for a pending row. | Same devices list with the updated state. |
| S07a | Ver campos de la versión expands the version fields. Descargar plantilla or Descargar actualización changes the installed version and restores focus to the catalog item. | Same catalog item, or Volver a la ficha when entered from a patient. |

## Nested live checks

- A02: The 10:30 free interval opened booking. Registrar paciente offered Registrar y seleccionar and Volver a la cita. Returning kept the 10:30–11:00 time.
- S01, S04, S05: Editar cuenta, Editar avisos and Invitar asistente each opened the expected dialog. Cancelar restored the originating section and control.
- S02, S03, S05, S06: Observed service add/edit, weekly rule/exception/block add/edit/remove, invitation and member actions, and the device revoke controls.
- S07: Descargar plantilla for Control pediátrico showed Versión 1 descargada, returned focus to the catalog item, and announced availability on the device. Consulta sin conexión showed the connection requirement and hid download actions.
- The fixture checks used the HTTPS mirror. They do not verify real product saves, server actions, or every possible state of the sample data.
