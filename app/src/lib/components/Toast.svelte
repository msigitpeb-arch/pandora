<script lang="ts">
  import { toastStore } from '$lib/stores/toast.svelte';
</script>

{#if toastStore.items.length > 0}
  <div class="toast-stack" aria-live="polite" aria-relevant="additions removals">
    {#each toastStore.items as item (item.id)}
      <div class="toast" role="status">
        <span class="icon" class:err={item.variant === 'error'} aria-hidden="true">
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="1.75"
            stroke-linecap="round"
            stroke-linejoin="round"
          >
            <circle cx="12" cy="12" r="9"></circle>
            {#if item.variant === 'error'}
              <path d="M12 8v4"></path>
              <path d="M12 16h.01"></path>
            {:else}
              <path d="m9 12 2 2 4-4"></path>
            {/if}
          </svg>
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
            <path d="M18 6 6 18"></path>
            <path d="m6 6 12 12"></path>
          </svg>
        </button>
      </div>
    {/each}
  </div>
{/if}

<style>
  .toast-stack {
    position: fixed;
    right: 16px;
    bottom: 36px;
    z-index: 60;
    display: flex;
    flex-direction: column;
    gap: 8px;
    width: min(400px, calc(100vw - 32px));
    pointer-events: none;
  }

  .toast {
    pointer-events: auto;
    position: relative;
    display: flex;
    align-items: flex-start;
    gap: 10px;
    padding: 12px 36px 12px 14px;
    background: #242424;
    border: 1px solid var(--line-strong);
    border-radius: var(--radius-md);
    box-shadow: var(--shadow-toast);
    animation: toast-in 200ms ease-out;
  }

  .icon {
    flex: none;
    color: var(--green);
    margin-top: 2px;
    display: flex;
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
      transform: translateX(16px);
    }
    to {
      opacity: 1;
      transform: translateX(0);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .toast {
      animation: none;
    }
  }
</style>
