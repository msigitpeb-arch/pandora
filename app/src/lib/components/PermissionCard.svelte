<script lang="ts">
  import type { SessionItem } from '$lib/ipc/types';

  type PermissionItem = Extract<SessionItem, { kind: 'permission' }>;

  interface Props {
    item: PermissionItem;
    onAnswer: (requestId: string, optionId?: string) => void;
  }

  let { item, onAnswer }: Props = $props();
</script>

<div class="perm-bar" role="region" aria-label="Permintaan izin agent">
  <div class="perm-info">
    <div class="perm-title">{item.title}</div>
    <div class="perm-sub">Agent meminta izin untuk melanjutkan langkah ini.</div>
  </div>
  <div class="perm-actions">
    {#if item.options.length > 0}
      {#each item.options as opt (opt.id)}
        <button
          type="button"
          class={opt.kind.startsWith('allow') ? 'perm-allow' : 'perm-deny'}
          onclick={() => onAnswer(item.request_id, opt.id)}
        >
          {opt.name}
        </button>
      {/each}
    {:else}
      <button type="button" class="perm-allow" onclick={() => onAnswer(item.request_id)}>
        Izinkan
      </button>
      <button type="button" class="perm-deny" onclick={() => onAnswer(item.request_id, 'reject')}>
        Tolak
      </button>
    {/if}
  </div>
</div>

<style>
  .perm-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    background: var(--amber-bg);
    border: 1px solid var(--amber-line);
    border-radius: var(--radius-md);
    padding: 10px 14px;
    flex-wrap: wrap;
  }
  .perm-info {
    flex: 1;
    min-width: 220px;
  }
  .perm-title {
    color: var(--amber);
    font-size: 13.5px;
    font-weight: 500;
  }
  .perm-sub {
    color: var(--amber);
    opacity: 0.85;
    font-size: 12px;
  }
  .perm-actions {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }
  .perm-allow,
  .perm-deny {
    height: 32px;
    padding: 0 14px;
    border-radius: var(--radius-pill);
    font-size: 12.5px;
    font-family: inherit;
  }
  .perm-allow {
    background: var(--amber);
    color: var(--accent-ink);
    font-weight: 500;
  }
  .perm-deny {
    background: transparent;
    border: 1px solid var(--amber-line);
    color: var(--amber);
  }
  .perm-deny:hover {
    background: rgba(226, 201, 143, 0.08);
  }
</style>
