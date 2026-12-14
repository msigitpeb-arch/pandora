<script lang="ts">
  import { ChevronDown, Plus, Shield } from '@lucide/svelte';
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
    <Plus size={16} strokeWidth={1.75} aria-hidden="true" />
  </button>

  <span
    class="shield-badge"
    class:amber={bypassActive}
    title={bypassActive ? 'Izin bypass aktif' : 'Izin manual'}
    aria-label={bypassActive ? 'Izin bypass aktif' : 'Izin manual'}
  >
    <Shield size={16} strokeWidth={1.75} aria-hidden="true" />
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
      <span class="chev" aria-hidden="true">
        <ChevronDown size={12} strokeWidth={1.75} />
      </span>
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
    display: inline-flex;
    flex-shrink: 0;
  }
  .icon-btn:disabled,
  .agent-btn:disabled,
  .pill-btn:disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }
</style>
