import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";

const ROOT = process.cwd();

/** Expands `src/App.css` and its local `@import "./styles/...";` modules in cascade order. */
export function readAppCss() {
  const entry = readFileSync(path.join(ROOT, "src/App.css"), "utf8");
  return entry.replace(
    /@import\s+["'](\.\/styles\/[^"']+)["']\s*;/g,
    (_match, rel) => readFileSync(path.join(ROOT, "src", rel), "utf8"),
  );
}

/** Lists `src/App.css` and every CSS file under `src/styles/` for static rule checks. */
export function listCssFiles() {
  const files = [path.join(ROOT, "src/App.css")];
  const stylesDir = path.join(ROOT, "src/styles");
  if (existsSync(stylesDir)) {
    for (const name of readdirSync(stylesDir).sort()) {
      if (name.endsWith(".css")) {
        files.push(path.join(stylesDir, name));
      }
    }
  }
  return files;
}
