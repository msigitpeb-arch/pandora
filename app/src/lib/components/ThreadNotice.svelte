<script lang="ts">
  import { AlertCircle, AlertTriangle, Info } from '@lucide/svelte';

  interface Props {
    kind: 'error' | 'warning' | 'info';
    message: string;
    label?: string;
  }

  let { kind, message, label }: Props = $props();
  let detailOpen = $state(false);

  const isLong = $derived(message.length > 160 || message.includes('\n'));
  const preview = $derived(isLong ? `${message.split('\n')[0].slice(0, 140)}…` : message);
</script>

<div class="notice {kind}" role={kind === 'error' ? 'alert' : 'status'}>
  <div class="notice-head">
    <span class="notice-icon" aria-hidden="true">
      {#if kind === 'error'}
        <AlertCircle size={16} strokeWidth={1.75} />
      {:else if kind === 'warning'}
        <AlertTriangle size={16} strokeWidth={1.75} />
      {:else}
        <Info size={16} strokeWidth={1.75} />
      {/if}
    </span>
    <span class="notice-msg">
      {#if label}<strong>{label}:</strong>
      {/if}{isLong && !detailOpen ? preview : message}
    </span>
    {#if isLong}
      <button
        type="button"
        class="detail-btn"
        aria-expanded={detailOpen}
        onclick={() => (detailOpen = !detailOpen)}
      >
        Detail
      </button>
    {/if}
  </div>
  {#if isLong}
    <div
      class="pandora-collapse"
      class:open={detailOpen}
      data-open={detailOpen}
      inert={!detailOpen}
    >
      <div class="pandora-collapse-inner">
        <pre class="detail-body">{message}</pre>
      </div>
    </div>
  {/if}
</div>

<style>
  .notice {
    display: flex;
    flex-direction: column;
    gap: 6px;
    font-size: 13px;
    padding: 8px 12px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--line);
    background: var(--side);
    color: var(--muted);
  }
  .notice.error {
    color: var(--red);
    border-color: color-mix(in srgb, var(--red) 35%, transparent);
    background: color-mix(in srgb, var(--red) 8%, transparent);
  }
  .notice.warning {
    color: var(--amber);
    border-color: var(--amber-line);
    background: var(--amber-bg);
  }
  .notice-head {
    display: flex;
    align-items: flex-start;
    gap: 8px;
  }
  .notice-icon {
    flex-shrink: 0;
    display: inline-flex;
    margin-top: 2px;
  }
  .notice-msg {
    flex: 1;
    min-width: 0;
    word-break: break-word;
  }
  .detail-btn {
    flex-shrink: 0;
    font-size: 12px;
    color: inherit;
    opacity: 0.8;
    text-decoration: underline;
    text-underline-offset: 2px;
  }
  .detail-btn:hover {
    opacity: 1;
  }
  .detail-body {
    margin: 0;
    padding-top: 4px;
    font-family: var(--font-mono);
    font-size: 12px;
    white-space: pre-wrap;
    word-break: break-word;
    max-height: 200px;
    overflow: auto;
  }
</style>
