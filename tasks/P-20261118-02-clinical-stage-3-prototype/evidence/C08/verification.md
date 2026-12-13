# C08 · Catálogo y verificación final

**Fecha** 18 de noviembre de 2026.\
**Alcance** T17–T18 del [plan](../../plan.md).\
**Verificación técnica** Comprobaciones de navegador y pruebas automatizadas completadas, con el límite de accesibilidad indicado más abajo.\
**Aceptación visual del usuario** Pendiente.

## Recuperación y privacidad

| Recorrido | Resultado |
|---|---|
| Fallo al guardar | Editar un plan y provocar un error mantuvo el nombre y la marca de cambios. Cancelar abrió la confirmación. Seguir editando conservó el valor. Volver a intentar guardó desde el mismo editor. |
| Conflicto clínico | Comparar desde el formulario mostró la propuesta y la versión vigente. Abrir la propuesta recuperó el texto en el editor. Por revisar incluyó el conflicto para un rol autorizado. |
| Resultado por comprobar | Un plan nuevo quedó pendiente con un identificador de operación. Comprobar sin red conservó el mismo identificador. Al recuperar conexión, la confirmación mostró un solo plan y devolvió el foco al encabezado. La operación pendiente no añadió una alerta a Por revisar. |
| Plantilla con conflicto | Configuración mostró ambos nombres y los campos. Volver al editor conservó la propuesta. Guardar después de comparar creó otra versión y conservó la anterior. |
| Acceso retirado | Cambiar a la asistente sin permiso ocultó el plan abierto, su enlace y el conteo del conflicto. Al volver a la dueña, reapareció la intención. Revocar con Por revisar abierto también retiró la fila. |
| Referencia protegida | Sin permiso de Atenciones, la nota omitió la referencia en el detalle, el editor y sus versiones. Editar la nota mantuvo el vínculo existente. |
| Otras superficies | La búsqueda global, el Hub, Comunicaciones, Indicadores y Diagnóstico omitieron los textos y enlaces clínicos de las muestras. |

## Catálogo

El [catálogo](../../../../design-prototype/index.html#/pantallas) conserva las 83 rutas de `24b4b227ca18b45e01ae7f5bc5c6931ff70db3ba` y añade 90. Se comparó la lista de rutas con ese commit. Desde el índice se abrió un ejemplo de cada área.

| Área | Rutas | Ejemplo revisado desde el índice |
|---|---:|---|
| Acceso y preparación | 12 | Seleccionar consulta |
| Agenda y citas | 10 | Agenda semanal y detalle de cita |
| Pacientes | 6 | Registrar paciente |
| Registro clínico | 28 | Versiones de una nota |
| Mediciones y crecimiento | 9 | Crecimiento con referencia parcial |
| Medicación declarada | 6 | Detalle y revisión de medicamento |
| Planes de cuidados | 27 | Completar acción |
| Informes diagnósticos | 20 | Contenido del adjunto privado |
| Registros de especialidad | 7 | Capturar con plantilla odontológica |
| Odontología | 18 | Pieza permanente 16 y resolución de un hallazgo |
| Seguimiento | 5 | Indicadores |
| Configuración | 12 | Permisos clínicos |
| Excepciones y ayuda | 3 | Por revisar |
| Patient Hub | 10 | Solicitar cambio |
| **Total** | **173** | |

La búsqueda por área y título admite texto sin tildes. Tab llegó a la coincidencia visible y Enter abrió el hallazgo. Volver al catálogo mantuvo el texto y enfocó el mismo enlace. Escape cerró el detalle modal de una cita y devolvió el foco al enlace de origen. Se probaron los estados de carga inicial, información no descargada, error de lectura y acceso retirado desde Probar un escenario. Las verificaciones de [C01](../C01/verification.md), [C02](../C02/verification.md), [C03](../C03/verification.md), [C04](../C04/verification.md), [C05](../C05/verification.md), [C06](../C06/verification.md) y [C07](../C07/verification.md) registran las operaciones de cada bloque.

## Tamaños, zoom y accesibilidad

- Edge 157.0.4341.60 en Windows abrió el índice y las 173 rutas a 1280×800, 1024×768 y 800×600. El elemento raíz de la página quedó dentro del ancho de ventana en las tres pruebas. Las tablas, Agenda semanal y gráficos conservan el desplazamiento propio cuando lo requieren.
- El zoom nativo al 200 % en un perfil temporal dejó 627×353 píxeles CSS útiles con ventana de 1280×800. Con ese zoom, el índice y las 173 rutas quedaron dentro del ancho de la página. Se ajustaron las columnas del formulario de atención y las acciones de Servicios, Equipo y Dispositivos. [Preferencia de zoom de Chromium](https://chromium.googlesource.com/chromium/src/+/caa5e0d1c9d58de7bbcf686857034253d0a26ac8/chrome/browser/ui/zoom/chrome_zoom_level_prefs.cc)
- El árbol de accesibilidad expuso el nombre del buscador del catálogo, el selector y los encabezados de tabla en Crecimiento, el estado de la pieza y el control de lista en el odontograma, y los nombres del diálogo y de la confirmación de medicación. Se comprobó el foco visible y la preferencia de movimiento reducido. La prueba con lector de pantalla real sigue pendiente. [Árbol de accesibilidad de Edge y Chromium](https://chromedevtools.github.io/devtools-protocol/tot/Accessibility/#method-getFullAXTree)

## Pruebas y límites

- `node --check` pasó en los scripts del prototipo. `node --test tests/ui/*.test.mjs` pasó con 102 pruebas. `git diff --check` pasó para el prototipo, sus pruebas y el plan.
- El navegador abrió el prototipo sin ventana, grabación ni capturas. La revisión de carga cubrió todas las rutas. Las interacciones se comprobaron en los recorridos de la tabla y en la evidencia por bloque. La simulación vive en memoria y usa datos ficticios.
