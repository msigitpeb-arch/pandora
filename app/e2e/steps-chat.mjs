import { execFileSync } from 'node:child_process';
import {
  runPandoraCli,
  runStep,
  saveStepShot,
  selectAgentInDialog,
  sendInComposer,
  setDialogOpenIn
} from './pandora.mjs';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function stepCoreAndHome({ page }) {
  await page
    .getByLabel('Status core')
    .getByText(/core jalan/)
    .waitFor({ state: 'visible', timeout: 30000 });
  await page.getByText('Tambahkan project untuk mulai.').waitFor({
    state: 'visible',
    timeout: 10000
  });
}

async function stepAddProjectDialog({ page, artifactsDir }) {
  await page.locator('.home').getByRole('button', { name: 'Tambah project' }).click();
  const dialog = page.getByRole('dialog', { name: 'Tambah project' });
  await dialog.waitFor({ state: 'visible', timeout: 10000 });
  await page.waitForTimeout(300);
  await saveStepShot(page, artifactsDir, '2a', 'dialog-tambah-project');
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'hidden', timeout: 5000 });
}

async function stepAddProjectCliAndBanner(ctx) {
  const { page, repoDir } = ctx;
  execFileSync('git', ['worktree', 'add', '../wt-lain', '-b', 'fitur-lain'], {
    cwd: repoDir,
    stdio: 'pipe'
  });
  runPandoraCli(ctx, ['project', 'add', repoDir, '--name', 'uji-e2e']);
  const sidebar = page.getByRole('complementary', { name: 'Project dan workspace' });
  await sidebar.getByRole('button', { name: 'uji-e2e', exact: true }).waitFor({
    state: 'visible',
    timeout: 15000
  });
  await sidebar
    .getByRole('button', { name: /\d+ worktree disembunyikan/ })
    .waitFor({ state: 'visible', timeout: 15000 });
}

async function stepShowDiscoveredWorktree({ page }) {
  const sidebar = page.getByRole('complementary', { name: 'Project dan workspace' });
  await sidebar.getByRole('button', { name: /\d+ worktree disembunyikan/ }).click();
  await page.waitForTimeout(300);
  await sidebar.getByRole('button', { name: 'Tampilkan worktree' }).click();
  await sidebar.getByRole('button', { name: 'fitur-lain', exact: true }).waitFor({
    state: 'visible',
    timeout: 10000
  });
}

async function stepCreateChatWorkspace({ page, artifactsDir, agentId }) {
  await page.keyboard.press('Control+n');
  const dialog = page.getByRole('dialog', { name: 'Buat workspace' });
  await dialog.waitFor({ state: 'visible', timeout: 10000 });
  await page.waitForTimeout(300);
  await saveStepShot(page, artifactsDir, '5a', 'dialog-buat-workspace');

  await dialog.getByRole('button', { name: 'Pilih agent dan model', exact: true }).click();
  const picker = dialog.getByRole('dialog', { name: 'Pilih agent dan model' });
  await picker.waitFor({ state: 'visible', timeout: 5000 });
  await page.waitForTimeout(300);
  await saveStepShot(page, artifactsDir, '5b', 'picker-agent');

  await selectAgentInDialog(dialog, agentId);
  await setDialogOpenIn(dialog, 'chat');
  await dialog.locator('button[type="submit"]').click();
  await dialog.waitFor({ state: 'hidden', timeout: 30000 });
  const checklist = page.getByRole('region', { name: 'Menyiapkan workspace' });
  if (await checklist.isVisible().catch(() => false)) {
    await saveStepShot(page, artifactsDir, '5c', 'checklist');
  }
  await page.getByRole('heading', { name: /Mulai chat dengan/ }).waitFor({
    state: 'visible',
    timeout: 15000
  });
}

async function stepSendAndWaitPing({ page, artifactsDir }) {
  await sendInComposer(page, 'Balas hanya dengan kata PANDORA_OK');
  await page
    .getByText(/Mengirim ke |Menunggu |Bekerja /)
    .first()
    .waitFor({ state: 'visible', timeout: 15000 });
  await saveStepShot(page, artifactsDir, '6a', 'mengirim-pesan');

  await page
    .getByText(/Menunggu |Bekerja /)
    .first()
    .waitFor({ state: 'visible', timeout: 30000 });
  await saveStepShot(page, artifactsDir, '6b', 'menunggu-bekerja');

  await page.locator('.agent-msg').filter({ hasText: 'PANDORA_OK' }).first().waitFor({
    state: 'visible',
    timeout: 180000
  });
  await page
    .getByRole('button', { name: /Selesai dalam/ })
    .first()
    .waitFor({
      state: 'visible',
      timeout: 180000
    });
}

async function stepCheckTabTitle({ page }) {
  await page
    .getByRole('tablist', { name: 'Tab terbuka' })
    .getByRole('tab', { name: /Balas hanya/ })
    .waitFor({ state: 'visible', timeout: 10000 });
}

