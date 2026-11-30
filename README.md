# Nightingale

Aplicación de escritorio para gestionar citas, reducir ausencias y mantener el registro clínico autorizado en consultas médicas. React llama a Rust mediante Tauri y Rust conserva el trabajo local en SQLite.

La aplicación actual implementa acceso OIDC/dispositivos, selección de cuenta, Outbox, capturas, delta, SSE, pacientes/contactos, servicios, agenda/disponibilidad y ciclo de citas. También incluye las Etapas clínicas 1–2 con ocho permisos y nueve proyecciones: perfil, condiciones, alergias, atenciones, notas, mediciones, vacunas y antecedentes. El trabajo permitido se guarda localmente sin red y queda pendiente de aceptación remota hasta que API lo confirme.

La verificación real no es uniforme: el motor transversal y Citas tienen recorridos API/OIDC de desarrollo aceptados; Pacientes, Agenda, catálogo y la matriz clínica conservan pruebas reales pendientes. Etapa 3 y vademecum son objetivos documentados, no funciones del producto. No introduzcas datos reales: cifrado, claves, bloqueo, copias seguras, instaladores y operación de producción siguen pendientes.

## Arquitectura objetivo

Rust ejecutará los casos de uso del escritorio sobre SQLite sin depender de HTTP. Su coordinador enviará operaciones completas por HTTPS a Nightingale API cuando exista conexión. Esa API autorizará y revalidará cada operación antes de confirmar su transacción en PostgreSQL privado. El escritorio no tendrá acceso SQL ni credenciales de esa base.

El sistema tendrá tres proyectos con repositorios propios:

| Proyecto | Responsabilidad |
|---|---|
| **Nightingale** | Este escritorio: Tauri, React, Rust, SQLite y sincronización local. |
| **Nightingale Patient Hub** | Interfaz web en repositorio propio: micrositio público de médico o centro y gestión limitada de citas existentes. Todo su servidor pertenece a Nightingale API. |
| **Nightingale API** | Python/FastAPI, aceptación transaccional, sincronización y PostgreSQL privado; módulos y workers de recordatorios, integración con n8n y analítica. |

Rust consumirá Nightingale API para los resultados del Hub y conservará una vista local versionada. Los workers ejecutarán trabajo externo después del commit, sin bloquear transacciones de sincronización. n8n seguirá siendo una herramienta externa.

La [documentación del Patient Hub](patient-hub-docs/README.md), recopilada el 2026-11-14, contiene su [plan maestro](patient-hub-docs/Master-Plan.md) y [especificación técnica](patient-hub-docs/especificacion-tecnica.md). Incluye desde su primera versión las presentaciones públicas de médicos independientes y centros; no añade gestión interna completa de clínicas al escritorio ni acredita implementación del Hub.

La [especificación de escritorio para API v1.3](docs/specifications/desktop-api-v1.3.md) fija la actualización administrativa, la vertical clínica objetivo de Etapas 1–3 y la consulta online del vademecum. La implementación actual cubre Etapas 1–2 contra el corte anterior; el bundle del 2026-11-22 contiene 117 rutas, 205 esquemas, 104 acciones, doce permisos y 37 proyecciones. Añade cuatro lecturas de vademecum y cambios contractuales que todavía requieren actualización del consumidor. No se afirma compatibilidad completa con el nuevo alcance ni verificación clínica con API/OIDC real.

El vademecum es un catálogo global autenticado, online y de solo lectura. No pertenece a la medicación declarada del paciente, no añade permiso clínico y no se guarda en SQLite, Outbox, capturas o delta. El escritorio ya incluye el lector backend (cuatro comandos IPC tipados y cliente TypeScript; ver la [guía del componente](docs/technical/components/vademecum.md)); su futura pantalla deberá conservar avisos médicos, fuentes, procedencia, revisión y estados de indisponibilidad.

Sin conexión se usarán los últimos permisos válidos; cambiarlos requiere conexión. El [ADR vigente y su diagrama](docs/decisions/transactional-sync-three-projects.md) y las especificaciones breves de [Nightingale API](docs/specifications/nightingale-api.md) y [Patient Hub](docs/specifications/nightingale-patient-hub.md) recogen el diseño. Los tres proyectos tienen repositorios separados. Este repositorio contiene el escritorio y sus copias de consumo; no incluye servidores cloud ni la interfaz web del Hub.

## Empezar

1. Instala los [requisitos de tu sistema](docs/operations/development.md#requisitos).
2. Usa Node.js **24.18.0**, pnpm **11.17.0** y Rust **1.99.1**.
3. Desde la raíz del repositorio, ejecuta:

```sh
pnpm install --frozen-lockfile
rustup show
pnpm quality
pnpm tauri dev
```

En la ventana, pulsa **Consultar diagnóstico**. Debe mostrar la versión, el sistema y la arquitectura que devuelve Rust. Cierra la ventana para detener la sesión. La primera compilación puede tardar mientras Cargo descarga y compila.

No necesitas PostgreSQL, Docker, credenciales cloud ni archivos `.env`. La instalación inicial necesita red. La [guía de desarrollo](docs/operations/development.md) incluye instalación de herramientas, datos locales y solución de fallos.

## Comandos desde la raíz

| Comando | Resultado |
|---|---|
| `pnpm install --frozen-lockfile` | Instala las dependencias JavaScript fijadas. |
| `pnpm tauri dev` | Abre el escritorio con recarga de desarrollo. |
| `pnpm dev` | Abre solo el servidor web; no ofrece IPC con Rust. |
| `pnpm quality` | Tipos y compilación web, formato Rust, Clippy y pruebas SQLite. Se detiene al primer fallo. |
| `pnpm build:desktop` | Compila el escritorio en debug con recursos locales, sin instaladores ni publicación. |
| `cargo test --workspace --locked` | Ejecuta las pruebas Rust con bases temporales aisladas. |

## Dónde trabajar

| Ruta | Uso |
|---|---|
| `src/` | Interfaz React y cliente IPC tipado; sin SQL. |
| `src-tauri/src/` | Composición Tauri, comandos y acceso local desde Rust. |
| `src-tauri/migrations/` | Migraciones SQLite ordenadas. |
| `docs/` | Requisitos, arquitectura, decisiones y operación. |
| `tasks/` | Planes aprobados, tareas y evidencia de sus comprobaciones. |

Lee [CONTRIBUTING.md](CONTRIBUTING.md) antes de tomar una ruta. El [Master Plan](docs/master-plan.md) define el producto; el [ADR del escritorio](docs/decisions/desktop-foundation.md) fija herramientas y cobertura. Los servicios web tendrán sus propios planes.

## Estado de verificación

La instalación, calidad, compilación y apertura se han probado en Windows x64. La base contempla Windows x64, macOS 15 ARM64/Intel y Fedora 44 x64. El usuario aceptó el cierre de la base el 2026-10-21 sin las pruebas manuales macOS/Fedora ni la revisión de otro colaborador. Estas pruebas no se realizaron; la aceptación no equivale a una verificación técnica. Consulta la evidencia en [C05](tasks/P-20261019-01-desktop-foundation/todo.md#c05-después-de-t10t11).

El equipo ejecuta los controles desde la terminal. Por decisión del propietario del 2026-10-21, esta base no incluye jobs de GitHub Actions. Se conservan `pnpm quality` y `pnpm build:desktop`. No se han preparado firmas, instaladores, actualizaciones ni releases.
