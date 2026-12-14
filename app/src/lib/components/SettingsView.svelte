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
  import {
    SETTINGS_SECTIONS,
    matchesSettingsQuery,
    type SettingsSectionId
  } from '$lib/stores/settingsViewLogic';
  import type { RendererPreference } from '$lib/terminal/renderer';
  import RestartCoreDialog from './RestartCoreDialog.svelte';
  import SettingsNav from './SettingsNav.svelte';
  import SettingsSections from './SettingsSections.svelte';

  let cfg = $state<AppSettings>({ ...DEFAULT_APP_SETTINGS });
  let restartOpen = $state(false);
  let errorMsg = $state('');
  let query = $state('');
  let activeNav = $state<SettingsSectionId>('umum');
  let rightPaneEl: HTMLDivElement | undefined = $state();

  const visibleNav = $derived(SETTINGS_SECTIONS.filter((s) => matchesSettingsQuery(s, query)));
  const visibleContent = $derived(visibleNav.filter((s) => !s.actionOnly));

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

  function handleNavClick(id: SettingsSectionId) {
    if (id === 'agent') {
      coreStore.setPage('agents');
      return;
    }
    activeNav = id;
    rightPaneEl
      ?.querySelector(`#settings-sec-${id}`)
      ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
</script>

<div class="settings-layout">
  <SettingsNav bind:query {visibleNav} {activeNav} onSelect={handleNavClick} />

  <div class="content-col" bind:this={rightPaneEl}>
    <div class="content-inner">
      <h1>Pengaturan</h1>
      {#if errorMsg}
        <p class="err" role="status">{errorMsg}</p>
      {/if}

      {#if visibleContent.length === 0}
        <p class="empty">Tidak ada pengaturan yang cocok dengan "{query}".</p>
      {:else}
        {#each visibleContent as sec (sec.id)}
          <SettingsSections
            {sec}
            {query}
            {cfg}
            onSetQuit={setQuit}
            onSetRenderer={setRenderer}
            onToggleBool={toggleBool}
            onOpenRestart={() => (restartOpen = true)}
          />
        {/each}
      {/if}
    </div>
  </div>

  <RestartCoreDialog
    open={restartOpen}
    onClose={() => (restartOpen = false)}
    onConfirm={() => coreStore.restartCore()}
  />
</div>

<style>
  .settings-layout {
    display: flex;
    height: 100%;
    min-height: 0;
    animation: settings-enter 180ms ease-out;
  }
  @keyframes settings-enter {
    from {
      opacity: 0;
      transform: translateY(8px);
    }
    to {
      opacity: 1;
      transform: translateY(0);
    }
  }
  .content-col {
    flex: 1;
    min-width: 0;
    overflow: auto;
    padding: 28px 32px;
  }
  .content-inner {
    max-width: 680px;
    margin: 0 auto;
  }
  h1 {
    margin: 0 0 20px;
    font-size: 24px;
    font-weight: 600;
    letter-spacing: -0.02em;
  }
  .err {
    margin: 0 0 14px;
    color: var(--red);
    font-size: 13px;
  }
  .empty {
    color: var(--faint);
    font-size: 13px;
  }
  @media (prefers-reduced-motion: reduce) {
    .settings-layout {
      animation: none;
    }
  }
</style>
