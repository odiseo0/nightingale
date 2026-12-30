import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { listCssFiles, readAppCss } from "./_css.mjs";

const ROOT = process.cwd();

function collectFiles(dir, ext) {
  const out = [];
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      out.push(...collectFiles(full, ext));
    } else if (full.endsWith(ext)) {
      out.push(full);
    }
  }
  return out;
}

test("todos los iconos <CircleNotch /> incluyen clase spin y controls.css define @keyframes ng-spin", () => {
  const tsxFiles = collectFiles(path.join(ROOT, "src"), ".tsx");
  const missingSpin = [];
  for (const file of tsxFiles) {
    const src = readFileSync(file, "utf8");
    const matches = src.match(/<CircleNotch\b[\s\S]*?\/>/g) ?? [];
    for (const tag of matches) {
      if (!/\bspin\b/.test(tag)) {
        missingSpin.push(`${path.relative(ROOT, file)}: ${tag}`);
      }
    }
  }
  assert.deepEqual(missingSpin, [], `CircleNotch sin clase spin:\n${missingSpin.join("\n")}`);

  const controlsCss = readFileSync(path.join(ROOT, "src/styles/controls.css"), "utf8");
  assert.match(controlsCss, /@keyframes\s+ng-spin\b/);
  assert.match(controlsCss, /\.spin\s*\{[^}]*animation:\s*ng-spin\b/);
});

test("ningún archivo CSS desactiva globalmente todas las animaciones", () => {
  for (const file of listCssFiles()) {
    const css = readFileSync(file, "utf8");
    assert.doesNotMatch(
      css,
      /animation-duration:\s*0\.01ms\s*!important/,
      `${path.relative(ROOT, file)} no debe anular animation-duration globalmente`,
    );
  }
});

