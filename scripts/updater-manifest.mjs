import { existsSync, readdirSync, readFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const REPO_RELEASE_BASE =
  "https://github.com/msigitpeb-arch/pandora/releases/download";

const PLATFORM_MATCHERS = [
  ["windows-x86_64", (name) => name.endsWith(".exe")],
  ["linux-x86_64", (name) => name.endsWith(".AppImage")],
  [
    "darwin-aarch64",
    (name) => name.endsWith(".app.tar.gz") && name.includes("aarch64"),
  ],
  [
    "darwin-x86_64",
    (name) =>
      name.endsWith(".app.tar.gz") &&
      (name.includes("x64") || name.includes("x86_64")),
  ],
];

export function buildUpdaterManifest(entries, tag, options = {}) {
  if (!tag) {
    throw new Error("Release tag is required");
  }
  const warn = options.warn ?? ((msg) => process.stderr.write(`${msg}\n`));
  const pubDate = options.pubDate ?? new Date().toISOString();
  const encodedTag = encodeURIComponent(tag);
  const platforms = {};

  for (const [platform, match] of PLATFORM_MATCHERS) {
    const entry = entries.find(
      (item) => match(item.name) && item.signature?.trim(),
    );
    if (!entry) {
      warn(`Warning: missing signed updater artifact for ${platform}`);
      continue;
    }
    platforms[platform] = {
      signature: entry.signature.trim(),
      url: `${REPO_RELEASE_BASE}/${encodedTag}/${encodeURIComponent(entry.name)}`,
    };
  }

  if (Object.keys(platforms).length === 0) {
    throw new Error("No signed updater artifacts found for any platform");
  }

  return {
    version: tag.replace(/^v/, ""),
    notes: "See the release notes on GitHub.",
    pub_date: pubDate,
    platforms,
  };
}

function collectSignedEntries(dir) {
  const results = [];
  for (const item of readdirSync(dir, { withFileTypes: true })) {
    const fullPath = join(dir, item.name);
    if (item.isDirectory()) {
      results.push(...collectSignedEntries(fullPath));
      continue;
    }
    if (!item.name.endsWith(".sig")) {
      continue;
    }
    const targetPath = fullPath.slice(0, -4);
    if (!existsSync(targetPath)) {
      continue;
    }
    results.push({
      name: basename(targetPath),
      signature: readFileSync(fullPath, "utf8"),
    });
  }
  return results;
}

function main() {
  const [artifactsDir, tag] = process.argv.slice(2);
  if (!artifactsDir || !tag) {
    process.stderr.write(
      "Usage: node scripts/updater-manifest.mjs <artifacts-dir> <tag>\n",
    );
    process.exit(1);
  }
  const entries = collectSignedEntries(resolve(artifactsDir));
  const manifest = buildUpdaterManifest(entries, tag);
  process.stdout.write(`${JSON.stringify(manifest, null, 2)}\n`);
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  main();
}
