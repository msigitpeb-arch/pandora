<script lang="ts">
  interface Props {
    agentName: string;
    agentMenuOpen: boolean;
    bypassActive: boolean;
    disabled: boolean;
    busy: boolean;
    chatMode?: boolean;
    sessionBusy?: boolean;
    modelLabel?: string | null;
    modelMenuOpen?: boolean;
    onOpenAttach: () => void;
    onToggleAgentMenu: () => void;
    onPickModelCmd: () => void;
    onToggleModelMenu?: () => void;
    onCancel?: () => void;
  }

  let {
    agentName,
    agentMenuOpen,
    bypassActive,
    disabled,
    busy,
    chatMode = false,
    sessionBusy = false,
    modelLabel = null,
    modelMenuOpen = false,
    onOpenAttach,
    onToggleAgentMenu,
    onPickModelCmd,
    onToggleModelMenu,
    onCancel
  }: Props = $props();
</script>

<div class="toolbar">
  <button
    type="button"
    class="tool-btn"
    aria-label="Lampirkan file"
    {disabled}
    onclick={onOpenAttach}
  >
    +
  </button>
  <button
    type="button"
    class="agent-btn"
    aria-haspopup="menu"
    aria-expanded={agentMenuOpen}
    {disabled}
    onclick={onToggleAgentMenu}
  >
    {agentName} ▾
  </button>
  <span class="perm-note" class:amber={bypassActive}>
    {bypassActive ? 'Bypass aktif' : 'Izin manual'}
  </span>
  <div class="spacer"></div>
  {#if chatMode}
    {#if modelLabel}
      <button
        type="button"
        class="model-btn"
        aria-haspopup="dialog"
        aria-expanded={modelMenuOpen}
        {disabled}
        onclick={() => onToggleModelMenu?.()}
      >
        {modelLabel} ▾
      </button>
    {/if}
  {:else}
    <button
      type="button"
      class="model-btn"
      {disabled}
      title="Kirim /model ke CLI"
      onclick={onPickModelCmd}
    >
      /model · CLI
    </button>
  {/if}
  {#if chatMode && sessionBusy}
    <button
      type="button"
      class="send-btn stop-btn"
      aria-label="Hentikan"
      {disabled}
      onclick={() => onCancel?.()}
    >
      <span class="stop-sq" aria-hidden="true"></span>
    </button>
  {:else}
    <button type="submit" class="send-btn" aria-label="Kirim" disabled={busy || disabled}>↑</button>
  {/if}
</div>

<style>
  .toolbar {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .tool-btn,
  .agent-btn {
    height: 32px;
    background: transparent;
    border: 1px solid var(--line-strong);
    color: var(--text);
    border-radius: var(--radius-pill);
    font-family: inherit;
  }
  .tool-btn {
    width: 32px;
    color: var(--text-body);
    font-size: 17px;
  }
  .agent-btn {
    padding: 0 12px;
    font-size: 12.5px;
  }
  .tool-btn:hover:not(:disabled),
  .agent-btn:hover:not(:disabled) {
    background: var(--hover);
  }
  .perm-note {
    font-size: 12px;
    color: var(--faint);
  }
  .perm-note.amber {
    color: var(--amber);
  }
  .spacer {
    flex: 1;
  }
  .model-btn {
    height: 32px;
    background: transparent;
    border: none;
    color: var(--muted);
    padding: 0 8px;
    font-size: 12px;
    font-family: var(--font-mono);
  }
  .model-btn:hover:not(:disabled) {
    color: var(--text);
  }
  .send-btn {
    width: 34px;
    height: 34px;
    border-radius: 50%;
    background: var(--accent);
    border: none;
    color: var(--accent-ink);
    font-size: 16px;
    font-weight: 600;
  }
  .send-btn:hover:not(:disabled) {
    background: var(--accent-hover);
  }
  .stop-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
  }
  .stop-sq {
    width: 10px;
    height: 10px;
    border-radius: 2px;
    background: var(--accent-ink);
  }
  .tool-btn:disabled,
  .agent-btn:disabled,
  .model-btn:disabled,
  .send-btn:disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }
</style>
