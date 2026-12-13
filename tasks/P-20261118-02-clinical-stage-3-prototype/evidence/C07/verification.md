# C07 · Mediciones, series y crecimiento

**Fecha** 18 de noviembre de 2026.\
**Alcance** T15–T16 del [plan](../../plan.md).\
**Revisión del usuario** C07 aprobado el 18 de noviembre de 2026.

## Recorrido en Edge

Edge sin ventana abrió el [prototipo local](../../../../design-prototype/index.html) con datos ficticios. La prueba usó controles, formularios y eventos de teclado sin grabación ni capturas.

| Vista | Resultado |
|---|---|
| Series → Peso | El gráfico y la tabla mostraron dos tomas en orden de fecha. Cambiar 68,4 a 68,2 kg regresó a la serie con dos puntos, versión 2 en la misma toma y foco en su enlace. |
| Series → Presión arterial | La sistólica y la diastólica tuvieron símbolos distintos. Las celdas «Sin dato» dejaron sin punto el componente ausente. Cambiar el tipo conservó el foco en el selector. |
| Estados de consulta | Temperatura mostró su estado sin tomas. Carga y error ocultaron la serie. Volver a consultar recuperó el dato corregido. Sin conexión, la consulta indicó que requiere red y permitió volver a las tomas locales. |
| Crecimiento → Peso para la edad | Mateo mostró tres tomas y la versión de referencia. La toma de tres meses mostró «Sin referencia» con explicación. Tab pasó del selector al gráfico desplazable, con foco visible, y luego a la tabla. |
| Cambio y corrección | Longitud o talla para la edad mostró el estado sin datos. Corregir el último peso a 7,8 kg actualizó la misma toma y su puntuación z. Cambiar la fecha de nacimiento en la ficha actualizó la edad de cinco a cuatro meses y la consulta explicó el límite de la referencia. |
| Permiso de Mediciones | La asistente autorizada pudo volver a las tomas locales sin red. Tras retirar su permiso, la vista de Crecimiento abierta ocultó gráfico y valores, y la ruta directa de Mediciones quedó denegada. |
| Ancho y catálogo | Las seis rutas nuevas cargaron a 1280×800, 1024×768, 800×600 y 640×600 sin desbordamiento horizontal de la página ni del contenido clínico. El gráfico y la tabla admiten desplazamiento propio. Las 173 rutas del catálogo generaron contenido en Edge a 1024×768. |

## Datos y decisiones

- Series usa la fecha de toma, la unidad y la versión vigentes. La hora permanece en el detalle de la toma. El gráfico y la tabla usan los mismos datos. Las correcciones mantienen el identificador de la toma. [Contrato publicado](../../../../docs/contracts/api-v1/openapi.json) · [Serie de la API](../../../../../nightingale-api/src/api/analytics/application/clinical_cases.py)
- Crecimiento muestra los cuatro indicadores publicados. La API de este corte devuelve tomas para peso para la edad y solo tiene parámetros OMS de ejemplo para el nacimiento y los cinco meses en varones. La respuesta simulada usa esa cobertura, su versión y los límites de cada toma. El gráfico presenta las mediciones por fecha y la tabla muestra edad y puntuación z cuando están disponibles. [Consulta de crecimiento](../../../../../nightingale-api/src/api/analytics/application/growth_cases.py) · [Referencias de ejemplo](../../../../../nightingale-api/src/api/analytics/domain/references.py)

## Pruebas y límites

- `node --check` pasó en los scripts modificados. `node --test tests/ui/*.test.mjs` pasó con 99 pruebas. Las seis nuevas verifican cambio de versión, valores ausentes, cero, estados de consulta, indicadores y cobertura, cambio de nacimiento y permisos.
- La simulación vive en memoria. El lector de pantalla, la revisión visual y el zoom real al 200 % siguen pendientes.
