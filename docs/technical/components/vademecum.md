# Vademecum online

Responsabilidad: lectura online, autenticada y de solo lectura del vademecum
venezolano publicado por el release activo de Nightingale API. El componente es
dueño de los modelos tipados de respuesta (los 29 esquemas del contrato), de las
cuatro lecturas GET y de los cuatro comandos IPC específicos. No incluye
pantallas, rutas, navegación ni apertura de fuentes externas: toda la
presentación pertenece a un plan posterior.

Límites duros: sin tablas, migraciones, Outbox, capturas, delta, cursores, SSE,
proyecciones ni caché persistente de respuestas. No pertenece a
`clinical_records`, no usa ninguno de los doce permisos clínicos ni crea un
decimotercero, no recibe pacientes y no produce medicación declarada,
prescripción, recomendación, interacción ni alerta. Consultar el catálogo no
crea ningún hecho clínico.

Datos: ninguno propio. Cada comando es sin estado; la única escritura local es
la persistencia del acceso efectivo (`identity_account_access`) a través del
almacén de identidad existente, igual que en el resto de consultas online.

Acceso: propietario y asistente comparten el mismo acceso; no se consulta rol,
`allowedActions` ni permisos clínicos. Antes de cada lectura se exige el acceso
en caché activo, se refresca `GET A/access`, se exige que el refresco siga
activo y que su contexto coincida con la sesión seleccionada. La API sigue
siendo la autoridad en cada petición. Un 401 deshabilita el acceso en caché del
dispositivo para todas las cuentas; un 403 solo para la cuenta seleccionada
(misma política que la activación de identidad). La puerta de sesión cubre el
armado del contexto y se reverifica después del HTTP; el mutex de SQLite nunca
se sostiene durante una llamada remota.

Rutas (`A` = `/v1/accounts/{account_id}`):

| Comando IPC | Ruta | Consulta |
|---|---|---|
| `vademecum_list_products` | `GET A/vademecum/products` | `q`, `monographId` (slug), `page` ≥ 1, `shows` 1–500 (por defecto 1/100) |
| `vademecum_get_product` | `GET A/vademecum/products/{registration_number}` | Registro textual exacto, admitido con `/` |
| `vademecum_list_monographs` | `GET A/vademecum/monographs` | `q`, `page`, `shows` |
| `vademecum_get_monograph` | `GET A/vademecum/monographs/{monograph_id}` | Slug `^[a-z0-9]+(?:-[a-z0-9]+)*$` validado en local |

Los identificadores de detalle viajan como un único segmento de ruta codificado
(`encode_path_segment` en `platform/http.rs`): `/`, `%`, `?`, `#`, espacios y
Unicode quedan como datos; `.` y `..` se rechazan porque los analizadores de URL
los normalizan aun codificados. Las listas usan el codificador de consulta
tipado existente. El orden de resultados del servidor se conserva; no hay
reordenamiento clínico ni alfabético local.

Errores estables (`VademecumError`, código + mensaje local fijo; nunca texto,
cuerpo, búsqueda ni URL remota): 401 `AUTHENTICATION_REQUIRED`, 403
`PERMISSION_DENIED`, 404 `NOT_FOUND`, 422 `VALIDATION_ERROR`, 503
`SERVICE_UNAVAILABLE`, sin red `TEMPORARY_FAILURE`, respuesta malformada
(enum desconocido, campo faltante o desconocido) `INVALID_RESPONSE`. Un catálogo
sin release activo es un 503 controlado, nunca una página vacía; una lista
vacía real solo llega con 200. No hay reintento implícito.

DTO: los modelos de dominio son los DTO IPC (camelCase, `deny_unknown_fields`,
todos los campos requeridos y los 13 anulables explícitos). Conservan completos
el contexto de catálogo (`schemaVersion`, `registryCutoffDate`,
`medicalNotice`, `sourceSha256` de 64 hex), fuentes con fechas exactas,
procedencia con método de extracción, revisión (`pending_local_review` nunca se
presenta como aprobado), calidad de vínculo/resolución y alcance de referencia
extranjera. Los valores de enumeración desconocidos fallan como respuesta
inválida; nunca se colapsan a un estado normal. Las URL son datos: nada las
abre en esta etapa.

Cliente TypeScript: `src/shared/api/vademecum.ts` expone únicamente las cuatro
invocaciones tipadas. Sin `fetch`, caché ni almacenamiento local en SQLite,
Outbox, `localStorage` o `sessionStorage`.

Interfaz React (`src/features/vademecum/`): accesible para titulares y
asistentes con sesión activa (sin compuerta por permisos clínicos ni rol).
Expone `/vademecum` (`VademecumPage`, pestañas de monografías y productos con
orden exacto del servidor y paginación), `/vademecum/monografia/:monographId`
(`VademecumMonographPage` + `VademecumSafetyPanel`, índice sticky con
scrollspy seguro para `HashRouter`, las 11 secciones clínicas, perfil
farmacológico en `<details>`, productos venezolanos vinculados y trazabilidad de
fuentes/revisión) y `/vademecum/producto` (`VademecumProductPage`, ficha de
registro sanitario venezolano y vinculación). `VademecumCatalogBanner` muestra
de forma permanente `medicalNotice`, `registryCutoffDate`, `schemaVersion` y
`sourceSha256`; todas las URLs de fuentes permanecen como texto seleccionable sin
apertura automática ni acciones clínicas sobre pacientes.

Pruebas (30, datos ficticios):

```powershell
cargo test --workspace --locked tests::components::vademecum
```

Cubren el contrato fijo (rutas, 29 modelos, enums, huellas), lecturas loopback
con identificadores adversariales, ciclo de autorización (401/403/404/422/503,
sin red, revocación, cambio de cuenta), comandos IPC con round-trip sin pérdida,
matrices de contenido por campo y enum, y la ausencia total de rastros en
SQLite/Outbox/cursores tras leer. La verificación real contra API/OIDC de
desarrollo con release de catálogo activo (V05) sigue pendiente y es opt-in; el
loopback no la sustituye.
