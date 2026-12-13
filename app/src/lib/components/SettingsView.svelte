<script lang="ts">
  import { onMount } from 'svelte';
  import { coreCall, hasTauriRuntime } from '$lib/ipc/client';
  import { coreStore } from '$lib/stores/core.svelte';
  import {
    DEFAULT_APP_SETTINGS,
    SETTING_KEYS,
    loadAppSettings,
    parseQuitSetting,
    parseRendererSetting,
    type AppSettings,
    type QuitBehavior
  } from '$lib/stores/settingsLogic';
  import type { RendererPreference } from '$lib/terminal/renderer';
  import RestartCoreDialog from './RestartCoreDialog.svelte';
  import SettingSegments from './SettingSegments.svelte';
  import SettingSwitch from './SettingSwitch.svelte';

  let cfg = $state<AppSettings>({ ...DEFAULT_APP_SETTINGS });
  let restartOpen = $state(false);
  let errorMsg = $state('');

  const themeOpts = [{ id: 'dark', label: 'Gelap' }];
  const rendererOpts = [
    { id: 'auto', label: 'Otomatis' },
    { id: 'webgl', label: 'WebGL' },
    { id: 'dom', label: 'DOM' }
  ];
  const quitOpts = [
    { id: 'tanya', label: 'Tanya' },
    { id: 'ya', label: 'Ya' },
    { id: 'tidak', label: 'Tidak' }
  ];

  onMount(async () => {
    if (!hasTauriRuntime() || coreStore.model.connection !== 'connected') return;
    cfg = await loadAppSettings();
    coreStore.setRendererPref(cfg.renderer);
  });

  async function saveSetting(key: string, value: unknown) {
    if (!hasTauriRuntime()) return;
    errorMsg = '';
    try {
      await coreCall('setting.set', { key, value });
    } catch (err) {
      errorMsg = err instanceof Error ? err.message : String(err);
    }
  }

  function setRenderer(id: string) {
    const next = parseRendererSetting(id) as RendererPreference;
    cfg = { ...cfg, renderer: next };
    coreStore.setRendererPref(next);
    void saveSetting(SETTING_KEYS.renderer, next);
  }

  function toggleBool(
    field: 'frameBatch' | 'linuxWorkaround' | 'convertOffice' | 'warnSensitive' | 'telemetry'
  ) {
    const next = !cfg[field];
    cfg = { ...cfg, [field]: next };
    void saveSetting(SETTING_KEYS[field], next);
  }

  function setQuit(id: string) {
    const next = parseQuitSetting(id) as QuitBehavior;
    cfg = { ...cfg, quitBehavior: next };
    void saveSetting(SETTING_KEYS.quitBehavior, next);
  }
</script>

<div class="settings">
  <h1>Pengaturan</h1>
  {#if errorMsg}
    <p class="err" role="status">{errorMsg}</p>
  {/if}

  <section class="sec">
    <h2>Tampilan</h2>
    <SettingSegments
      label="Tema"
      groupLabel="Tema aplikasi"
      options={themeOpts}
      value="dark"
      onSelect={() => {}}
    />
  </section>

  <section class="sec">
    <h2>Terminal</h2>
    <SettingSegments
      label="Renderer"
      groupLabel="Renderer terminal"
      options={rendererOpts}
      value={cfg.renderer}
      onSelect={setRenderer}
    />
    <SettingSwitch
      label="Kirim output per frame (16 ms)"
      checked={cfg.frameBatch}
      onToggle={() => toggleBool('frameBatch')}
    />
    <SettingSwitch
      label="Workaround NVIDIA dan Wayland"
      hint="Untuk Linux bila WebGL/DMA-BUF bermasalah (perlu restart)."
      checked={cfg.linuxWorkaround}
      onToggle={() => toggleBool('linuxWorkaround')}
    />
  </section>

  <section class="sec">
    <h2>Lampiran</h2>
    <SettingSwitch
      label="Konversi docx dan xlsx"
      hint="Diubah menjadi teks lokal di .pandora/lampiran."
      checked={cfg.convertOffice}
      onToggle={() => toggleBool('convertOffice')}
    />
    <SettingSwitch
      label="Peringatan file sensitif"
      hint="Tampilkan konfirmasi saat file .env, key, atau kredensial dipilih."
      checked={cfg.warnSensitive}
      onToggle={() => toggleBool('warnSensitive')}
    />
  </section>

  <section class="sec">
    <h2>Core</h2>
    <div class="row">
      <div>
        <span class="label">Proses pandora-core</span>
        <span class="hint">
          {coreStore.model.status ? `Berjalan (PID ${coreStore.model.status.pid})` : 'Terputus'}
        </span>
      </div>
      <button type="button" class="btn" onclick={() => (restartOpen = true)}>Restart core</button>
    </div>
    <SettingSegments
      label="Saat keluar dari app"
      groupLabel="Konfirmasi keluar app"
      options={quitOpts}
      value={cfg.quitBehavior}
      onSelect={setQuit}
    />
  </section>

  <section class="sec">
    <h2>Privasi</h2>
    <SettingSwitch
      label="Telemetri"
      hint="Mati secara default. Tidak ada data yang dikirim ke luar."
      checked={cfg.telemetry}
      onToggle={() => toggleBool('telemetry')}
    />
  </section>

  <RestartCoreDialog
    open={restartOpen}
    onClose={() => (restartOpen = false)}
    onConfirm={() => coreStore.restartCore()}
  />
</div>

<style>
  .settings {
    width: 100%;
    max-width: 760px;
    margin: 0 auto;
    padding: 32px 24px;
    height: 100%;
    overflow: auto;
  }
  h1 {
    margin: 0 0 22px;
    font-size: 28px;
    font-weight: 600;
    letter-spacing: -0.025em;
  }
  .err {
    margin: 0 0 14px;
    color: var(--red);
    font-size: 13px;
  }
  .sec {
    background: var(--side);
    border: 1px solid var(--line);
    border-radius: 14px;
    padding: 16px 18px;
    margin-bottom: 14px;
    display: flex;
    flex-direction: column;
    gap: 14px;
  }
  h2 {
    margin: 0;
    font-size: 12px;
    font-family: var(--font-mono);
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: var(--faint);
  }
  .row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 14px;
    font-size: 13.5px;
  }
  .label {
    display: block;
    color: var(--text);
  }
  .hint {
    display: block;
    color: var(--faint);
    font-size: 12px;
  }
  .btn {
    height: 32px;
    padding: 0 12px;
    border-radius: 8px;
    border: 1px solid var(--line);
    color: var(--text);
    font-size: 12.5px;
  }
  .btn:hover {
    background: var(--hover);
  }
</style>
