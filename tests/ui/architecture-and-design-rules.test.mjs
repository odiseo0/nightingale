import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { listCssFiles, readAppCss } from "./_css.mjs";

const ROOT = process.cwd();

function walk(dir, exts) {
  const out = [];
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      out.push(...walk(full, exts));
    } else if (!exts || exts.some((ext) => full.endsWith(ext))) {
      out.push(full);
    }
  }
  return out;
}

function stripRustCfgTest(source) {
  const idx = source.indexOf("#[cfg(test)]");
  return idx === -1 ? source : source.slice(0, idx);
}

test("frontend package.json has no SQL drivers or non-Phosphor icon libraries", () => {
  const pkg = JSON.parse(readFileSync(path.join(ROOT, "package.json"), "utf8"));
  const deps = { ...pkg.dependencies, ...pkg.devDependencies };
  const forbidden = [
    "pg",
    "better-sqlite3",
    "sqlite3",
    "@tauri-apps/plugin-sql",
    "tsx",
    "ts-node",
    "lucide-react",
    "@heroicons/react",
    "react-icons",
    "@mui/icons-material",
    "@fortawesome/fontawesome-svg-core",
  ];
  for (const name of forbidden) {
    assert.equal(deps[name], undefined, `Forbidden package in package.json: ${name}`);
  }
});