test("App.tsx carga rutas con React.lazy y excluye /desarrollo fuera de DEV", () => {
  const appTsx = readFileSync(path.join(ROOT, "src/App.tsx"), "utf8");
  assert.match(appTsx, /\blazy\(/);
  assert.match(appTsx, /DevelopmentPage\s*=\s*import\.meta\.env\.DEV[\s\S]*lazy\(/);
  assert.match(appTsx, /DevelopmentPage[\s\S]*path:\s*"\/desarrollo"/);

  const appLayout = readFileSync(path.join(ROOT, "src/app/AppLayout.tsx"), "utf8");
  assert.match(appLayout, /window\.scrollTo\(\{\s*top:\s*0,\s*left:\s*0/);
  assert.match(appLayout, /\[location\.pathname\]/);
  assert.match(appLayout, /<Suspense\b/);
  assert.match(appLayout, /import\.meta\.env\.DEV[\s\S]*\/desarrollo/);

  const settingsLayout = readFileSync(path.join(ROOT, "src/features/settings/SettingsLayout.tsx"), "utf8");
  assert.match(settingsLayout, /<Suspense\b/);
});

test("las 5 .measurement-table y .cd-order-table usan data-table--cards y data-label", () => {
  const measurementFiles = [
    "src/features/clinical/ClinicalGrowthPanel.tsx",
    "src/features/clinical/ClinicalImmunizationSchedulePanel.tsx",
    "src/features/clinical/ClinicalMeasurementsSection.tsx",
    "src/features/clinical/ClinicalPediatricDevelopmentPanel.tsx",
  ];
  for (const rel of measurementFiles) {
    const src = readFileSync(path.join(ROOT, rel), "utf8");
    const tableTags = src.match(/<table\b[^>]*measurement-table[^>]*>/g) ?? [];
    assert.ok(tableTags.length >= 1, `${rel} debe renderizar .measurement-table`);
    for (const tag of tableTags) {
      assert.match(tag, /data-table--cards/, `${rel}: falta data-table--cards`);
    }
    assert.match(src, /data-label=/, `${rel}: faltan atributos data-label`);
  }

  const docPreview = readFileSync(
    path.join(ROOT, "src/features/clinical/ClinicalDocumentPreview.tsx"),
    "utf8",
  );
  assert.match(docPreview, /<table\b[^>]*cd-order-table[^>]*data-table--cards/);
});

test("wrappers .table-scroll en Configuración y gráficos SVG cumplen accesibilidad de teclado e imagen", () => {
  for (const rel of [
    "src/features/scheduling/ScheduleSettingsPage.tsx",
    "src/features/services/ServicesPage.tsx",
    "src/features/billing/ChargesTab.tsx",
    "src/features/billing/ChargeDetailDrawer.tsx",
    "src/features/billing/ReviewsTab.tsx",
    "src/features/billing/BillingGrantModal.tsx",
  ]) {
    const src = readFileSync(path.join(ROOT, rel), "utf8");
    const wrappers = src.match(/<div\b[^>]*className="table-scroll"[^>]*>/g) ?? [];
    assert.ok(wrappers.length >= 1, `${rel} debe tener .table-scroll`);
    for (const w of wrappers) {
      assert.match(w, /tabIndex=\{0\}/, `${rel}: .table-scroll sin tabIndex={0}`);
      assert.match(w, /role="region"/, `${rel}: .table-scroll sin role="region"`);
    }
  }

  for (const rel of [
    "src/features/clinical/ClinicalGrowthPanel.tsx",
    "src/features/clinical/ClinicalMeasurementsSection.tsx",
  ]) {
    const src = readFileSync(path.join(ROOT, rel), "utf8");
    assert.doesNotMatch(
      src,
      /<div\b[^>]*className="measurement-plot"[^>]*aria-hidden/,
      `${rel}: .measurement-plot no debe ocultar el SVG con aria-hidden`,
    );
    const svgs = src.match(/<svg\b[\s\S]*?>/g) ?? [];
    assert.ok(svgs.length >= 1, `${rel} debe tener <svg> de gráfico`);
    for (const svg of svgs) {
      const expectedRole =
        rel.includes("ClinicalGrowthPanel.tsx") ? /role="group"/ : /role="img"/;
      assert.match(svg, expectedRole, `${rel}: gráfico <svg> sin rol accesible esperado`);
      assert.match(svg, /aria-label=/, `${rel}: gráfico <svg> sin aria-label`);
    }
  }
});

test("revisión post-auditoría: AccessPage, cd-order-table y CarePlanCoreModals sin regresiones", () => {
  const accessSrc = readFileSync(
    path.join(ROOT, "src/features/identity/AccessPage.tsx"),
    "utf8",
  );
  const devMatches = accessSrc.match(/import\.meta\.env\.DEV/g) ?? [];
  assert.ok(devMatches.length >= 2, "AccessPage.tsx debe proteger ambas referencias a /desarrollo con import.meta.env.DEV");

  const docPreview = readFileSync(
    path.join(ROOT, "src/features/clinical/ClinicalDocumentPreview.tsx"),
    "utf8",
  );
  assert.match(docPreview, /<td[^>]*data-label="#">\{item\.position\}<\/td>/);
  assert.match(docPreview, /<th scope="row">\{item\.examName\}<\/th>/);

  const carePlanCore = readFileSync(
    path.join(ROOT, "src/features/clinical/CarePlanCoreModals.tsx"),
    "utf8",
  );
  assert.match(carePlanCore, /setProvisionalDueDate\(""\);\s*\}\s*\}, \[open, current\]\);/);
});

test("ClinicalTemplateSettingsPage usa claves estables, deriva fieldKey completo y ScheduleSettingsPage filtra por profesional", () => {
  const src = readFileSync(
    path.join(ROOT, "src/features/settings/ClinicalTemplateSettingsPage.tsx"),
    "utf8",
  );
  assert.match(src, /_uid:\s*string/);
  assert.match(src, /key=\{field\._uid\}/);
  assert.match(src, /_keyLocked:\s*boolean/);
  assert.match(src, /function emptyField\(\)[\s\S]*?_keyLocked:\s*false/);
  assert.match(src, /openUpdateTemplate[\s\S]*?_keyLocked:\s*true/);
  assert.match(src, /item\._keyLocked \? item\.fieldKey : normalizeFieldKey\(label\)/);

  const sched = readFileSync(
    path.join(ROOT, "src/features/scheduling/ScheduleSettingsPage.tsx"),
    "utf8",
  );
  assert.match(sched, /const visibleRules = \(rules \?\? \[\]\)\.filter/);
  assert.match(sched, /const visibleExceptions = \(exceptions \?\? \[\]\)\.filter/);
  assert.match(sched, /const visibleBlocks = \(blocks \?\? \[\]\)\.filter/);
  assert.match(sched, /s\.professionalId === professionalId/);
});

test("todos los componentes TSX de clínica, pacientes, agenda y horarios son menores a 1000 líneas", () => {
  const dirs = [
    path.join(ROOT, "src/features/clinical"),
    path.join(ROOT, "src/features/patients"),
    path.join(ROOT, "src/features/appointments"),
    path.join(ROOT, "src/features/scheduling"),
  ];
  const oversized = [];
  for (const dir of dirs) {
    for (const file of collectFiles(dir, ".tsx")) {
      const lines = readFileSync(file, "utf8").split(/\r?\n/).length;
      if (lines >= 1000) {
        oversized.push(`${path.relative(ROOT, file)} (${lines} líneas)`);
      }
    }
  }
  assert.deepEqual(
    oversized,
    [],
    `Componentes TSX >= 1000 líneas:\n${oversized.join("\n")}`,
  );
});

test("App.css está modularizado bajo src/styles y corrige contención móvil e impresión clínica", () => {
  const entry = readFileSync(path.join(ROOT, "src/App.css"), "utf8");
  const imports = entry.match(/@import\s+["']\.\/styles\/[^"']+["']\s*;/g) ?? [];
  assert.equal(imports.length, 19, "App.css debe importar los 19 módulos de estilo en orden");

  const fullCss = readAppCss();
  assert.match(fullCss, /\.chart-dental\s*\{[^}]*min-inline-size:\s*0/);
  assert.match(fullCss, /\.clinical-history-head\s*\{[^}]*min-inline-size:\s*0/);
  assert.match(fullCss, /\.pediatric-growth\s+\.care-overview\s*\{[^}]*gap:/);

  const printCss = readFileSync(path.join(ROOT, "src/styles/print.css"), "utf8");
  assert.match(printCss, /\.chart-section-rail/);
  assert.match(printCss, /overflow-wrap:\s*break-word/);
});
