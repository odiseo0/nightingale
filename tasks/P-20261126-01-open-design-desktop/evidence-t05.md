# T05 · Navigation checks

- The wide Windows build showed the active practice, native Titular role, Consulta / Agenda breadcrumb and all three primary routes.
- The narrow Crear menu loads the local catalog when opened. Nueva cita requires an active accepted service offering and an active professional. The native booking flow still governs booking and saving. Perfil links to the existing access, settings and help surfaces.
- The Windows debug build passed and all 102 UI tests passed. The native window resize control did not complete through the UI tool. Live narrow keyboard, role and patient Back checks remain open.
- Built a temporary 640 × 600 Windows test window with Tauri CLI --config. The repository configuration remained unchanged. The 800px build showed the wide sidebar. The 640px build showed the narrow dock and Perfil.
- Opened Crear and checked the Nuevo paciente route. Escape closed Crear and visibly restored its focus ring. Opened the patient directory from the dock, opened a synthetic record, and used Alt+Left to return to the directory.
- Perfil showed the native account name and Titular role, plus Configuración and Acceso routes. The current IPC exposes account display name and viewer role, without a signed-in person display name in that payload. The live test used the owner fixture. Assistant and inactive-account views still need verification.
