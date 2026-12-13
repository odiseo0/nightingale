# Evidencia de entrega — 2026-11-17

## Resultado local y sintético

- `pnpm quality`: 421 pruebas de biblioteca, 5 de persistencia y 1 doc-test correctos; 9 pruebas opt-in ignoradas no contadas como éxitos.
- `node --test tests/ui/*.test.mjs`: 53 pruebas correctas.
- `pnpm build:desktop`: aplicación Windows compilada sin instaladores.
- `git diff --check`: sin errores.
- Captura normal activada con `includeClinical=true`; recuperación de cursores administrativos verificada con SQLite y servidores loopback.
- C01–C08 tienen evidencia local/sintética y aceptación del usuario en `todo.md`.

## Matriz de aceptación

| Grupo | Estado |
|---|---|
| C01–C05 contrato/regresión | Evidencia local y contractual correcta |
| P01–P07 permisos/privacidad | Evidencia de dominio, aplicación, IPC y loopback |
| F01–F09 reglas clínicas | Evidencia de dominio/aplicación y UI sintética |
| S01–S09 offline/sincronización | Evidencia SQLite y loopback; activación local verificada |
| R01–R04 integración real | Pendiente; no ejecutada |

## Bloqueo T31

El entorno no tenía `NIGHTINGALE_API_BASE_URL` configurada ni una sesión OIDC de desarrollo disponible. No se ejecutó login ni matriz real con dos perfiles/dispositivos. Una prueba ignorada o entorno ausente no cuenta como éxito.

Para reanudar T31 se necesita API/OIDC de desarrollo, cuenta ficticia autorizada, URL configurada y disponibilidad de login interactivo. La matriz debe comprobar permisos, cambio de época, duplicados, recuperación, conflictos y reapertura contra API real.

## Decisión pendiente

C09 permanece abierto. El plan y `desktop-api-v1.3.md` no se marcan como completados. Loopback no acredita integración real, producción, datos reales, cifrado, copias ni despliegue.
