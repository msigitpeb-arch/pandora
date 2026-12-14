<script lang="ts">
  import { onMount } from 'svelte';
  import { coreCall, hasTauriRuntime } from '$lib/ipc/client';
  import { coreStore } from '$lib/stores/core.svelte';
  import type { AgentInfo } from '$lib/stores/coreLogic';
  import { mergeAgentList } from '$lib/stores/settingsLogic';
  import AgentCard from './AgentCard.svelte';
  import BypassConfirmDialog from './BypassConfirmDialog.svelte';
  import ClaudeChatAckDialog from './ClaudeChatAckDialog.svelte';

  let statusNote = $state('');
  let busyId = $state('');
  let confirmAgent = $state<AgentInfo | null>(null);
  let ackAgent = $state<AgentInfo | null>(null);

  const agents = $derived(mergeAgentList(coreStore.model.agents));
  const tauriRuntime = hasTauriRuntime();

  onMount(() => {
    void Promise.all([coreStore.loadBypassSettings(), coreStore.loadAgentPrefs()]);
  });

  async function saveBypass(agentId: string, next: boolean) {
    statusNote = '';
    try {
      await coreStore.setAgentBypass(agentId, next);
    } catch (err) {
      statusNote = err instanceof Error ? err.message : String(err);
    }
  }

  async function saveOpenIn(agentId: string, mode: 'chat' | 'terminal') {
    statusNote = '';
    try {
      await coreStore.setAgentOpenIn(agentId, mode);
    } catch (err) {
      statusNote = err instanceof Error ? err.message : String(err);
    }
  }

  async function saveChatAck(agentId: string, next: boolean) {
    statusNote = '';
    try {
      await coreStore.setAgentChatAck(agentId, next);
    } catch (err) {
      statusNote = err instanceof Error ? err.message : String(err);
    }
  }

  async function saveDefaultAgent(agentId: string) {
    statusNote = '';
    try {
      await coreStore.setDefaultAgent(agentId);
    } catch (err) {
      statusNote = err instanceof Error ? err.message : String(err);
    }
  }

  function handleToggleAck(agent: AgentInfo) {
    if (agent.chat?.ack) {
      void saveChatAck(agent.id, false);
      return;
    }
    ackAgent = agent;
  }

  function handleToggleBypass(agent: AgentInfo) {
    if (!agent.installed) return;
    if (coreStore.bypassByAgent[agent.id]) {
      void saveBypass(agent.id, false);
      return;
    }
    confirmAgent = agent;
  }

  async function launchTerminal(agentId: string) {
    if (!tauriRuntime) {
      statusNote = 'Mode pratinjau: jalankan lewat app Tauri untuk membuka terminal CLI resmi.';
      return;
    }
    busyId = agentId;
    statusNote = '';
    try {
      await coreCall('agent.start', {
        agent: agentId,
        orchestrator_id: coreStore.activeOrchId
      });
      await coreStore.refreshSnapshot();
      statusNote = `Terminal ${agentId} dijalankan.`;
    } catch (err) {
      statusNote = err instanceof Error ? err.message : String(err);
    } finally {
      busyId = '';
    }
  }
</script>

<div class="agents">
  <header class="head">
    <h1>Agent</h1>
    <p class="sub">Hanya menjalankan CLI resmi milik user. Pandora tidak pernah menyimpan token.</p>
  </header>

  <div class="default-row">
    <label for="default-agent-select">Agent default</label>
    <select
      id="default-agent-select"
      value={coreStore.defaultAgent ?? ''}
      onchange={(e) => void saveDefaultAgent((e.currentTarget as HTMLSelectElement).value)}
    >
      <option value="">Otomatis (agent terakhir / pertama)</option>
      {#each agents as agent (agent.id)}
        <option value={agent.id}>{agent.name}</option>
      {/each}
    </select>
  </div>

  {#if statusNote}
    <p class="note" role="status">{statusNote}</p>
  {/if}

  <div class="grid">
    {#each agents as agent (agent.id)}
      <AgentCard
        {agent}
        bypassEnabled={Boolean(coreStore.bypassByAgent[agent.id])}
        openIn={coreStore.openInByAgent[agent.id] ?? 'terminal'}
        busy={busyId === agent.id}
        {tauriRuntime}
        onToggleBypass={() => handleToggleBypass(agent)}
        onChangeOpenIn={(mode) => void saveOpenIn(agent.id, mode)}
        onToggleAck={() => handleToggleAck(agent)}
        onOpenAckDialog={() => (ackAgent = agent)}
        onLaunch={() => void launchTerminal(agent.id)}
      />
    {/each}
  </div>

  <BypassConfirmDialog
    agent={confirmAgent}
    onClose={() => (confirmAgent = null)}
    onConfirm={() => (confirmAgent ? saveBypass(confirmAgent.id, true) : Promise.resolve())}
  />

  <ClaudeChatAckDialog
    agent={ackAgent}
    onClose={() => (ackAgent = null)}
    onConfirm={() => (ackAgent ? saveChatAck(ackAgent.id, true) : Promise.resolve())}
  />
</div>

<style>
  .agents {
    width: 100%;
    max-width: 1100px;
    margin: 0 auto;
    padding: 32px 24px;
    height: 100%;
    overflow: auto;
  }
  .head {
    margin-bottom: 18px;
  }
  .default-row {
    display: flex;
    align-items: center;
    gap: 12px;
    margin-bottom: 18px;
  }
  .default-row label {
    font-size: 13px;
    color: var(--muted);
  }
  .default-row select {
    background: var(--raised);
    border: 1px solid var(--line-strong);
    border-radius: 10px;
    padding: 7px 12px;
    color: var(--text);
    font-size: 13.5px;
    font-family: inherit;
  }
  h1 {
    margin: 0;
    font-size: 28px;
    font-weight: 600;
    letter-spacing: -0.025em;
  }
  .sub,
  .note {
    margin: 6px 0 0;
    color: var(--muted);
    font-size: 13.5px;
  }
  .note {
    margin-bottom: 14px;
    font-family: var(--font-mono);
    font-size: 12px;
    color: var(--text);
  }
  .grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(290px, 1fr));
    grid-auto-rows: 1fr;
    gap: 14px;
  }
</style>
