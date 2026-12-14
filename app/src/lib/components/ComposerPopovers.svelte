<script lang="ts">
  import { pop } from '$lib/motion/transitions';

  interface AgentChoice {
    id: string;
    label: string;
  }

  interface Props {
    menuItems: string[];
    agentMenuOpen: boolean;
    orchCode: string;
    otherAgents: AgentChoice[];
    onPickMenu: (item: string) => void;
    onPickAgent: (agentId: string) => void;
  }

  let { menuItems, agentMenuOpen, orchCode, otherAgents, onPickMenu, onPickAgent }: Props =
    $props();
</script>

{#if menuItems.length > 0}
  <div class="popover" role="listbox" aria-label="Saran ketik" transition:pop={{ side: 'bottom' }}>
    {#each menuItems as item (item)}
      <button type="button" class="pop-item mono" onclick={() => onPickMenu(item)}>{item}</button>
    {/each}
  </div>
{/if}

{#if agentMenuOpen}
  <div
    class="popover"
    role="menu"
    aria-label="Ganti agent orchestrator"
    transition:pop={{ side: 'bottom' }}
  >
    <div class="pop-head">Ganti agent {orchCode} ke</div>
    {#each otherAgents as ag (ag.id)}
      <button type="button" role="menuitem" class="pop-item" onclick={() => onPickAgent(ag.id)}>
        {ag.label}
      </button>
    {/each}
  </div>
{/if}

<style>
  .popover {
    width: 280px;
    background: var(--raised);
    border: 1px solid var(--line-strong);
    border-radius: var(--radius-md);
    padding: 4px;
    margin-bottom: 6px;
    box-shadow: var(--shadow-popover);
  }
  .pop-head {
    padding: 6px 10px 4px;
    font-size: 11.5px;
    color: var(--faint);
  }
  .pop-item {
    display: block;
    width: 100%;
    text-align: left;
    background: transparent;
    border: none;
    color: var(--text);
    padding: 7px 10px;
    border-radius: 9px;
    font-size: 13px;
    font-family: inherit;
  }
  .pop-item.mono {
    font-family: var(--font-mono);
    font-size: 12.5px;
  }
  .pop-item:hover {
    background: var(--hover);
  }
</style>
