# C03 · Acciones y revisiones de cuidado

**Fecha:** 2026-11-18\
**Alcance:** T06–T07 del [plan](../../plan.md). **Aceptación del usuario:** C03 aprobado el 18 de noviembre de 2026.

## Recorrido en Edge

Edge sin ventana recorrió el [prototipo local](../../../../design-prototype/index.html) con datos ficticios, sin grabación ni capturas.

| Vista | Comprobación y resultado |
|---|---|
| Detalle del plan → Objetivos → Evaluar | Se registró «No alcanzado» en el objetivo de ejemplo. Su versión pasó a 2. |
| Seguimiento del plan → Acciones | Se añadió una acción con objetivo, responsable y plazo. Al completarla, conservó el vínculo y guardó la fecha y nota de finalización. El historial mostró Pendiente en la versión anterior y Completada en la nueva. |
| Seguimiento del plan → Revisiones | Se guardó fecha de revisión, resumen, hallazgos y próxima revisión parcial. La anulación exigió motivo. Su historial conservó el resumen en la versión original y el motivo en la nueva. |
| Regreso al objetivo | Conservó «No alcanzado» y la versión 2 tras completar la acción y registrar la revisión. El plan conservó su versión 1. |
| Ventana estrecha y catálogo | 27 rutas de cuidados sin desbordamiento horizontal a 640×600. El catálogo completo renderizó 116 rutas en el DOM a 1024×768. |
| Nombres accesibles | El árbol de accesibilidad de Edge expuso los controles Descripción, Objetivo vinculado, Guardar acción, Resumen de lo comunicado, Hallazgos comunicados, Guardar revisión, Resultado de la evaluación y Registrar evaluación. |

## Pruebas y límites

- `node --check` pasó en `clinical.js`, `clinical-care.js` y `app.js`. `node --test tests/ui/*.test.mjs` pasó con 72 pruebas. Las pruebas comprueban también vínculos con otro plan, permiso de solo lectura, operaciones no publicadas, plazos y orden por fecha de revisión.
- `git diff --check -- design-prototype tests/ui` pasó. Git avisó sobre la futura conversión a CRLF en algunos archivos.
- El vínculo de una acción con su objetivo se fija al crearla. El contrato de edición permite corregir descripción, responsable y plazo. Una acción completada conserva ese estado. Registrar una acción o revisión conserva el estado terminal del plan si ya estaba cerrado o cancelado.
- La revisión tiene alta y anulación con historia. El prototipo exige un motivo al anular una acción o revisión, como acordó el plan.
- La lectura del árbol de accesibilidad cubre nombres y roles de los controles indicados. El recorrido con lector de pantalla y el zoom al 200 % siguen pendientes. El catálogo acredita carga, y su revisión visual completa sigue en C08.
