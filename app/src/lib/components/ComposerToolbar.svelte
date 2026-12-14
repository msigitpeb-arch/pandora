<script lang="ts">
  import AgentIcon from '$lib/components/AgentIcon.svelte';
  import ComposerSendButton from '$lib/components/ComposerSendButton.svelte';

  interface Props {
    agentId: string;
    agentName: string;
    agentMenuOpen: boolean;
    bypassActive: boolean;
    disabled: boolean;
    busy: boolean;
    chatMode?: boolean;
    sessionBusy?: boolean;
    pillModel?: string | null;
    pillEffort?: string | null;
    modelMenuOpen?: boolean;
    onOpenAttach: () => void;
    onToggleAgentMenu: () => void;
    onPickModelCmd: () => void;
    onToggleModelMenu?: () => void;
    onCancel?: () => void;
  }

  let {
    agentId,
    agentName,
    agentMenuOpen,
    bypassActive,
    disabled,
    busy,
    chatMode = false,
    sessionBusy = false,
    pillModel = null,
    pillEffort = null,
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
    class="icon-btn"
    aria-label="Lampirkan file"
    title="Lampirkan file"
    {disabled}
    onclick={onOpenAttach}
  >
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="1.75"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <path d="M5 12h14" /><path d="M12 5v14" />
    </svg>
  </button>

  <span
    class="shield-badge"
    class:amber={bypassActive}
    title={bypassActive ? 'Izin bypass aktif' : 'Izin manual'}
    aria-label={bypassActive ? 'Izin bypass aktif' : 'Izin manual'}
  >
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="1.75"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <path
        d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"
      />
    </svg>
  </span>

  {#if !chatMode}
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
  {/if}

  <div class="spacer"></div>

  {#if chatMode}
    <button
      type="button"
      class="pill-btn"
      aria-label="Pilih model"
      aria-haspopup="dialog"
      aria-expanded={modelMenuOpen}
      {disabled}
      onclick={() => onToggleModelMenu?.()}
    >
      <AgentIcon agent={agentId} size={14} />
      <strong class="pill-model">{pillModel ?? agentName}</strong>
      {#if pillEffort}
        <span class="pill-eff">{pillEffort}</span>
      {/if}
      <svg
        class="chev"
        width="12"
        height="12"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="1.75"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
      >
        <path d="m6 9 6 6 6-6" />
      </svg>
    </button>
  {:else}
    <button
      type="button"
      class="pill-btn"
      {disabled}
      title="Kirim /model ke CLI"
      onclick={onPickModelCmd}
    >
      /model · CLI
    </button>
  {/if}

  <ComposerSendButton showStop={chatMode && sessionBusy} {disabled} {busy} {onCancel} />
</div>

<style>
  .toolbar {
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .icon-btn,
  .shield-badge {
    width: 32px;
    height: 32px;
    border-radius: var(--radius-sm);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    color: var(--muted);
  }
  .icon-btn:hover:not(:disabled) {
    background: var(--hover);
    color: var(--text);
  }
  .shield-badge.amber {
    color: var(--amber);
  }
  .agent-btn {
    height: 30px;
    padding: 0 10px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--line-strong);
    color: var(--text);
    font-size: 12.5px;
  }
  .agent-btn:hover:not(:disabled) {
    background: var(--hover);
  }
  .spacer {
    flex: 1;
  }
  .pill-btn {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 32px;
    padding: 0 10px;
    border-radius: var(--radius-sm);
    color: var(--muted);
    font-size: 13px;
  }
  .pill-btn:hover:not(:disabled) {
    background: var(--hover);
    color: var(--text);
  }
  .pill-model {
    font-weight: 600;
    color: var(--text);
  }
  .pill-eff {
    color: var(--muted);
  }
  .chev {
    color: var(--faint);
    flex-shrink: 0;
  }
  .icon-btn:disabled,
  .agent-btn:disabled,
  .pill-btn:disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }
</style>
