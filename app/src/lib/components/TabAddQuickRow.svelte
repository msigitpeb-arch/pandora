<script lang="ts">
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
      <polyline points="4 17 10 11 4 5"></polyline>
      <line x1="12" y1="19" x2="20" y2="19"></line>
    </svg>
    <span>Terminal</span>
  </button>

  <button
    type="button"
    role="menuitem"
    class="quick-btn"
    aria-label="Pengaturan"
    onclick={onOpenSettings}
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
        d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"
      ></path>
      <circle cx="12" cy="12" r="3"></circle>
    </svg>
    <span>Pengaturan</span>
  </button>

  <button
    type="button"
    role="menuitem"
    class="quick-btn"
    aria-label="Buat workspace"
    onclick={onNewWorkspace}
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
      <path d="M12 5v14"></path>
      <path d="M5 12h14"></path>
    </svg>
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
