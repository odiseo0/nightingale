# T01 · Reference copy checks

- Copied the entire prototype-v2 folder from the approved source into the [repository reference](../../design-reference/open-design/prototype-v2/index.html).
- Compared case-sensitive relative file paths and SHA-256 digests with PowerShell. Original 36, copy 36, differences 0. The count matches the planning baseline. The baseline records a count, so the comparison does not establish whether individual source files changed since planning.
- Checked 32 local references in the entry HTML and stylesheets. All resolve. All JavaScript files passed Node syntax checks. The tracked worktree passed git diff --check.
- The browser tool rejected a direct file URL under its URL policy. Browser execution, loaded fonts, and Agenda → Pacientes → Configuración remain unverified.
- The user opened the repository index directly in the Codex browser and supplied a screenshot on 2026-11-26. It shows Agenda with the fictional account, appointment rows, free intervals, a schedule block, and the Pacientes and Configuración links. This confirms the initial render. The browser tool did not expose the open tab for the interactive walkthrough.
- Added a scoped Git attribute outside the copied folder to preserve its exact bytes across checkouts. Raw and path-filtered Git blob hashes matched for all 36 files with core.autocrlf enabled.
- Prepared the [walkthrough index](c01-walkthrough-index.md) from the copied source and desktop routes. Its entries are live verification targets.

## Live preview verification · 2026-11-26

- The user supplied the HTTPS preview at https://prototype-v2-pearl.vercel.app/. All 36 paths responded. The SHA-256 hashes match the repository on 32 paths. The four remaining files match after CRLF/LF normalization: assets/fonts-LICENSE.txt, data.js, index.html and who-growth-reference.js. The root URL also matches index.html after that normalization. The local source and repository copy retain their 36 exact matches.
- Opened Agenda, Pacientes and Configuración through the main navigation. Visited all seven settings sections and returned to Cuenta y preferencias.
- Switched Agenda through Semana, Mes and Día. Opened the conflict review and saw both choices.
- Opened Nueva cita and saw Servicio, Motivo de la cita, Registrar paciente and Guardar cita. Closed it and opened a fictional existing appointment. Followed it to Registrar atención and used Volver to return to the appointment detail. Followed the patient link to the record and opened the follow-up care plan.
- Opened the clinical summary and all 14 other clinical navigation entries for the fictional patient as owner. Switched among owner, assistant, clinical reader and offline fixtures. The assistant lacked the clinical tab for that patient under the default grants. The reader and offline fixtures could see the tab.
- At 390 × 844, observed Crear, Perfil, Sección del registro and Sección de configuración. Restored the browser viewport.
- Scope of this pass: page and section transitions, selected dialogs and return controls. The remaining nested action and role variants in the index come from the source. No product build was required for this reference and documentation pass.