async function stepComposerModelPicker({ page, artifactsDir }) {
  await page.getByRole('button', { name: 'Pilih model', exact: true }).click();
  const picker = page.getByRole('dialog', { name: 'Pilih agent dan model' });
  await picker.waitFor({ state: 'visible', timeout: 10000 });
  await page.waitForTimeout(300);
  await saveStepShot(page, artifactsDir, '8a', 'picker-model-composer');
  await picker.press('Escape');
  await picker.waitFor({ state: 'hidden', timeout: 5000 });
}

async function stepToolCommandAndExpand({ page, artifactsDir }) {
  await sendInComposer(
    page,
    'Jalankan perintah `git status` lalu ringkas hasilnya dalam satu kalimat'
  );
  const turn2 = page.locator('section.turn').nth(1);
  await turn2.waitFor({ state: 'visible', timeout: 15000 });

  const deadline = Date.now() + 180000;
  let permCaptured = false;
  while (Date.now() < deadline) {
    const permBar = turn2.getByRole('region', { name: 'Permintaan izin agent' });
    if ((await permBar.count()) && !permCaptured) {
      permCaptured = true;
      await saveStepShot(page, artifactsDir, '9a', 'kartu-izin');
      await permBar.locator('button.perm-allow').first().click();
    }
    if (await turn2.getByRole('button', { name: /Selesai dalam/ }).count()) break;
    await sleep(500);
  }

  const doneBtn = turn2.getByRole('button', { name: /Selesai dalam/ });
  await doneBtn.waitFor({ state: 'visible', timeout: 5000 });
  await saveStepShot(page, artifactsDir, '9b', 'selesai-perintah');

  await doneBtn.click();
  await page.waitForTimeout(300);
  const toolHead = turn2.getByRole('button', { name: /perintah/ }).first();
  await toolHead.waitFor({ state: 'visible', timeout: 10000 });
  if ((await toolHead.getAttribute('aria-expanded')) !== 'true') {
    await toolHead.click();
    await page.waitForTimeout(300);
  }
}

async function stepSettingsAndAgents({ page, artifactsDir }) {
  const rail = page.getByRole('navigation', { name: 'Navigasi utama' });
  await rail.getByRole('button', { name: 'Pengaturan', exact: true }).click();
  await page.getByRole('heading', { name: 'Pengaturan' }).waitFor({
    state: 'visible',
    timeout: 10000
  });
  await page.waitForTimeout(300);
  await saveStepShot(page, artifactsDir, '10a', 'pengaturan');

  await rail.getByRole('button', { name: 'Agent', exact: true }).click();
  await page.getByRole('heading', { name: 'Agent' }).waitFor({ state: 'visible', timeout: 10000 });
  await page.getByText('Mendeteksi agent terpasang…').waitFor({ state: 'hidden', timeout: 15000 });
  await saveStepShot(page, artifactsDir, '10b', 'agent');

  await rail.getByRole('button', { name: 'Workspace', exact: true }).click();
  const changesTab = page
    .getByRole('complementary', { name: 'Panel project' })
    .getByRole('tab', { name: 'Perubahan', exact: true });
  await changesTab.waitFor({ state: 'visible', timeout: 5000 }).catch(() => {});
  if (await changesTab.isVisible().catch(() => false)) {
    await changesTab.click();
    await page.waitForTimeout(300);
    await saveStepShot(page, artifactsDir, '10c', 'panel-kanan');
  }
}

export async function runChatScenario(ctx) {
  const steps = [
    [1, 'beranda-core-jalan', 'Core jalan dan beranda', stepCoreAndHome],
    [2, 'tutup-tambah-project', 'Dialog Tambah project', stepAddProjectDialog],
    [
      3,
      'project-dan-banner',
      'Tambah project via CLI dan banner worktree',
      stepAddProjectCliAndBanner
    ],
    [4, 'tampilkan-worktree', 'Tampilkan worktree di sidebar', stepShowDiscoveredWorktree],
    [5, 'buat-workspace-chat', 'Buat workspace chat dan empty state', stepCreateChatWorkspace],
    [6, 'kirim-dan-selesai', 'Kirim PANDORA_OK dan tunggu selesai', stepSendAndWaitPing],
    [7, 'judul-tab', 'Judul tab dari pesan pertama', stepCheckTabTitle],
    [8, 'picker-model', 'Picker model di composer', stepComposerModelPicker],
    [9, 'blok-tool-terbuka', 'Perintah git status dan buka blok tool', stepToolCommandAndExpand],
    [10, 'pengaturan-dan-agent', 'Pengaturan dan halaman Agent', stepSettingsAndAgents]
  ];

  const results = [];
  for (const [index, slug, label, fn] of steps) {
    const res = await runStep(ctx, index, slug, label, fn);
    results.push(res);
    if (!res.ok) break;
  }
  return results;
}
