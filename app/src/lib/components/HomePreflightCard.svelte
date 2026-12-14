<script lang="ts">
  import { AlertTriangle, X } from '@lucide/svelte';

  let { agentName, onDismiss }: { agentName: string; onDismiss: () => void } = $props();
</script>

<div class="preflight-card" role="status">
  <span class="preflight-icon" aria-hidden="true">
    <AlertTriangle size={16} strokeWidth={1.75} />
  </span>
  <div class="preflight-copy">
    <p class="preflight-title">CLI {agentName} belum terpasang</p>
    <p class="preflight-sub">Pasang CLI resmi agar bisa menjalankan workspace.</p>
  </div>
  <button
    type="button"
    class="preflight-close"
    aria-label="Tutup peringatan preflight"
    onclick={onDismiss}
  >
    <X size={14} strokeWidth={1.75} aria-hidden="true" />
  </button>
</div>

<style>
  .preflight-card {
    margin-top: 20px;
    width: 100%;
    display: flex;
    align-items: flex-start;
    gap: 10px;
    padding: 10px 12px;
    border-radius: var(--radius-md);
    background: var(--amber-bg);
    border: 1px solid var(--amber-line);
    color: var(--amber);
    text-align: left;
  }

  .preflight-icon {
    flex: none;
    margin-top: 2px;
    display: inline-flex;
  }

  .preflight-copy {
    flex: 1;
    min-width: 0;
  }

  .preflight-title {
    margin: 0;
    font-size: 13px;
    font-weight: 600;
  }

  .preflight-sub {
    margin: 2px 0 0;
    font-size: 12px;
    opacity: 0.9;
  }

  .preflight-close {
    width: 24px;
    height: 24px;
    flex: none;
    border-radius: var(--radius-sm);
    color: var(--amber);
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .preflight-close:hover {
    background: var(--hover);
  }
</style>
