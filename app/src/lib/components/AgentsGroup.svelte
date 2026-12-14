<script lang="ts">
  import type { AgentInfo } from '$lib/stores/coreLogic';
  import AgentCard from './AgentCard.svelte';

  let {
    title,
    agents,
    emptyText = '',
    busyId,
    tauriRuntime,
    bypassByAgent,
    openInByAgent,
    onToggleBypass,
    onChangeOpenIn,
    onToggleAck,
    onOpenAckDialog,
    onOpenDocs,
    onLaunch
  }: {
    title: string;
    agents: AgentInfo[];
    emptyText?: string;
    busyId: string;
    tauriRuntime: boolean;
    bypassByAgent: Record<string, boolean>;
    openInByAgent: Record<string, 'chat' | 'terminal'>;
    onToggleBypass: (agent: AgentInfo) => void;
    onChangeOpenIn: (agentId: string, mode: 'chat' | 'terminal') => void;
    onToggleAck: (agent: AgentInfo) => void;
    onOpenAckDialog: (agent: AgentInfo) => void;
    onOpenDocs: (agent: AgentInfo) => void;
    onLaunch: (agentId: string) => void;
  } = $props();
</script>

<section class="group">
  <h2>{title} ({agents.length})</h2>
  {#if agents.length === 0}
    {#if emptyText}
      <p class="empty">{emptyText}</p>
    {/if}
  {:else}
    <div class="grid">
      {#each agents as agent (agent.id)}
        <AgentCard
          {agent}
          bypassEnabled={Boolean(bypassByAgent[agent.id])}
          openIn={openInByAgent[agent.id] ?? 'terminal'}
          busy={busyId === agent.id}
          {tauriRuntime}
          onToggleBypass={() => onToggleBypass(agent)}
          onChangeOpenIn={(mode) => onChangeOpenIn(agent.id, mode)}
          onToggleAck={() => onToggleAck(agent)}
          onOpenAckDialog={() => onOpenAckDialog(agent)}
          onOpenDocs={() => onOpenDocs(agent)}
          onLaunch={() => onLaunch(agent.id)}
        />
      {/each}
    </div>
  {/if}
</section>

<style>
  .group {
    margin-bottom: 24px;
  }
  .group h2 {
    margin: 0 0 12px;
    font-size: 15px;
    font-weight: 600;
    color: var(--text);
  }
  .empty {
    margin: 0;
    color: var(--faint);
    font-size: 13px;
  }
  .grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(290px, 1fr));
    grid-auto-rows: 1fr;
    gap: 14px;
  }
</style>
