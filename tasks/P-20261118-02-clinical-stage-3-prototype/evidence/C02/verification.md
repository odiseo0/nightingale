# C02 · Plan y objetivos

**Fecha:** 2026-11-18\
**Alcance:** T04–T05 del [plan](../../plan.md). **Aceptación del usuario:** C02 aprobado el 18 de noviembre de 2026.

## Comprobación en Edge

Edge sin ventana recorrió el [prototipo local](../../../../design-prototype/index.html) con formularios y navegación reales, sin grabación ni capturas.

| Vista | Comprobación y resultado |
|---|---|
| Planes de cuidados a 800×600 | La lista y el detalle del objetivo caben en la ventana. El formulario guardó un plan preventivo sin condición o atención. El plan empezó Activo. |
| Cambio de estado | Suspender exigió un motivo. La reactivación devolvió el plan a Activo. Cerrar fijó el estado y retiró la acción de cambiar estado. Las versiones conservaron suspensión y cierre. |
| Objetivos de un plan | Un plan nuevo abrió su estado vacío. Se añadió un objetivo medible con valor decimal, unidad, tipo de medición y plazo parcial. La evaluación conservó la descripción y su versión anterior, y añadió resultado, fecha y persona que evaluó. |
| Permisos a 1024×768 | La asistente conservó lectura del objetivo al retirar Mediciones. El enlace a las mediciones desapareció, la ruta directa quedó denegada y la evaluación dejó de ofrecerse con el plan en solo lectura. |
| Catálogo a 1024×768 | 104 rutas con contenido en el DOM. Incluye las 89 entradas de C01 y 15 de Planes de cuidados y Objetivos. |

## Pruebas

- `node --check` pasó en `clinical.js`, `clinical-care.js` y `app.js`. `node --test tests/ui/*.test.mjs` pasó con 67 pruebas.
- Las pruebas cubren también cancelación terminal, referencias ajenas a la ficha, objetivos narrativos, edición, plazo inválido, historial sin conexión y anulaciones que conservan versiones.
- `git diff --check -- design-prototype tests/ui` pasó. Git avisó sobre la futura conversión a CRLF en algunos archivos.
- La [revisión de C03](../C03/verification.md) incluyó las rutas de C02 a 640×600. También confirmó el nombre de la lista de resultados y del botón de evaluación en el árbol de accesibilidad de Edge.

## Decisiones y límites

- Los estados Cerrado y Cancelado permiten consultar el plan y fijan su estado. El prototipo permite corregir los datos editables conforme al contrato. Un plan anulado deja sus objetivos disponibles para consulta.
- El objetivo conserva el tipo de medición publicado por OpenAPI. El enlace abre Mediciones de la misma ficha cuando el permiso lo permite.
- El formulario de evaluación solicita el resultado. Se omitió la nota opcional del esquema de escritura porque el servidor actual descarta su valor y las respuestas e historias publicadas carecen del campo. Los ejemplos de evaluación conservan el resultado, la fecha y quién lo registró.
- Se usaron datos ficticios en memoria. La comprobación con lector de pantalla y el zoom al 200 % siguen pendientes.
