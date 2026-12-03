import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { runInNewContext } from "node:vm";

function buildFixture(t) {
  const directory = mkdtempSync(join(tmpdir(), "flaneur-build-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  mkdirSync(join(directory, "scripts"));
  for (const name of [
    "LICENSE", "app.js", "google.js", "icon-1024.png", "icon-180.png", "icon-512.png", "icon.svg",
    "index.html", "manifest.webmanifest", "route-ranking.js", "scripts/build.mjs", "style.css", "sw.js",
  ]) {
    copyFileSync(new URL(`../${name}`, import.meta.url), join(directory, name));
  }
  writeFileSync(join(directory, "config.js"), 'window.FLANEUR_GKEY = "old fixture value";');
  writeFileSync(join(directory, ".env"), "GOOGLE_MAPS_API_KEY=ignored-fixture-value");
  return directory;
}

function build(directory, apiKey, ...flags) {
  return spawnSync(process.execPath, ["scripts/build.mjs", ...flags], {
    cwd: directory,
    env: { ...process.env, GOOGLE_MAPS_API_KEY: apiKey },
    encoding: "utf8",
  });
}

function builtKey(directory) {
  const window = {};
  const config = readFileSync(join(directory, "dist", "config.js"), "utf8");
  runInNewContext(config, { window });
  return window.FLANEUR_GKEY;
}

test("production builds fail without a deploy key and local fallback is explicit", (t) => {
  const directory = buildFixture(t);
  const production = build(directory, "");
  assert.equal(production.status, 1);
  assert.match(production.stderr, /GOOGLE_MAPS_API_KEY/);
  assert.equal(existsSync(join(directory, "dist")), false);

  const local = build(directory, "", "--allow-no-key");
  assert.equal(local.status, 0, local.stderr);
  assert.equal(builtKey(directory), "");
});

test("the deploy key comes only from the environment and stays out of build logs", (t) => {
  const directory = buildFixture(t);
  const fixtureKey = 'fixture"with\\escapes\nsecond-line';
  const production = build(directory, fixtureKey);
  assert.equal(production.status, 0, production.stderr);
  assert.equal(production.stdout + production.stderr, "");
  assert.equal(builtKey(directory), fixtureKey);
  assert.equal(existsSync(join(directory, "dist", ".env")), false);
  assert.equal(existsSync(join(directory, "dist", "route-ranking.js")), true);
  assert.match(readFileSync(join(directory, "dist", "index.html"), "utf8"), /<script src="config\.js(?:\?[^"]+)?"><\/script>/);
});
