<script lang="ts">
  import { CircleCheck, Info, OctagonX, TriangleAlert, X } from '@lucide/svelte';
  import { toastStore } from '$lib/stores/toast.svelte';
</script>

{#if toastStore.items.length > 0}
  <div class="toast-stack" aria-live="polite" aria-relevant="additions removals">
    {#each toastStore.items as item (item.id)}
      <div class="toast" role="status">
        <span
          class="icon"
          class:info={item.variant === 'info'}
          class:warn={item.variant === 'warning'}
          class:err={item.variant === 'error'}
          aria-hidden="true"
        >
          {#if item.variant === 'error'}
            <OctagonX size={16} strokeWidth={1.75} />
          {:else if item.variant === 'warning'}
            <TriangleAlert size={16} strokeWidth={1.75} />
          {:else if item.variant === 'info'}
            <Info size={16} strokeWidth={1.75} />
          {:else}
            <CircleCheck size={16} strokeWidth={1.75} />
          {/if}
        </span>
        <div class="body">
          <p class="title">{item.title}</p>
          {#if item.detail}
            <p class="detail">{item.detail}</p>
          {/if}
        </div>
        <button
          type="button"
          class="close-btn"
          aria-label="Tutup notifikasi"
          onclick={() => toastStore.dismiss(item.id)}
        >
          <X size={14} strokeWidth={1.75} aria-hidden="true" />
        </button>
      </div>
    {/each}
  </div>
{/if}

<style>
  .toast-stack {
    position: fixed;
    right: 16px;
    bottom: calc(var(--statusbar-h) + 12px);
    z-index: 60;
    display: flex;
    flex-direction: column;
    gap: 8px;
    width: min(26rem, calc(100vw - 2rem));
    pointer-events: none;
  }

  .toast {
    pointer-events: auto;
    position: relative;
    display: flex;
    align-items: flex-start;
    gap: 10px;
    padding: 12px 36px 12px 14px;
    background: var(--bg);
    border: 1px solid var(--line-strong);
    border-radius: var(--radius);
    box-shadow: var(--shadow-toast);
    animation: toast-in var(--dur-dialog) var(--ease-standard);
  }

  .icon {
    flex: none;
    color: var(--green);
    margin-top: 2px;
    display: flex;
  }

  .icon.info {
    color: var(--muted);
  }

  .icon.warn {
    color: var(--amber);
  }

  .icon.err {
    color: var(--red);
  }

  .body {
    min-width: 0;
    flex: 1;
  }

  .title {
    margin: 0;
    font-size: 14px;
    font-weight: 600;
    color: var(--text);
  }

  .detail {
    margin: 2px 0 0;
    font-size: 13px;
    color: var(--muted);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .close-btn {
    position: absolute;
    top: 8px;
    right: 8px;
    width: 24px;
    height: 24px;
    border-radius: 50%;
    color: var(--muted);
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .close-btn:hover {
    background: var(--hover);
    color: var(--text);
  }

  @keyframes toast-in {
    from {
      opacity: 0;
      transform: translateY(12px);
    }
    to {
      opacity: 1;
      transform: translateY(0);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .toast {
      animation: none;
    }
  }
</style>
