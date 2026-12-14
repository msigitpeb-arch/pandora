<script lang="ts">
  import { coreStore } from '$lib/stores/core.svelte';
  import type { AppSettings } from '$lib/stores/settingsLogic';
  import { matchesSettingLabel, type SettingsSectionMeta } from '$lib/stores/settingsViewLogic';
  import SettingSegments from './SettingSegments.svelte';
  import SettingSwitch from './SettingSwitch.svelte';

  type BoolField =
    'frameBatch' | 'linuxWorkaround' | 'convertOffice' | 'warnSensitive' | 'telemetry';

  let {
    sec,
    query,
    cfg,
    onSetQuit,
    onSetRenderer,
    onToggleBool,
    onOpenRestart
  }: {
    sec: SettingsSectionMeta;
    query: string;
    cfg: AppSettings;
    onSetQuit: (id: string) => void;
    onSetRenderer: (id: string) => void;
    onToggleBool: (field: BoolField) => void;
    onOpenRestart: () => void;
  } = $props();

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
</script>

<section class="sec" id="settings-sec-{sec.id}">
  <div class="sec-head">
    <h2>{sec.title}</h2>
    <p class="sec-desc">{sec.description}</p>
  </div>
  <div class="sec-rows">
    {#if sec.id === 'umum'}
      {#if matchesSettingLabel('Tema', sec.title, query)}
        <SettingSegments
          label="Tema"
          groupLabel="Tema aplikasi"
          options={themeOpts}
          value="dark"
          onSelect={() => {}}
        />
      {/if}
      {#if matchesSettingLabel('Saat keluar dari app', sec.title, query)}
        <SettingSegments
          label="Saat keluar dari app"
          groupLabel="Konfirmasi keluar app"
          options={quitOpts}
          value={cfg.quitBehavior}
          onSelect={onSetQuit}
        />
      {/if}
    {:else if sec.id === 'chat'}
      {#if matchesSettingLabel('Konversi docx dan xlsx', sec.title, query)}
        <SettingSwitch
          label="Konversi docx dan xlsx"
          hint="Diubah menjadi teks lokal di .pandora/lampiran."
          checked={cfg.convertOffice}
          onToggle={() => onToggleBool('convertOffice')}
        />
      {/if}
      {#if matchesSettingLabel('Peringatan file sensitif', sec.title, query)}
        <SettingSwitch
          label="Peringatan file sensitif"
          hint="Tampilkan konfirmasi saat file .env, key, atau kredensial dipilih."
          checked={cfg.warnSensitive}
          onToggle={() => onToggleBool('warnSensitive')}
        />
      {/if}
    {:else if sec.id === 'terminal'}
      {#if matchesSettingLabel('Renderer', sec.title, query)}
        <SettingSegments
          label="Renderer"
          groupLabel="Renderer terminal"
          options={rendererOpts}
          value={cfg.renderer}
          onSelect={onSetRenderer}
        />
      {/if}
      {#if matchesSettingLabel('Kirim output per frame (16 ms)', sec.title, query)}
        <SettingSwitch
          label="Kirim output per frame (16 ms)"
          checked={cfg.frameBatch}
          onToggle={() => onToggleBool('frameBatch')}
        />
      {/if}
      {#if matchesSettingLabel('Workaround NVIDIA dan Wayland', sec.title, query)}
        <SettingSwitch
          label="Workaround NVIDIA dan Wayland"
          hint="Untuk Linux bila WebGL/DMA-BUF bermasalah (perlu restart)."
          checked={cfg.linuxWorkaround}
          onToggle={() => onToggleBool('linuxWorkaround')}
        />
      {/if}
    {:else if sec.id === 'privasi'}
      {#if matchesSettingLabel('Telemetri', sec.title, query)}
        <SettingSwitch
          label="Telemetri"
          hint="Mati secara default. Tidak ada data yang dikirim ke luar."
          checked={cfg.telemetry}
          onToggle={() => onToggleBool('telemetry')}
        />
      {/if}
    {:else if sec.id === 'lanjutan'}
      <div class="row">
        <div>
          <span class="label">Proses pandora-core</span>
          <span class="hint">
            {coreStore.model.status ? `Berjalan (PID ${coreStore.model.status.pid})` : 'Terputus'}
          </span>
        </div>
        <button type="button" class="btn" onclick={onOpenRestart}>Restart core</button>
      </div>
    {/if}
  </div>
</section>

<style>
  .sec {
    padding: 18px 0;
    border-top: 1px solid var(--line);
    display: flex;
    flex-direction: column;
    gap: 14px;
  }
  .sec-head {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  h2 {
    margin: 0;
    font-size: 15px;
    font-weight: 600;
    color: var(--text);
  }
  .sec-desc {
    margin: 0;
    font-size: 12.5px;
    color: var(--muted);
  }
  .sec-rows {
    display: flex;
    flex-direction: column;
    gap: 14px;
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
    border-radius: var(--radius-sm);
    border: 1px solid var(--line-strong);
    background: var(--field);
    color: var(--text);
    font-size: 12.5px;
  }
  .btn:hover {
    background: var(--hover);
  }
</style>
