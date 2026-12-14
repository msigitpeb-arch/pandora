<script lang="ts">
  import { Plus, Settings, Terminal } from '@lucide/svelte';

  interface Props {
    hasActiveOrch: boolean;
    onNewShell: () => void;
    onOpenSettings: () => void;
    onNewWorkspace: () => void;
  }

  let { hasActiveOrch, onNewShell, onOpenSettings, onNewWorkspace }: Props = $props();
</script>

<div class="quick-row">
  <button
    type="button"
    role="menuitem"
    class="quick-btn"
    disabled={!hasActiveOrch}
    title={hasActiveOrch ? 'Terminal baru' : 'Pilih workspace dulu'}
    aria-label="Terminal baru"
    onclick={onNewShell}
  >
    <Terminal size={16} strokeWidth={1.75} aria-hidden="true" />
    <span>Terminal</span>
  </button>

  <button
    type="button"
    role="menuitem"
    class="quick-btn"
    aria-label="Pengaturan"
    onclick={onOpenSettings}
  >
    <Settings size={16} strokeWidth={1.75} aria-hidden="true" />
    <span>Pengaturan</span>
  </button>

  <button
    type="button"
    role="menuitem"
    class="quick-btn"
    aria-label="Buat workspace"
    onclick={onNewWorkspace}
  >
    <Plus size={16} strokeWidth={1.75} aria-hidden="true" />
    <span>Workspace</span>
  </button>
</div>

<style>
  .quick-row {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 4px;
  }

  .quick-btn {
    height: 32px;
    padding: 0 6px;
    border-radius: var(--radius-sm);
    background: var(--field);
    border: 1px solid var(--line);
    color: var(--text);
    font-size: 12px;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 5px;
    transition: background 100ms;
  }

  .quick-btn:hover:not(:disabled) {
    background: var(--hover);
  }

  .quick-btn:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }
</style>
