<script lang="ts">
  import AgentIcon from '$lib/components/AgentIcon.svelte';
  import type { AgentInfo } from '$lib/stores/coreLogic';
  import { canUseChat } from '$lib/stores/nameLogic';
  import { AGENT_DISPLAY_NAMES } from '$lib/stores/sidebarLogic';

  interface Props {
    agents: AgentInfo[];
    onPick: (agentId: string, openIn: 'chat' | 'terminal') => void;
  }

  let { agents, onPick }: Props = $props();
</script>

<div class="agent-list">
  {#each agents as ag (ag.id)}
    {@const name = AGENT_DISPLAY_NAMES[ag.id] ?? ag.name}
    {@const chatOk = canUseChat(ag).allowed}
    {#if !ag.installed}
      <button type="button" role="menuitem" class="item disabled" disabled>
        <AgentIcon agent={ag.id} size={15} />
        <span class="item-label">{name}</span>
        <span class="uninstalled">Belum terpasang</span>
      </button>
    {:else}
      {#if chatOk}
        <button type="button" role="menuitem" class="item" onclick={() => onPick(ag.id, 'chat')}>
          <AgentIcon agent={ag.id} size={15} />
          <span class="item-label">Mulai chat dengan {name}</span>
        </button>
      {/if}
      <button type="button" role="menuitem" class="item" onclick={() => onPick(ag.id, 'terminal')}>
        <AgentIcon agent={ag.id} size={15} />
        <span class="item-label">Jalankan {name} di terminal baru</span>
      </button>
    {/if}
  {/each}
</div>

<style>
  .agent-list {
    display: flex;
    flex-direction: column;
    gap: 2px;
    max-height: 240px;
    overflow: auto;
  }

  .item {
    width: 100%;
    min-height: 30px;
    padding: 5px 10px;
    border-radius: var(--radius-sm);
    color: var(--text);
    font-size: 12.5px;
    display: flex;
    align-items: center;
    gap: 8px;
    text-align: left;
    transition: background 100ms;
  }

  .item:hover:not(:disabled) {
    background: var(--hover);
    color: var(--text);
  }

  .item.disabled {
    opacity: 0.55;
    cursor: not-allowed;
    color: var(--muted);
  }

  .item-label {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .uninstalled {
    font-size: 11px;
    color: var(--faint);
    flex: none;
  }
</style>
