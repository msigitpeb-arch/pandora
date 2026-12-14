import { execFileSync, spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright-core';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function runGit(cwd, args) {
  execFileSync('git', args, { cwd, stdio: 'pipe' });
}

export function createTempWorkspace() {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'pandora-e2e-'));
  const homeDir = path.join(tmpRoot, 'home');
  const repoDir = path.join(tmpRoot, 'repo');
  const webviewDir = path.join(tmpRoot, 'webview');
  fs.mkdirSync(homeDir, { recursive: true });
  fs.mkdirSync(repoDir, { recursive: true });
  fs.mkdirSync(webviewDir, { recursive: true });

  runGit(repoDir, ['init', '-b', 'main']);
  fs.writeFileSync(path.join(repoDir, 'README.md'), '# Uji E2E Pandora\n', 'utf8');
  fs.writeFileSync(
    path.join(repoDir, 'hitung.py'),
    'def tambah(a, b):\n    return a + b\n',
    'utf8'
  );
  runGit(repoDir, ['add', '.']);
  runGit(repoDir, [
    '-c',
    'user.name=e2e',
    '-c',
    'user.email=e2e@example.com',
    'commit',
    '-m',
    'init'
  ]);

  return { tmpRoot, homeDir, repoDir, webviewDir };
}

export function buildBinaries(repoRoot) {
  const targetDir = path.join(repoRoot, 'target-e2e');
  execFileSync('cargo', ['build', '-p', 'pandora-core', '-p', 'pandora-app', '-p', 'pandora-cli'], {
    cwd: repoRoot,
    env: { ...process.env, CARGO_TARGET_DIR: targetDir },
    stdio: 'inherit'
  });
  const ext = process.platform === 'win32' ? '.exe' : '';
  return {
    appBin: path.join(targetDir, 'debug', `pandora-app${ext}`),
    cliBin: path.join(targetDir, 'debug', `pandora-cli${ext}`)
  };
}

async function isViteReady() {
  try {
    const res = await fetch('http://localhost:5173', { signal: AbortSignal.timeout(1000) });
    return res.ok;
  } catch {
    return false;
  }
}

export async function ensureVite(appDir) {
  if (await isViteReady()) {
    return { viteProc: null, startedVite: false };
  }
  const viteProc =
    process.platform === 'win32'
      ? spawn('pnpm dev', { cwd: appDir, shell: true, stdio: 'ignore' })
      : spawn('pnpm', ['dev'], { cwd: appDir, stdio: 'ignore' });
  const deadline = Date.now() + 30000;
  while (Date.now() < deadline) {
    if (await isViteReady()) {
      return { viteProc, startedVite: true };
    }
    await sleep(300);
  }
  killPidTree(viteProc.pid);
  throw new Error('Vite dev server gagal siap di port 5173');
}

export function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      srv.close(() => resolve(port));
    });
  });
}

export function launchPandoraApp({ appBin, homeDir, webviewDir, socketName, debugPort }) {
  return spawn(appBin, [], {
    env: {
      ...process.env,
      PANDORA_HOME: homeDir,
      PANDORA_SOCKET: socketName,
      WEBVIEW2_USER_DATA_FOLDER: webviewDir,
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${debugPort}`
    },
    stdio: 'ignore'
  });
}

export async function connectAppPage(debugPort) {
  const endpoint = `http://127.0.0.1:${debugPort}`;
  const deadline = Date.now() + 60000;
  let lastErr = null;
  while (Date.now() < deadline) {
    try {
      const browser = await chromium.connectOverCDP(endpoint);
      const page = await findAppPage(browser, deadline);
      if (page) return { browser, page };
      await browser.close().catch(() => {});
    } catch (err) {
      lastErr = err;
    }
    await sleep(400);
  }
  throw new Error(`Gagal koneksi CDP ke WebView2: ${lastErr?.message ?? 'timeout'}`);
}

async function findAppPage(browser, deadline) {
  while (Date.now() < deadline) {
    for (const ctx of browser.contexts()) {
      const match = ctx.pages().find((p) => p.url().includes('localhost:5173'));
      if (match) return match;
    }
    await sleep(250);
  }
  return null;
}

function killPidTree(pid) {
  if (!pid) return;
  try {
    if (process.platform === 'win32') {
      execFileSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore' });
    } else {
      process.kill(pid, 'SIGTERM');
    }
  } catch {
    // Process may already be exited
  }
}

export async function setupEnv(appDir) {
  const repoRoot = path.resolve(appDir, '..');
  const workspace = createTempWorkspace();
  const { appBin, cliBin } = buildBinaries(repoRoot);
  const { viteProc, startedVite } = await ensureVite(appDir);
  const debugPort = await getFreePort();
  const socketName = `pandora-e2e-${process.pid}-${crypto.randomBytes(4).toString('hex')}`;
  const appProc = launchPandoraApp({
    appBin,
    homeDir: workspace.homeDir,
    webviewDir: workspace.webviewDir,
    socketName,
    debugPort
  });
  const { browser, page } = await connectAppPage(debugPort);
  await page.setViewportSize({ width: 1920, height: 1032 }).catch(() => {});

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const artifactsDir = path.join(appDir, 'e2e-artifacts', stamp);
  fs.mkdirSync(artifactsDir, { recursive: true });

  return {
    ...workspace,
    cliBin,
    socketName,
    artifactsDir,
    viteProc,
    startedVite,
    appProc,
    browser,
    page,
    corePid: null
  };
}

export async function teardownEnv(state) {
  if (state.browser) {
    await state.browser.close().catch(() => {});
  }
  killPidTree(state.corePid);
  killPidTree(state.appProc?.pid);
  if (state.startedVite) {
    killPidTree(state.viteProc?.pid);
  }
  if (state.tmpRoot && process.env.E2E_KEEP !== '1') {
    fs.rmSync(state.tmpRoot, { recursive: true, force: true });
  }
}
