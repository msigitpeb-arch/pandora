import {
  hasReplyToken,
  looksLikePermissionPrompt,
  looksLikeTrustPrompt,
  pressEnterInTerminal,
  readCorePidFromSettings,
  readTerminalLines,
  runStep,
  selectAgentInDialog,
  sendInComposer,
  setDialogOpenIn
} from './pandora.mjs';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function stepCoreRunning({ page }) {
  await page
    .getByLabel('Status core')
    .getByText(/core jalan/)
    .waitFor({ state: 'visible', timeout: 30000 });
}

async function stepDomRenderer(ctx) {
  const { page } = ctx;
  await page.getByRole('button', { name: 'Pengaturan' }).click();
  await page.getByRole('heading', { name: 'Pengaturan' }).waitFor({ state: 'visible' });
  const pid = await readCorePidFromSettings(page);
  if (pid) ctx.corePid = pid;
  const domBtn = page
    .getByRole('group', { name: 'Renderer terminal' })
    .getByRole('button', { name: 'DOM' });
  await domBtn.click();
  await page.waitForFunction(() => {
    const grp = document.querySelector('[aria-label="Renderer terminal"]');
    const btn = Array.from(grp?.querySelectorAll('button') ?? []).find(
      (b) => b.textContent?.trim() === 'DOM'
    );
    return btn?.classList.contains('on') ?? false;
  });
}

async function stepCreateWorkspace({ page, repoDir, agentId }) {
  await page.keyboard.press('Control+n');
  const dialog = page.getByRole('dialog', { name: 'Buat workspace' });
  await dialog.waitFor({ state: 'visible', timeout: 10000 });
  await page.locator('#new-ws-project').selectOption('__new__');
  await page.locator('#new-ws-proj-path').fill(repoDir);
  await page.locator('#new-ws-proj-name').fill('uji-e2e');
  await dialog.getByRole('tab', { name: 'Nama' }).click();
  await page.locator('#new-ws-title').fill('e2e');
  await dialog.getByRole('button', { name: 'Pilih agent dan model', exact: true }).click();
  await selectAgentInDialog(dialog, agentId);
  await setDialogOpenIn(dialog, 'terminal');
  await dialog.locator('button[type="submit"]').click();
  await dialog.waitFor({ state: 'hidden', timeout: 30000 });
}

async function stepOrchTerminal({ page, agentId }) {
  const tab = page.getByRole('tablist', { name: 'Tab terbuka' }).getByRole('tab', { name: /e2e/i });
  await tab.waitFor({ state: 'visible', timeout: 15000 });

  const offline = page.locator('.orch-term .offline');
  if (await offline.count()) {
    throw new Error(`agent ${agentId} tidak terdeteksi`);
  }

  const rows = page.locator('.xterm-rows');
  try {
    await rows.waitFor({ state: 'visible', timeout: 15000 });
  } catch {
    if (await offline.count()) {
      throw new Error(`agent ${agentId} tidak terdeteksi`);
    }
    throw new Error('terminal agent tidak tampil');
  }

  const deadline = Date.now() + 15000;
  let trusted = false;
  while (Date.now() < deadline) {
    const lines = await readTerminalLines(page);
    if (looksLikeTrustPrompt(lines)) {
      await pressEnterInTerminal(page);
      trusted = true;
      await sleep(1000);
      continue;
    }
    const ready = lines.some((l) => l.includes('? for shortcuts') || l.trim() === '>');
    if (ready && (!trusted || !looksLikeTrustPrompt(lines))) return;
    await sleep(800);
  }
}

async function stepSendPing({ page }) {
  await sendInComposer(page, 'Balas hanya dengan satu kata: PANDORA_OK');
}

async function stepWaitPingReply({ page }) {
  const deadline = Date.now() + 120000;
  let lastLines = [];
  while (Date.now() < deadline) {
    lastLines = await readTerminalLines(page);
    if (hasReplyToken(lastLines, 'PANDORA_OK')) return;
    if (looksLikeTrustPrompt(lastLines)) {
      await pressEnterInTerminal(page);
    }
    await sleep(1000);
  }
  const tail = lastLines.filter(Boolean).slice(-12).join(' | ');
  throw new Error(`timeout 120s menunggu PANDORA_OK (layar: ${tail})`);
}

async function stepRequestEdit({ page }) {
  await sendInComposer(
    page,
    'Tambahkan fungsi kurang(a, b) di hitung.py yang mengembalikan a - b.'
  );
  const perubahanTab = page.getByRole('tab', { name: 'Perubahan' });
  await perubahanTab.click();
  const refreshBtn = page.getByRole('button', { name: 'Muat ulang worktree' });
  const diffFile = page.locator('.diff-file', { hasText: 'hitung.py' });

  const deadline = Date.now() + 180000;
  while (Date.now() < deadline) {
    if (await diffFile.count()) return;
    const allowBtn = page.getByRole('button', { name: 'Izinkan' });
    if (await allowBtn.count()) await allowBtn.first().click();
    const lines = await readTerminalLines(page);
    if (looksLikeTrustPrompt(lines) || looksLikePermissionPrompt(lines)) {
      await pressEnterInTerminal(page);
    }
    if (await refreshBtn.isEnabled()) await refreshBtn.click();
    await sleep(2000);
  }
  throw new Error('timeout 180s menunggu hitung.py di tab Perubahan');
}

async function stepOpenChanges({ page }) {
  await page.getByRole('tab', { name: 'Perubahan' }).click();
  const refreshBtn = page.getByRole('button', { name: 'Muat ulang worktree' });
  if (await refreshBtn.isEnabled()) await refreshBtn.click();
  await page.locator('.diff-file', { hasText: 'hitung.py' }).waitFor({
    state: 'visible',
    timeout: 10000
  });
}

export async function runTerminalScenario(ctx) {
  const steps = [
    [1, 'core-jalan', 'Tunggu core jalan', stepCoreRunning],
    [2, 'renderer-dom', 'Set renderer DOM', stepDomRenderer],
    [3, 'workspace-baru', 'Buat project dan workspace', stepCreateWorkspace],
    [4, 'terminal-agent', 'Terminal agent tampil', stepOrchTerminal],
    [5, 'kirim-ping', 'Kirim prompt PANDORA_OK', stepSendPing],
    [6, 'balasan-ping', 'Tunggu balasan PANDORA_OK', stepWaitPingReply],
    [7, 'edit-hitung', 'Minta edit hitung.py', stepRequestEdit],
    [8, 'tab-perubahan', 'Buka tab Perubahan', stepOpenChanges]
  ];

  const results = [];
  for (const [index, slug, label, fn] of steps) {
    const res = await runStep(ctx, index, slug, label, fn);
    results.push(res);
    if (!res.ok) break;
  }
  return results;
}
