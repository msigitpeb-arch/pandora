<script lang="ts">
  import { onMount } from 'svelte';
  import { coreCall, hasTauriRuntime, openExternalUrl } from '$lib/ipc/client';
  import { coreStore } from '$lib/stores/core.svelte';
  import type { AgentInfo } from '$lib/stores/coreLogic';
  import { mergeAgentList } from '$lib/stores/settingsLogic';
  import AgentsGroup from './AgentsGroup.svelte';
  import AgentsHeader from './AgentsHeader.svelte';
  import BypassConfirmDialog from './BypassConfirmDialog.svelte';
  import ClaudeChatAckDialog from './ClaudeChatAckDialog.svelte';

  let statusNote = $state('');
  let busyId = $state('');
  let detecting = $state(false);
  let confirmAgent = $state<AgentInfo | null>(null);
  let ackAgent = $state<AgentInfo | null>(null);

  const agents = $derived(mergeAgentList(coreStore.model.agents));
  const installedAgents = $derived(agents.filter((a) => a.installed));
  const availableAgents = $derived(agents.filter((a) => !a.installed));
  const tauriRuntime = hasTauriRuntime();

  onMount(() => {
    void refreshAgents();
  });

  async function refreshAgents() {
    detecting = true;
    statusNote = '';
    try {
      await Promise.all([coreStore.loadBypassSettings(), coreStore.loadAgentPrefs()]);
      if (tauriRuntime && coreStore.model.connection === 'connected') {
        await coreStore.refreshSnapshot();
      }
    } catch (err) {
      statusNote = err instanceof Error ? err.message : String(err);
    } finally {
      detecting = false;
    }
  }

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

  async function openDocs(agent: AgentInfo) {
    if (!agent.docs_url) return;
    statusNote = '';
    try {
      await openExternalUrl(agent.docs_url);
    } catch (err) {
      statusNote = err instanceof Error ? err.message : String(err);
    }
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
  <AgentsHeader
    {detecting}
    {agents}
    defaultAgent={coreStore.defaultAgent}
    {statusNote}
    onRefresh={() => void refreshAgents()}
    onSelectDefault={(id) => void saveDefaultAgent(id)}
  />

  <AgentsGroup
    title="Terpasang"
    agents={installedAgents}
    emptyText="Belum ada CLI agent yang terdeteksi di PATH."
    {busyId}
    {tauriRuntime}
    bypassByAgent={coreStore.bypassByAgent}
    openInByAgent={coreStore.openInByAgent}
    onToggleBypass={handleToggleBypass}
    onChangeOpenIn={(id, mode) => void saveOpenIn(id, mode)}
    onToggleAck={handleToggleAck}
    onOpenAckDialog={(agent) => (ackAgent = agent)}
    onOpenDocs={(agent) => void openDocs(agent)}
    onLaunch={(id) => void launchTerminal(id)}
  />

  {#if availableAgents.length > 0}
    <AgentsGroup
      title="Tersedia untuk dipasang"
      agents={availableAgents}
      {busyId}
      {tauriRuntime}
      bypassByAgent={coreStore.bypassByAgent}
      openInByAgent={coreStore.openInByAgent}
      onToggleBypass={handleToggleBypass}
      onChangeOpenIn={(id, mode) => void saveOpenIn(id, mode)}
      onToggleAck={handleToggleAck}
      onOpenAckDialog={(agent) => (ackAgent = agent)}
      onOpenDocs={(agent) => void openDocs(agent)}
      onLaunch={(id) => void launchTerminal(id)}
    />
  {/if}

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
</style>
