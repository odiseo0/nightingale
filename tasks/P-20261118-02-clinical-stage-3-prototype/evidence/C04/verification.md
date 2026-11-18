# C04 · Informes, resultados y adjuntos privados

**Fecha:** 2026-11-18\
**Alcance:** T08–T10 del [plan](../../plan.md). **Aceptación del usuario:** C04 aprobado el 18 de noviembre de 2026.

## Recorrido en Edge

Edge sin ventana recorrió el [prototipo local](../../../../design-prototype/index.html) a 800×600, con datos ficticios, sin grabación ni capturas.

| Vista | Comprobación y resultado |
|---|---|
| Informes diagnósticos | Alta con fuente y fechas parciales. El informe pasó de preliminar a final y volvió a la lista con el filtro activo. |
| Resultados | La edición individual conservó la identidad del resultado. Se verificó la lectura de valores con unidad y la validación en las pruebas. |
| Corregir informe | La pantalla explicó la consecuencia de omitir. Una corrección conservó un resultado, editó otro, anuló otro y añadió uno. El motivo quedó en la historia y los vigentes reflejaron el cambio. |
| Adjuntos privados | El archivo con tamaño discrepante se rechazó. Guardar el archivo válido lo dejó por vincular. Una segunda acción confirmó el vínculo dentro del ejemplo. |
| Lectura y pérdida de acceso | La asistente con lectura abrió y descargó los 49 bytes de ejemplo en una carpeta temporal. Al desconectar se restringió el contenido. Tras retirar el permiso, la ruta directa denegó acceso. |
| Ventana estrecha y catálogo | 20 rutas de informes sin desbordamiento horizontal a 640×600. El catálogo completo renderizó las 136 rutas en el DOM a 1024×768. |

## Pruebas y límites

- `node --check` pasó en `app.js`, `clinical.js`, `clinical-care.js` y `clinical-reports.js`. `node --test tests/ui/*.test.mjs` pasó con 81 pruebas. `git diff --check -- design-prototype tests/ui` pasó con avisos de conversión a CRLF.
- Las pruebas comprueban que un valor cero se conserva, las referencias ausentes no se rellenan y una corrección con un dato inválido no cambia ni el informe ni sus resultados. Una sola intención conserva el informe y los resultados ante una respuesta desconocida.
- La corrección representa la [exportación `117dc680`](../../../../../nightingale-api/contracts/api-v1/manifest.json) aprobada para C04. La copia contractual del escritorio permanece en su corte anterior. El resumen de cambios del informe representa la operación del ejemplo. Las versiones de resultados y adjuntos se muestran como versiones de este equipo, ya que el paquete no ofrece rutas de historia para esos dos recursos.
- El archivo de texto es ficticio y se genera en memoria. El prototipo comprueba tamaño y SHA-256 y usa una URL temporal del navegador solo para descargarlo. La prueba de revocación ejercitó el control de la simulación. No se invocaron API ni almacenamiento privado real.
- La carga del catálogo no cubre la revisión visual completa. Lector de pantalla y zoom al 200 % siguen pendientes.
