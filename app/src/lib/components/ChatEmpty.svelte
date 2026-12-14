<script lang="ts">
  import { MessageSquare } from '@lucide/svelte';

  interface Props {
    disabled?: boolean;
    agentName?: string;
    canCreateOrch?: boolean;
    onPickSuggestion?: (text: string) => void;
    onOpenNewOrch?: () => void;
  }

  let { disabled = false, agentName, canCreateOrch = false, onOpenNewOrch }: Props = $props();
</script>

<div class="empty">
  <div class="icon-box" aria-hidden="true">
    <MessageSquare size={32} strokeWidth={1.75} />
  </div>
  <h2 class="title">
    {agentName ? `Mulai chat dengan ${agentName}` : 'Mulai chat baru'}
  </h2>
  <p class="lead">Kirim pesan untuk memberi tugas ke orchestrator di worktree ini.</p>
  {#if disabled}
    <div class="no-orch">
      {#if canCreateOrch && onOpenNewOrch}
        <button type="button" class="pandora-btn-pri" onclick={onOpenNewOrch}>
          Workspace baru
        </button>
      {:else}
        <p class="hint">Tambah project di sidebar dulu untuk membuat orchestrator.</p>
      {/if}
    </div>
  {/if}
</div>

<style>
  .empty {
    flex: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 10px;
    padding: 24px;
    text-align: center;
  }
  .icon-box {
    width: 48px;
    height: 48px;
    border-radius: 8px;
    background: var(--raised);
    border: 1px solid var(--line-strong);
    color: var(--muted);
    display: flex;
    align-items: center;
    justify-content: center;
    margin-bottom: 4px;
  }
  .title {
    margin: 0;
    font-size: 14px;
    font-weight: 600;
    color: var(--text);
  }
  .lead {
    margin: 0;
    font-size: 13px;
    color: var(--muted);
    max-width: 380px;
  }
  .no-orch {
    margin-top: 6px;
  }
  .hint {
    margin: 0;
    color: var(--faint);
    font-size: 13px;
  }
</style>
