<script lang="ts">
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
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="1.75"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <polyline points="4 17 10 11 4 5"></polyline>
      <line x1="12" y1="19" x2="20" y2="19"></line>
    </svg>
  </button>

  <button
    type="button"
    class="chev-btn"
    aria-label="Pilih agent dan model"
    onclick={onTogglePicker}
  >
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="1.75"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <path d="m6 9 6 6 6-6"></path>
    </svg>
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
