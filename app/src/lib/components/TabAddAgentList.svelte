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
  let openSubId = $state<string | null>(null);
</script>

<div class="agent-list">
  {#each agents as ag (ag.id)}
    {@const chatOk = canUseChat(ag).allowed}
    <div class="agent-wrap" role="none" onmouseenter={() => (openSubId = ag.id)}>
      <button
        type="button"
        role="menuitem"
        class="item"
        aria-haspopup="menu"
        aria-expanded={openSubId === ag.id}
        onclick={() => (openSubId = openSubId === ag.id ? null : ag.id)}
      >
        <AgentIcon agent={ag.id} size={16} />
        <span class="item-label">{AGENT_DISPLAY_NAMES[ag.id] ?? ag.name}</span>
        <span class="chev" aria-hidden="true">›</span>
      </button>

      {#if openSubId === ag.id}
        <div class="submenu" role="menu" aria-label="Mode {ag.name}">
          {#if chatOk}
            <button
              type="button"
              role="menuitem"
              class="item"
              onclick={() => onPick(ag.id, 'chat')}
            >
              Chat
            </button>
          {/if}
          <button
            type="button"
            role="menuitem"
            class="item"
            onclick={() => onPick(ag.id, 'terminal')}
          >
            Terminal
          </button>
        </div>
      {/if}
    </div>
  {/each}
</div>

<style>
  .agent-list {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .agent-wrap {
    position: relative;
  }

  .item {
    width: 100%;
    min-height: 32px;
    padding: 6px 10px;
    border-radius: var(--radius-sm);
    color: var(--text);
    font-size: 13px;
    display: flex;
    align-items: center;
    gap: 8px;
    text-align: left;
    transition: background 100ms;
  }

  .item:hover {
    background: var(--hover);
    color: var(--text);
  }

  .item-label {
    flex: 1;
  }

  .chev {
    color: var(--faint);
    font-size: 15px;
  }

  .submenu {
    position: absolute;
    left: calc(100% + 4px);
    top: 0;
    min-width: 140px;
    padding: 4px;
    background: #242424;
    border: 1px solid var(--line-strong);
    border-radius: var(--radius-md);
    box-shadow: var(--shadow-popover);
    z-index: 31;
    animation: pop-in 100ms ease-out;
  }

  @keyframes pop-in {
    from {
      opacity: 0;
      transform: scale(0.98);
    }
    to {
      opacity: 1;
      transform: scale(1);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .submenu {
      animation: none;
    }
  }
</style>
