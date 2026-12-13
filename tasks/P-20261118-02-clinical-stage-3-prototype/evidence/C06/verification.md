# C06 · Odontología

**Fecha** 18 de noviembre de 2026.\
**Alcance** T13–T14 del [plan](../../plan.md).\
**Revisión del usuario** C06 aprobado el 18 de noviembre de 2026.

## Recorrido en Edge

Edge sin ventana abrió el [prototipo local](../../../../design-prototype/index.html) con datos ficticios bajo el rol de propietaria. La prueba envió teclas al navegador, abrió enlaces y envió formularios sin grabación ni capturas.

| Vista | Resultado |
|---|---|
| Odontograma permanente | Mostró 32 piezas en cuatro cuadrantes. Enter seleccionó la pieza 16 y el foco llegó al encabezado visible de la pieza. Con movimiento reducido, las piezas carecían de transición. |
| Dentición temporal | La barra espaciadora abrió la lista de 20 piezas. Enter sobre la pieza 61 seleccionó la misma pieza en el esquema, mostró el estado resuelto y llevó el foco al encabezado. |
| Hallazgo de la pieza 16 | El detalle mostró Activo y Oclusal. Después de realizar la actuación, conservó Activo. Resolver hallazgo lo cambió a Resuelto y la historia conservó ambos estados. Al volver a la pieza, el foco regresó al hallazgo y al volver al odontograma regresó a la pieza 16. |
| Actuación de la pieza 16 | La lista mostró Prevista. El formulario exigió fecha y conservó la entrada ante un día inválido. Después de guardar octubre de 2026, el detalle mostró Realizada y la fecha parcial. El historial conservó ambas versiones. Anular exigió un motivo y lo guardó en una tercera versión. |
| Ancho del contenido y catálogo | Las 18 rutas nuevas cargaron a 640×600 sin desbordamiento horizontal del contenido clínico ni de la ventana. Las 167 rutas del catálogo generaron contenido en Edge a 1024×768. |

## Decisiones

- Un cuadrado vacío indica que la pieza carece de hallazgos visibles. Un círculo lleno indica un hallazgo activo y uno de contorno indica que todos los hallazgos visibles están resueltos. La lista y los nombres accesibles usan las mismas etiquetas de estado.
- El alta de una actuación la deja prevista. La fecha de realización se pide al pasarla a Realizada y admite la precisión que consignó la persona. El prototipo pide un motivo al anular la actuación según T14. La API permite editar o anular actuaciones existentes de un hallazgo anulado y exige un hallazgo válido para registrar otra. [Operaciones publicadas](../../../../docs/contracts/api-v1/accepted-operations.schema.json) · [Implementación de la API](../../../../../nightingale-api/src/api/specialties/application/odontogram_cases.py)

## Pruebas y límites

- `node --check` pasó en `app.js`, `clinical.js` y `clinical-dental.js`. `node --test tests/ui/*.test.mjs` pasó con 93 pruebas. Incluye siete nuevas pruebas de denticiones, estados, fechas, paciente y hallazgo, versiones, permisos y revisión de conflictos.
- La comprobación en Edge cubrió foco, teclado, movimiento reducido y ancho. La revisión visual, el lector de pantalla y el zoom real al 200 % siguen pendientes. Los cambios y permisos son simulados y viven en memoria.