test("frontend src/ never calls fetch(), imports SQL drivers, or uses non-Phosphor icons", () => {
  const files = walk(path.join(ROOT, "src"), [".ts", ".tsx"]);
  for (const file of files) {
    const text = readFileSync(file, "utf8");
    const rel = path.relative(ROOT, file);
    assert.doesNotMatch(text, /\bfetch\s*\(/, `Direct fetch() in ${rel}`);
    assert.doesNotMatch(
      text,
      /from\s+["'](?:pg|better-sqlite3|sqlite3|@tauri-apps\/plugin-sql|lucide-react|@heroicons|react-icons|@mui\/icons|@fortawesome)/,
      `Forbidden import in ${rel}`,
    );
  }
});

test("design system rules: 4px font scale >= 12px, no #fff, no emojis, no forbidden fonts", () => {
  const files = walk(path.join(ROOT, "src"), [".css", ".ts", ".tsx"]);
  const emojiRe = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;
  for (const file of files) {
    const text = readFileSync(file, "utf8");
    const rel = path.relative(ROOT, file);
    assert.doesNotMatch(text, /#fff\b|#ffffff\b/i, `Pure white #fff/#ffffff in ${rel}`);
    for (const m of text.matchAll(/(?:font-size:\s*(\d+)px|fontSize:\s*(\d+)\b)/g)) {
      const px = Number(m[1] ?? m[2]);
      assert.ok(px >= 12 && px % 4 === 0, `Off-scale or sub-12px font size (${px}px) in ${rel}`);
    }
    if (file.endsWith(".ts") || file.endsWith(".tsx")) {
      assert.doesNotMatch(text, /\bdark:[a-zA-Z0-9_/-]+/, `Dark-mode class in ${rel}`);
    }
    if (file.endsWith(".tsx")) {
      assert.equal(emojiRe.test(text), false, `Raw emoji in ${rel}`);
    }
    if (file.endsWith(".css")) {
      assert.doesNotMatch(
        text,
        /font-family:[^;]*(?:\bInter\b|Berkeley Mono|\bRoboto\b|\bArial\b)/i,
        `Forbidden font family in ${rel}`,
      );
    }
  }
});

test("consistency guards: tokenized CSS, canonical icons, shared Select, and no legacy fonts/Tailwind off-scale", () => {
  const cssPath = path.join(ROOT, "src/styles/tokens.css");
  const css = readAppCss();
  assert.doesNotMatch(css, /font-size:\s*\d+px/, "Raw px font-size in CSS; use var(--type-*)");

  const tokensCss = readFileSync(cssPath, "utf8");
  const rootStart = tokensCss.indexOf(":root {");
  assert.ok(rootStart !== -1, ":root block must exist in src/styles/tokens.css");
  let depth = 0;
  let rootEnd = -1;
  for (let i = rootStart; i < tokensCss.length; i++) {
    if (tokensCss[i] === "{") depth++;
    else if (tokensCss[i] === "}") {
      depth--;
      if (depth === 0) {
        rootEnd = i + 1;
        break;
      }
    }
  }
  assert.ok(rootEnd > rootStart, "Closing brace for :root must exist in src/styles/tokens.css");
  const outsideRootTokens = tokensCss.slice(rootEnd).replace(/\/\*[\s\S]*?\*\//g, "");
  assert.doesNotMatch(
    outsideRootTokens,
    /#[0-9a-fA-F]{3,8}\b/,
    "Hardcoded hex color outside :root in src/styles/tokens.css; use a CSS variable token",
  );
  for (const cssFile of listCssFiles()) {
    if (path.resolve(cssFile) === path.resolve(cssPath)) continue;
    const content = readFileSync(cssFile, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    assert.doesNotMatch(
      content,
      /#[0-9a-fA-F]{3,8}\b/,
      `Hardcoded hex color in ${path.relative(ROOT, cssFile)}; use a CSS variable token`,
    );
  }

  const fontFiles = readdirSync(path.join(ROOT, "src/assets/fonts"));
  for (const name of fontFiles) {
    assert.doesNotMatch(name, /^aileron/i, `Legacy Aileron font file must be removed: ${name}`);
  }

  const tsxFiles = walk(path.join(ROOT, "src"), [".tsx"]);
  const allowedIconSizes = new Set([14, 16, 18, 24]);
  const selectPrimitivePath = path.resolve(ROOT, "src/components/primitives/Select.tsx");

  for (const file of tsxFiles) {
    const text = readFileSync(file, "utf8");
    const rel = path.relative(ROOT, file);

    assert.doesNotMatch(text, /\bfontSize\s*:/, `Inline fontSize in ${rel}; use CSS typography classes`);
    assert.doesNotMatch(
      text,
      /\b(?:font-mono|font-bold|text-xs|text-sm|text-lg|text-xl|text-2xl|text-gray-|bg-gray-|border-gray-)\b/,
      `Off-scale or forbidden Tailwind utility in ${rel}`,
    );
    assert.doesNotMatch(
      text,
      /\bweight=\s*(?:["'](?:thin|light|regular|bold|fill|duotone)["']|\{\s*["'](?:thin|light|regular|bold|fill|duotone)["']\s*\})/,
      `Non-regular Phosphor icon weight in ${rel}`,
    );

    for (const m of text.matchAll(/\bsize=\{(\d+)\}/g)) {
      const size = Number(m[1]);
      assert.ok(
        allowedIconSizes.has(size),
        `Non-canonical icon size={${size}} in ${rel}; use one of 14, 16, 18, 24`,
      );
    }

    if (path.resolve(file) !== selectPrimitivePath) {
      assert.doesNotMatch(text, /<select\b/, `Raw <select> in ${rel}; use Select primitive`);
    }
  }
});

test("Rust domain modules have no framework/storage/HTTP dependencies and Cargo.toml has no Postgres crates", () => {
  const cargoToml = readFileSync(path.join(ROOT, "src-tauri/Cargo.toml"), "utf8");
  assert.doesNotMatch(
    cargoToml,
    /^\s*(?:postgres|tokio-postgres|sqlx|diesel)\s*=/m,
    "Forbidden PostgreSQL crate in src-tauri/Cargo.toml",
  );
  assert.doesNotMatch(
    cargoToml,
    /^\s*openidconnect\s*=/m,
    "Legacy openidconnect crate must stay removed from src-tauri/Cargo.toml",
  );
  assert.match(
    cargoToml,
    /^\s*tauri-plugin-opener\s*=/m,
    "tauri-plugin-opener must be preserved for clinical document opening",
  );

  const compRoot = path.join(ROOT, "src-tauri/src/components");
  for (const comp of readdirSync(compRoot)) {
    const compDir = path.join(compRoot, comp);
    if (!statSync(compDir).isDirectory()) continue;
    const candidates = [
      path.join(compDir, "domain.rs"),
      ...walk(path.join(compDir, "domain"), [".rs"]),
    ].filter((p) => existsSync(p));
    for (const file of candidates) {
      const prod = stripRustCfgTest(readFileSync(file, "utf8"));
      const rel = path.relative(ROOT, file);
      assert.doesNotMatch(prod, /\btauri::/, `tauri:: in domain ${rel}`);
      assert.doesNotMatch(prod, /\brusqlite::/, `rusqlite:: in domain ${rel}`);
      assert.doesNotMatch(prod, /\breqwest::/, `reqwest:: in domain ${rel}`);
    }
  }
});

test("generated contract JSONs match manifest.json SHA-256 digests", () => {
  const contractDir = path.join(ROOT, "docs/contracts/api-v1");
  const manifest = JSON.parse(readFileSync(path.join(contractDir, "manifest.json"), "utf8"));
  assert.ok(manifest.files && typeof manifest.files === "object", "manifest.files must exist");
  for (const [name, meta] of Object.entries(manifest.files)) {
    const filePath = path.join(contractDir, name);
    assert.equal(existsSync(filePath), true, `Missing contract artifact: ${name}`);
    if (meta && typeof meta.sha256 === "string") {
      const actual = createHash("sha256").update(readFileSync(filePath)).digest("hex");
      assert.equal(actual, meta.sha256, `Contract SHA-256 mismatch for ${name}`);
    }
  }
});

test("AGENTS.md local relative links resolve to existing files", () => {
  const agentsPath = path.join(ROOT, "AGENTS.md");
  const text = readFileSync(agentsPath, "utf8");
  for (const match of text.matchAll(/\[[^\]]+\]\(([^)]+)\)/g)) {
    const target = match[1].split("#")[0];
    if (!target || target.startsWith("http://") || target.startsWith("https://")) continue;
    assert.equal(
      existsSync(path.resolve(ROOT, target)),
      true,
      `Broken relative link in AGENTS.md: ${target}`,
    );
  }
});
