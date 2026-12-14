<script lang="ts">
  import type { AgentInfo } from '$lib/stores/coreLogic';
  import { agentMonogram, agentStatusInfo, extractAgentVersion } from '$lib/stores/settingsLogic';
  import AgentChatSettings from './AgentChatSettings.svelte';
  import SettingSwitch from './SettingSwitch.svelte';

  let {
    agent,
    bypassEnabled,
    openIn,
    busy,
    tauriRuntime,
    onToggleBypass,
    onChangeOpenIn,
    onToggleAck,
    onOpenAckDialog,
    onLaunch
  }: {
    agent: AgentInfo;
    bypassEnabled: boolean;
    openIn: 'chat' | 'terminal';
    busy: boolean;
    tauriRuntime: boolean;
    onToggleBypass: () => void;
    onChangeOpenIn: (mode: 'chat' | 'terminal') => void;
    onToggleAck: () => void;
    onOpenAckDialog: () => void;
    onLaunch: () => void;
  } = $props();

  const version = $derived(extractAgentVersion(agent.version));
  const status = $derived(agentStatusInfo(agent));
</script>

<article class="card">
  <div class="top">
    <span class="mono-badge" aria-hidden="true">{agentMonogram(agent.id)}</span>
    <div class="title-col">
      <div class="title-row">
        <h2>{agent.name}</h2>
        {#if version}
          <span class="ver" title={agent.version ?? undefined}>{version}</span>
        {/if}
      </div>
      <p class="path" class:mismatch={status.mismatch} title={agent.version ?? undefined}>
        {agent.id} · {status.text}
      </p>
    </div>
  </div>

  <dl class="facts">
    <div>
      <dt>Login</dt>
      <dd>Dikelola CLI</dd>
    </div>
    <div>
      <dt>Deteksi status</dt>
      <dd>{agent.id === 'claude' ? 'Pola vt100 + Hook opsional' : 'Pola terminal (vt100)'}</dd>
    </div>
  </dl>

  <SettingSwitch
    label="Bypass izin"
    checked={bypassEnabled}
    disabled={!agent.installed}
    amber={true}
    onToggle={onToggleBypass}
  />

  {#if bypassEnabled}
    <p class="warn" role="alert">
      Bypass aktif: perintah jalan tanpa izin. Hanya untuk folder sandbox.
    </p>
  {/if}

  <AgentChatSettings {agent} {openIn} {onChangeOpenIn} {onToggleAck} {onOpenAckDialog} />

  <button
    type="button"
    class="open-btn"
    disabled={busy || (tauriRuntime && !agent.installed)}
    onclick={onLaunch}
  >
    Buka terminal {agent.id}
  </button>
</article>

<style>
  .card {
    background: var(--side);
    border: 1px solid var(--line);
    border-radius: 16px;
    padding: 18px;
    display: flex;
    flex-direction: column;
    gap: 14px;
    height: 100%;
  }
  .top {
    display: flex;
    align-items: center;
    gap: 12px;
  }
  .title-col {
    min-width: 0;
    flex: 1;
  }
  .title-row {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 8px;
  }
  .mono-badge {
    width: 36px;
    height: 36px;
    border-radius: 10px;
    background: var(--raised);
    border: 1px solid var(--line);
    display: grid;
    place-items: center;
    font-family: var(--font-mono);
    font-weight: 600;
    flex-shrink: 0;
  }
  h2 {
    margin: 0;
    font-size: 15px;
    font-weight: 600;
  }
  .ver {
    font-family: var(--font-mono);
    font-size: 11.5px;
    color: var(--muted);
    white-space: nowrap;
  }
  .path {
    margin: 2px 0 0;
    color: var(--faint);
    font-family: var(--font-mono);
    font-size: 11.5px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .path.mismatch {
    color: var(--amber);
    white-space: normal;
  }
  .facts {
    margin: 0;
    display: flex;
    flex-direction: column;
    gap: 6px;
    font-size: 12.5px;
  }
  .facts div {
    display: flex;
    justify-content: space-between;
    gap: 8px;
  }
  dt {
    color: var(--faint);
  }
  dd {
    margin: 0;
    color: var(--text-body);
  }
  .warn {
    margin: 0;
    padding: 8px 10px;
    border-radius: 10px;
    background: var(--amber-bg);
    border: 1px solid var(--amber-line);
    color: var(--amber);
    font-size: 11.5px;
  }
  .open-btn {
    margin-top: auto;
    height: 34px;
    border-radius: 9px;
    border: 1px solid var(--line);
    color: var(--text);
    font-size: 12.5px;
  }
  .open-btn:hover:not(:disabled) {
    background: var(--hover);
  }
  .open-btn:disabled {
    opacity: 0.45;
  }
</style>
