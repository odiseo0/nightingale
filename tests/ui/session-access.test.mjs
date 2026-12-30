import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

const ROOT = process.cwd();

function collectSourceFiles(dir) {
  const out = [];
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      out.push(...collectSourceFiles(full));
    } else if (full.endsWith(".ts") || full.endsWith(".tsx")) {
      out.push(full);
    }
  }
  return out;
}

function extractBlock(source, marker) {
  const start = source.indexOf(marker);
  assert.ok(start >= 0, `No se encontró el marcador: ${marker}`);
  const open = source.indexOf("{", start + marker.length - (marker.endsWith("{") ? 1 : 0));
  assert.ok(open >= 0, `No se encontró '{' tras: ${marker}`);
  let depth = 0;
  for (let i = open; i < source.length; i += 1) {
    if (source[i] === "{") depth += 1;
    else if (source[i] === "}") {
      depth -= 1;
      if (depth === 0) return source.slice(open, i + 1);
    }
  }
  throw new Error(`Bloque sin cierre para: ${marker}`);
}

function collectUseEffectDepArrays(source) {
  const deps = [];
  let from = 0;
  while (true) {
    const idx = source.indexOf("useEffect(", from);
    if (idx < 0) break;
    const open = source.indexOf("(", idx);
    let depth = 0;
    let close = -1;
    for (let i = open; i < source.length; i += 1) {
      if (source[i] === "(") depth += 1;
      else if (source[i] === ")") {
        depth -= 1;
        if (depth === 0) {
          close = i;
          break;
        }
      }
    }
    assert.ok(close > open, "useEffect sin paréntesis de cierre");
    const call = source.slice(open + 1, close).replace(/,?\s*$/, "");
    if (call.endsWith("]")) {
      let bDepth = 0;
      let start = -1;
      for (let i = call.length - 1; i >= 0; i -= 1) {
        if (call[i] === "]") bDepth += 1;
        else if (call[i] === "[") {
          bDepth -= 1;
          if (bDepth === 0) {
            start = i;
            break;
          }
        }
      }
      assert.ok(start >= 0, "Array de dependencias sin '[' de apertura en useEffect");
      deps.push(call.slice(start));
    }
    from = close + 1;
  }
  return deps;
}

