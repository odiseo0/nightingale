# C01 · Ficha, permisos y medicación declarada

**Fecha:** 2026-11-18\
**Alcance:** T01–T03 del [plan](../../plan.md). **Aceptación del usuario:** C01 aprobado el 18 de noviembre de 2026.

## Recorrido en Edge

Edge 157.0.4341.60 abrió el [prototipo local](../../../../design-prototype/index.html) sin ventana. Se hicieron comprobaciones de DOM, foco y teclado a 700×600, 800×600 y 1024×768, sin grabación ni capturas.

| Entrada | Acciones comprobadas | Resultado |
|---|---|---|
| Pacientes y cita de Ana María Rodríguez | Abrir ficha administrativa y entrar desde el detalle de cita. Encontrar Medicación declarada con Tab y abrir con Enter. | Se conserva el paciente. La sección queda activa y su contenido cabe a 700×600. |
| Registro clínico → Medicación declarada | Registrar un ejemplo con fuente «Persona cuidadora» y fecha parcial `2024-05`, filtrar, abrir el detalle y regresar. | El periodo conserva su precisión. Al volver, el filtro sigue activo y el foco vuelve a la fila. |
| Detalle de medicamento | Marcar como revisado, abrir versiones, anular sin motivo y luego con motivo. | La revisión conserva la fuente y registra quién revisó. La anulación pide motivo, retira la entrada vigente y conserva la historia. El foco vuelve al título tras ambas confirmaciones. |
| Configuración → Equipo → Permisos clínicos | Contar los permisos, cambiar Medicación a Sin acceso y pasar a la vista de asistente sin conexión. Abrir directamente la historia de un medicamento. | Doce permisos, vista de asistente sin controles de edición y contenido clínico oculto en la ruta directa. |
| Ver todas las pantallas | Renderizar las entradas del catálogo a 1024×768. | 89 rutas con contenido en el DOM, incluidas las 83 de partida. El resultado comprueba carga. La revisión visual y funcional del catálogo completo sigue en C08. |

## Pruebas

- `node --check design-prototype/app.js` y `node --check design-prototype/clinical.js` pasaron.
- `node --test tests/ui/*.test.mjs` pasó con 59 pruebas. Cubre los doce campos del contrato OpenAPI, edición local, límites de periodos parciales, valores optativos ausentes, una sola intención ante resultado desconocido, revisión, anulación y acceso por ruta directa.
- `git diff --check -- design-prototype tests/ui` pasó. Git solo avisó que convertirá a CRLF algunos archivos cuando los vuelva a tocar.

## Decisiones y límites

- La interfaz exige motivo para la anulación de medicación, según el plan. El esquema de escritura de API admite omitirlo.
- El prototipo conserva datos ficticios en memoria. La comprobación no invocó API, SQLite ni autenticación real.
- El recorrido automatizado de teclado cubrió el acceso a Medicación y los retornos de foco indicados. La evaluación completa con lector de pantalla y zoom al 200 % sigue pendiente.
