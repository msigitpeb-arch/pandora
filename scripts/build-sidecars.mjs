import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BINARIES_DIR = path.join(REPO_ROOT, 'app', 'src-tauri', 'binaries');
const SIDECARS = ['pandora-core', 'pandora'];

function getHostTriple() {
  const out = execFileSync('rustc', ['-vV'], { encoding: 'utf8' });
  const line = out.split(/\r?\n/).find((entry) => entry.startsWith('host:'));
  if (!line) {
    throw new Error('Could not determine host triple from rustc -vV');
  }
  return line.slice('host:'.length).trim();
}

function resolveTargetDir() {
  const configured = process.env.CARGO_TARGET_DIR;
  if (!configured) {
    return path.join(REPO_ROOT, 'target');
  }
  return path.isAbsolute(configured) ? configured : path.resolve(REPO_ROOT, configured);
}

function main() {
  const hostTriple = getHostTriple();
  const targetTriple = process.env.TAURI_ENV_TARGET_TRIPLE || hostTriple;
  const crossTarget = targetTriple !== hostTriple;

  const cargoArgs = ['build', '--release', '-p', 'pandora-core', '-p', 'pandora-cli'];
  if (crossTarget) {
    cargoArgs.push('--target', targetTriple);
  }
  execFileSync('cargo', cargoArgs, { cwd: REPO_ROOT, stdio: 'inherit' });

  const targetDir = resolveTargetDir();
  const releaseDir = crossTarget
    ? path.join(targetDir, targetTriple, 'release')
    : path.join(targetDir, 'release');
  const ext = targetTriple.includes('windows') ? '.exe' : '';

  mkdirSync(BINARIES_DIR, { recursive: true });
  for (const name of SIDECARS) {
    const src = path.join(releaseDir, `${name}${ext}`);
    if (!existsSync(src)) {
      throw new Error(`Missing built sidecar binary: ${src}`);
    }
    const dst = path.join(BINARIES_DIR, `${name}-${targetTriple}${ext}`);
    copyFileSync(src, dst);
  }
}

main();