test("T07: SessionAccessContext centraliza accesos, AuthGate no recarga por pathname y logout refresca core", () => {
  const sessionCtx = readFileSync("src/app/SessionAccessContext.tsx", "utf8");
  const appLayout = readFileSync("src/app/AppLayout.tsx", "utf8");
  const authGate = readFileSync("src/features/identity/AuthGate.tsx", "utf8");
  const identityApi = readFileSync("src/shared/api/identity.ts", "utf8");
  const sessionStorageHelper = readFileSync("src/shared/ui/session-storage.ts", "utf8");
  const settingsLayout = readFileSync("src/features/settings/SettingsLayout.tsx", "utf8");
  const devicesPage = readFileSync("src/features/settings/DevicesSettingsPage.tsx", "utf8");
  const patientsPage = readFileSync("src/features/patients/PatientsPage.tsx", "utf8");
  const agendaPage = readFileSync("src/features/appointments/AgendaPage.tsx", "utf8");

  assert.match(sessionCtx, /subscribeSyncUpdates/);
  assert.match(sessionCtx, /subscribeOutboxChanges/);
  assert.match(sessionCtx, /subscribeAccountChanges/);
  assert.match(sessionCtx, /sessionEpoch/);
  assert.doesNotMatch(sessionCtx, /location\.pathname/);

  assert.match(appLayout, /SessionAccessProvider/);
  assert.match(appLayout, /useSessionAccess/);
  assert.match(appLayout, /pendingAccountSwitchId/);
  assert.match(appLayout, /popover="manual"/);
  assert.doesNotMatch(appLayout, /getAccountView|getInventoryAccess|getBillingAccess|getCoreStatus/);
  assert.doesNotMatch(appLayout, /setInterval/);

  assert.match(authGate, /subscribeAccountChanges/);
  assert.match(authGate, /subscribeSyncUpdates/);
  assert.match(authGate, /clearSensitiveSessionStorage\(\)/);
  const authGateDeps = collectUseEffectDepArrays(authGate);
  assert.ok(authGateDeps.length >= 1, "AuthGate debe tener al menos un useEffect con dependencias");
  for (const depList of authGateDeps) {
    assert.doesNotMatch(depList, /location\.pathname/);
  }

  assert.match(identityApi, /clearSensitiveSessionStorage\(\)/);
  assert.match(identityApi, /clearTransientUiSessionStorage\(\)/);
  assert.match(sessionStorageHelper, /nightingale:palette:recents:/);
  assert.match(sessionStorageHelper, /nightingale\.registration\.role/);
  assert.match(sessionCtx, /pendingEpochBumpRef/);

  assert.match(settingsLayout, /useOptionalSessionAccess/);
  assert.doesNotMatch(settingsLayout, /getClinicalAccess|getAccountView/);

  assert.match(devicesPage, /authGate\?\.refreshCore\(\)/);
  assert.match(devicesPage, /isSyncCycleComplete/);
  assert.match(devicesPage, /subscribeAccountChanges/);
  assert.match(devicesPage, /clearWizardRole\(\)/);
  assert.match(extractBlock(devicesPage, "handleConfirmLogout()"), /generationRef\.current \+= 1/);
  assert.match(extractBlock(devicesPage, "handleCheckState()"), /actionGen !== actionGenRef\.current/);
  assert.match(extractBlock(devicesPage, "handleRevokeDevice()"), /actionGen !== actionGenRef\.current/);
  assert.match(extractBlock(devicesPage, "handleRestoreDevice("), /actionGen !== actionGenRef\.current/);
  assert.match(extractBlock(devicesPage, "handleCheckPendingOperation()"), /actionGen !== actionGenRef\.current/);
  assert.match(devicesPage, /generationRef/);
  assert.match(devicesPage, /actionGenRef/);
  assert.doesNotMatch(devicesPage, /session\?\.refreshSession\(\)/);

  assert.match(
    extractBlock(patientsPage, "subscribeAccountChanges(() => {"),
    /generation\.current \+= 1/,
  );
  assert.match(patientsPage, /key=\{`\$\{activeAccountId \?\? "none"\}:\$\{sessionEpoch\}`\}/);
  assert.match(
    extractBlock(agendaPage, "resetForAccountSwitch = useCallback(() => {"),
    /generation\.current \+= 1/,
  );
  assert.match(
    extractBlock(agendaPage, "subscribeAccountChanges(() => {"),
    /resetForAccountSwitch\(\)/,
  );
  assert.match(sessionCtx, /coreRequestRef/);
  assert.match(sessionCtx, /setAccountScreen\(null\)/);
});

test("T07: no quedan setInterval de polling en producción (solo reloj visual 30 s en DailyQueuePanel)", () => {
  const allowed = new Set([
    path.normalize("src/features/appointments/DailyQueuePanel.tsx"),
  ]);
  const found = [];
  for (const file of collectSourceFiles(path.join(ROOT, "src"))) {
    const src = readFileSync(file, "utf8");
    if (/\bsetInterval\s*\(/.test(src)) {
      found.push(path.normalize(path.relative(ROOT, file)));
    }
  }
  const unexpected = found.filter((rel) => !allowed.has(rel));
  assert.deepEqual(unexpected, [], `Polling setInterval inesperado: ${unexpected.join(", ")}`);
  assert.ok(
    found.includes(path.normalize("src/features/appointments/DailyQueuePanel.tsx")),
    "DailyQueuePanel.tsx debe conservar el reloj visual de 30 s sin IPC",
  );
});
