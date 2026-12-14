<script lang="ts">
  import { ChevronDown, Terminal } from '@lucide/svelte';
  import AgentIcon from '$lib/components/AgentIcon.svelte';

  interface Props {
    selectedAgent: string;
    agentName: string;
    model: string;
    effortLabel: string | null;
    openIn: 'chat' | 'terminal';
    chatAllowed: boolean;
    pickerOpen: boolean;
    onTogglePicker: () => void;
    onToggleOpenIn: () => void;
  }

  let {
    selectedAgent,
    agentName,
    model,
    effortLabel,
    openIn,
    chatAllowed,
    pickerOpen,
    onTogglePicker,
    onToggleOpenIn
  }: Props = $props();
</script>

<div class="select-box">
  <button type="button" class="select-trigger" aria-expanded={pickerOpen} onclick={onTogglePicker}>
    <AgentIcon agent={selectedAgent} size={16} />
    <span class="agent-summary">
      <strong>{agentName}</strong>
      {#if model}<span class="meta">· {model}</span>{/if}
      {#if effortLabel}<span class="meta">· {effortLabel}</span>{/if}
    </span>
  </button>

  <button
    type="button"
    class="mode-btn"
    class:terminal={openIn === 'terminal'}
    aria-label={openIn === 'terminal'
      ? 'Buka di Terminal (klik untuk Chat)'
      : 'Buka di Chat (klik untuk Terminal)'}
    title={openIn === 'terminal' ? 'Mode Terminal' : 'Mode Chat'}
    disabled={!chatAllowed && openIn === 'terminal'}
    onclick={onToggleOpenIn}
  >
    <Terminal size={14} strokeWidth={1.75} aria-hidden="true" />
  </button>

  <button
    type="button"
    class="chev-btn"
    aria-label="Pilih agent dan model"
    onclick={onTogglePicker}
  >
    <ChevronDown size={14} strokeWidth={1.75} aria-hidden="true" />
  </button>
</div>

<style>
  .select-box {
    height: 36px;
    display: flex;
    align-items: center;
    background: var(--field);
    border: 1px solid var(--line-strong);
    border-radius: 8px;
    padding: 0 6px 0 12px;
    gap: 4px;
  }

  .select-trigger {
    flex: 1;
    min-width: 0;
    height: 100%;
    display: flex;
    align-items: center;
    gap: 8px;
    text-align: left;
  }

  .agent-summary {
    font-size: 13.5px;
    color: var(--text);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .meta {
    color: var(--muted);
  }

  .mode-btn,
  .chev-btn {
    width: 26px;
    height: 26px;
    border-radius: 6px;
    color: var(--muted);
    display: flex;
    align-items: center;
    justify-content: center;
    flex: none;
  }

  .mode-btn.terminal {
    background: var(--hover);
    color: var(--text);
  }

  .mode-btn:hover:not(:disabled),
  .chev-btn:hover {
    background: var(--hover);
    color: var(--text);
  }
</style>
