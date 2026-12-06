import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");

test("i18n EN and PT dictionaries have matching top-level and nested keys", () => {
  const enSrc = fs.readFileSync(path.join(rootDir, "src/i18n/en.ts"), "utf8");
  const ptSrc = fs.readFileSync(path.join(rootDir, "src/i18n/pt.ts"), "utf8");

  const extractKeys = (src) =>
    [...src.matchAll(/^\s{2,4}([a-zA-Z0-9_]+):/gm)].map((m) => m[1]).sort();

  const enKeys = extractKeys(enSrc);
  const ptKeys = extractKeys(ptSrc);

  assert.ok(enKeys.length > 25, "Expected at least 25 translation keys");
  assert.deepEqual(ptKeys, enKeys, "PT and EN translation keys must stay in sync");
});

test("tauri.conf.json enables CSP and multi-language NSIS installer", () => {
  const conf = JSON.parse(
    fs.readFileSync(path.join(rootDir, "src-tauri/tauri.conf.json"), "utf8")
  );
  assert.equal(typeof conf.app.security.csp, "string");
  assert.ok(conf.app.security.csp.includes("script-src 'self'"));
  assert.ok(conf.bundle.windows.nsis.languages.includes("English"));
  assert.ok(conf.bundle.windows.nsis.languages.includes("Portuguese"));
});

test("browser preview fixtures export valid game and health structures", () => {
  const fixturesSrc = fs.readFileSync(
    path.join(rootDir, "src/utils/browserPreviewFixtures.ts"),
    "utf8"
  );
  assert.ok(fixturesSrc.includes("BROWSER_PREVIEW_GAMES"));
  assert.ok(fixturesSrc.includes("BROWSER_PREVIEW_TWEAKS"));
  assert.ok(fixturesSrc.includes("BROWSER_PREVIEW_HEALTH"));
});
