<script lang="ts">
  import { onMount } from 'svelte';
  import { coreCall, hasTauriRuntime } from '$lib/ipc/client';
  import { coreStore } from '$lib/stores/core.svelte';
  import type { AgentInfo } from '$lib/stores/coreLogic';
  import { mergeAgentList } from '$lib/stores/settingsLogic';
  import AgentCard from './AgentCard.svelte';
  import BypassConfirmDialog from './BypassConfirmDialog.svelte';

  let statusNote = $state('');
  let busyId = $state('');
  let confirmAgent = $state<AgentInfo | null>(null);

  const agents = $derived(mergeAgentList(coreStore.model.agents));
  const tauriRuntime = hasTauriRuntime();

  onMount(() => {
    void coreStore.loadBypassSettings();
  });

  async function saveBypass(agentId: string, next: boolean) {
    statusNote = '';
    try {
      await coreStore.setAgentBypass(agentId, next);
    } catch (err) {
      statusNote = err instanceof Error ? err.message : String(err);
    }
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

  {#if statusNote}
    <p class="note" role="status">{statusNote}</p>
  {/if}

  <div class="grid">
    {#each agents as agent (agent.id)}
      <AgentCard
        {agent}
        bypassEnabled={Boolean(coreStore.bypassByAgent[agent.id])}
        busy={busyId === agent.id}
        {tauriRuntime}
        onToggleBypass={() => handleToggleBypass(agent)}
        onLaunch={() => void launchTerminal(agent.id)}
      />
    {/each}
  </div>

  <BypassConfirmDialog
    agent={confirmAgent}
    onClose={() => (confirmAgent = null)}
    onConfirm={() => (confirmAgent ? saveBypass(confirmAgent.id, true) : Promise.resolve())}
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
    margin-bottom: 22px;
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
