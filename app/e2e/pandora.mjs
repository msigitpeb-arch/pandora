import { execFileSync } from 'node:child_process';

const AGENT_NAMES = {
  claude: 'Claude Code',
  agy: 'Antigravity',
  opencode: 'OpenCode',
  codex: 'Codex',
  gemini: 'Gemini CLI'
};

export function agentDisplayName(agentId) {
  return AGENT_NAMES[agentId] ?? agentId;
}

export function runPandoraCli(ctx, args) {
  execFileSync(ctx.cliBin, args, {
    env: {
      ...process.env,
      PANDORA_HOME: ctx.homeDir,
      PANDORA_SOCKET: ctx.socketName
    },
    stdio: 'pipe'
  });
}

export async function runStep(ctx, index, slug, label, fn) {
  const start = Date.now();
  try {
    await fn(ctx);
    const sec = ((Date.now() - start) / 1000).toFixed(1);
    const shot = await saveStepShot(ctx.page, ctx.artifactsDir, index, slug);
    console.log(`[${index}] ${label}: OK (${sec}s) -> ${shot}`);
    return { index, label, ok: true, durationSec: sec, shot };
  } catch (err) {
    const sec = ((Date.now() - start) / 1000).toFixed(1);
    const shot = await saveStepShot(ctx.page, ctx.artifactsDir, index, `${slug}-gagal`);
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`[${index}] ${label}: GAGAL (${sec}s) - ${msg}`);
    return { index, label, ok: false, durationSec: sec, error: msg, shot };
  }
}

export async function selectAgentInDialog(dialog, agentId) {
  const tabName = agentDisplayName(agentId);
  const rail = dialog.getByRole('tablist', { name: 'Daftar agent' });
  await rail.waitFor({ state: 'visible', timeout: 10000 });
  await rail.getByRole('tab', { name: tabName }).click();
  const picker = dialog.getByRole('dialog', { name: 'Pilih agent dan model' });
  await picker.press('Escape');
  await picker.waitFor({ state: 'hidden', timeout: 5000 });
}

export async function setDialogOpenIn(dialog, mode) {
  const toChatBtn = dialog.getByRole('button', { name: 'Buka di Terminal (klik untuk Chat)' });
  const toTermBtn = dialog.getByRole('button', { name: 'Buka di Chat (klik untuk Terminal)' });
  if (mode === 'chat' && (await toChatBtn.count())) {
    await toChatBtn.click();
  } else if (mode === 'terminal' && (await toTermBtn.count())) {
    await toTermBtn.click();
  }
}

export async function readTerminalLines(page) {
  return page.evaluate(() => {
    const rows = document.querySelectorAll('.xterm-rows > div');
    return Array.from(rows, (row) => (row.textContent ?? '').replace(/\u00a0/g, ' ').trimEnd());
  });
}

export async function typeInTerminal(page, text) {
  const helper = page.locator('.xterm-helper-textarea').first();
  if (await helper.count()) {
    await helper.focus();
    await page.keyboard.type(text);
    await page.keyboard.press('Enter');
    return;
  }
  const termInput = page.locator('#pandora-term-o');
  if (await termInput.count()) {
    await termInput.fill(text);
    await termInput.press('Enter');
  }
}

export async function pressEnterInTerminal(page) {
  const screen = page.locator('.xterm-screen').first();
  if (await screen.count()) {
    await screen.click({ position: { x: 40, y: 40 } });
    await page.keyboard.press('Enter');
  }
}

export async function sendInComposer(page, text) {
  const box = page.locator('#pandora-input');
  await box.waitFor({ state: 'visible', timeout: 15000 });
  await box.fill(text);
  await box.press('Enter');
}

export async function checkAgentInstalled(page, agentId) {
  await page.getByRole('button', { name: 'Agent' }).click();
  const launchBtn = page.getByRole('button', { name: `Buka terminal ${agentId}` });
  await launchBtn.waitFor({ state: 'visible', timeout: 10000 });
  const disabled = await launchBtn.isDisabled();
  if (disabled) {
    throw new Error(`agent ${agentId} tidak terdeteksi`);
  }
}

export function hasReplyToken(lines, token) {
  return lines.some((line) => {
    if (!line.includes(token)) return false;
    if (line.includes('Balas hanya') || line.includes('satu kata')) return false;
    return true;
  });
}

export function looksLikeTrustPrompt(lines) {
  const tail = lines.slice(-15).join('\n').toLowerCase();
  return tail.includes('trust') && (tail.includes('folder') || tail.includes('workspace'));
}

export function looksLikePermissionPrompt(lines) {
  const tail = lines.slice(-15).join('\n').toLowerCase();
  return (
    tail.includes('do you want to proceed') ||
    tail.includes('requires approval') ||
    tail.includes('allow this') ||
    tail.includes('approve') ||
    tail.includes('[y/n]')
  );
}

export async function readCorePidFromSettings(page) {
  const hint = page.getByText(/Berjalan \(PID \d+\)/);
  if (!(await hint.count())) return null;
  const text = (await hint.first().textContent()) ?? '';
  const match = text.match(/PID (\d+)/);
  return match ? Number(match[1]) : null;
}

export async function saveStepShot(page, artifactsDir, index, slug) {
  const name = `${index}-${slug}.png`;
  const filePath = `${artifactsDir}/${name}`;
  await page.screenshot({ path: filePath }).catch(() => {});
  return filePath;
}
