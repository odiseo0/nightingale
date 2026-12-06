# Evidence T43 · Comparación visual, accesibilidad y reglas de diseño

## Comprobaciones automatizadas

- `tests/ui/settings-preferences.test.mjs`, `tests/ui/appointment-helpers.test.mjs` y `tests/ui/clinical-product.test.mjs`:
  - `src/App.css` mantiene cero `#fff`/`#ffffff`, escala `rem` en pasos de 4 px, objetivos táctiles de 44 px en pantallas táctiles/estrechas, ancho de lectura `65ch`, `@media (hover: hover)` y `prefers-reduced-motion: no-preference`.
  - Todas las secciones de configuración (7/7), ficha clínica (14 secciones + resumen/historial) y diálogos usan etiquetas `<label>`, `<fieldset>`/`<legend>`, `aria-invalid`/`aria-describedby`, `role="alert"` y navegación espacial por flechas en el odontograma sin bloquear el desplazamiento nativo.
- `node --test tests/ui/*.test.mjs`: **151/151** pruebas pasaron (`0` fallos).

## Límites pendientes (QA manual)

- Recorrido visual interactivo en vivo (1440×1000, 800×600 y móvil) con lector de pantalla nativo (Narrator/NVDA en Windows; VoiceOver/Orca en macOS/Linux no probados en esta máquina Windows).
