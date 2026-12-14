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
