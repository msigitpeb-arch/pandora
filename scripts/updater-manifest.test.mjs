import assert from "node:assert/strict";
import test from "node:test";
import { buildUpdaterManifest } from "./updater-manifest.mjs";

const ALL_ENTRIES = [
  { name: "Pandora_1.0.0-beta.4_x64-setup.exe", signature: "sig-win" },
  { name: "Pandora_1.0.0-beta.4_amd64.AppImage", signature: "sig-linux" },
  { name: "Pandora_1.0.0-beta.4_aarch64.app.tar.gz", signature: "sig-mac-arm" },
  { name: "Pandora_1.0.0-beta.4_x64.app.tar.gz", signature: "sig-mac-x64" },
];

test("builds manifest for all four platforms and strips leading v", () => {
  const warnings = [];
  const manifest = buildUpdaterManifest(ALL_ENTRIES, "v1.0.0-beta.4", {
    pubDate: "2026-12-21T00:00:00.000Z",
    warn: (msg) => warnings.push(msg),
  });

  assert.equal(warnings.length, 0);
  assert.equal(manifest.version, "1.0.0-beta.4");
  assert.equal(manifest.pub_date, "2026-12-21T00:00:00.000Z");
  assert.equal(manifest.notes, "See the release notes on GitHub.");
  assert.deepEqual(Object.keys(manifest.platforms), [
    "windows-x86_64",
    "linux-x86_64",
    "darwin-aarch64",
    "darwin-x86_64",
  ]);
  assert.equal(
    manifest.platforms["windows-x86_64"].url,
    "https://github.com/msigitpeb-arch/pandora/releases/download/v1.0.0-beta.4/Pandora_1.0.0-beta.4_x64-setup.exe",
  );
  assert.equal(manifest.platforms["darwin-x86_64"].signature, "sig-mac-x64");
});

test("omits missing darwin-x86_64 platform and emits warning", () => {
  const warnings = [];
  const entries = ALL_ENTRIES.filter((item) => !item.name.includes("_x64.app"));
  const manifest = buildUpdaterManifest(entries, "v1.0.0-beta.4", {
    pubDate: "2026-12-21T00:00:00.000Z",
    warn: (msg) => warnings.push(msg),
  });

  assert.equal(manifest.platforms["darwin-x86_64"], undefined);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /darwin-x86_64/);
});

test("URL-encodes spaces in artifact file names", () => {
  const manifest = buildUpdaterManifest(
    [{ name: "Pandora Setup 1.0.0.exe", signature: "sig-win" }],
    "v1.0.0",
    { warn: () => {} },
  );

  assert.equal(
    manifest.platforms["windows-x86_64"].url,
    "https://github.com/msigitpeb-arch/pandora/releases/download/v1.0.0/Pandora%20Setup%201.0.0.exe",
  );
});

test("throws when no signed updater artifacts are found", () => {
  assert.throws(
    () => buildUpdaterManifest([], "v1.0.0", { warn: () => {} }),
    /No signed updater artifacts found/,
  );
});
