# C05 · Plantillas y registros de especialidad

**Fecha:** 2026-11-18\
**Alcance:** T11–T12 del [plan](../../plan.md). **Aceptación del usuario:** C05 aprobado el 18 de noviembre de 2026.

## Recorrido en Edge

Edge sin ventana recorrió el [prototipo local](../../../../design-prototype/index.html) con datos ficticios, sin grabación ni capturas.

| Vista | Comprobación y resultado |
|---|---|
| Configuración → Plantillas de especialidad | La asistente con edición abrió la plantilla v1, añadió un campo, comprobó la vista previa y publicó v2. La historia conservó las dos versiones. |
| Ficha → Registro de especialidad | El editor de un registro v1 conservó sus cinco campos, incluido cero y No. Una captura v2 mostró el campo añadido y conservó sus valores tipados, fecha parcial y referencia a una atención del mismo paciente. |
| Retirar plantilla | El retiro registró v3 con sus campos. La plantilla salió del selector de captura y el registro v1 siguió legible con sus propias etiquetas y datos. |
| Acceso de la asistente | Con solo lectura, abrió la plantilla y vio el enlace a sus versiones sin controles de edición. Sin acceso, desapareció la entrada de Configuración y se denegaron las rutas directas de historial de plantilla y de registro. |
| Ventana estrecha y catálogo | Las 13 rutas nuevas caben a 640×600 sin desbordamiento horizontal. El catálogo completo renderizó 149 rutas en el DOM a 1024×768. |

## Política y decisiones

- La documentación narrativa de O13 atribuye las plantillas a la propietaria. La política efectiva de API marca crear, editar y retirar como operaciones de `specialty_templates` que admiten asistentes con `read_write`. El prototipo aplica ese permiso tanto al catálogo como a los registros. [Política de API](../../../../../nightingale-api/src/api/accounts/domain/policies.py) · [Documento O13](../../../../docs-for-desktop/docs/patient-clinical-record.md)
- Una plantilla retirada conserva su historia y la edición autorizada de sus campos conserva el estado Retirada. Al editar un registro previo, el formulario abre su versión de captura. Las capturas nuevas usan la versión activa que se mostró al abrir el formulario. Si esta cambia antes de guardar, el formulario conserva los datos y pide volver a elegir.
- La interfaz usa las opciones de cada campo como lista cerrada. Los valores se validan según su tipo. El formulario pide motivo al anular un registro. La edición ordinaria omite el motivo porque el servidor actual no lo guarda en esa operación. [Aplicación de plantillas y registros](../../../../../nightingale-api/src/api/specialties/application/template_cases.py)

## Pruebas y límites

- `node --check` pasó en los archivos JavaScript del prototipo. `node --test tests/ui/*.test.mjs` pasó con 86 pruebas, incluidas las de orden de campos, tipos, opciones, captura, edición con versión anterior, anulación con motivo y acceso por paciente.
- `git diff --check -- design-prototype tests/ui` pasó con avisos de futura conversión a CRLF. La simulación vive en memoria. La comprobación con lector de pantalla y zoom al 200 % sigue pendiente.
