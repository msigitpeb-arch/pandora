<script lang="ts">
  import { coreStore } from '$lib/stores/core.svelte';
  import { buildNotificationRows, type NotificationRow } from '$lib/stores/homeLogic';

  let filter = $state<'all' | 'action'>('all');

  const rows = $derived(buildNotificationRows(coreStore.model, filter));
  const unreadIds = $derived(coreStore.model.notifications.filter((n) => !n.read).map((n) => n.id));

  function openNotification(row: NotificationRow) {
    if (!row.read) void coreStore.markNotificationsRead([row.id]);
    const worker =
      (row.taskId != null
        ? coreStore.model.workers.find((w) => w.task_id === row.taskId)
        : undefined) ??
      (row.paneId != null
        ? coreStore.model.workers.find((w) => w.pane_id === row.paneId)
        : undefined);
    if (row.kind === 'review') {
      if (row.orchestratorId != null) {
        const orch = coreStore.model.orchestrators.find((o) => o.id === row.orchestratorId);
        if (orch) coreStore.selectProject(orch.project_id);
      }
      coreStore.setPage('flow');
      return;
    }
    if (worker) coreStore.openWorker(worker.id);
    else if (row.orchestratorId != null) coreStore.openOrchestrator(row.orchestratorId);
  }
</script>

<div class="notif">
  <header class="head">
    <h1>Notifikasi</h1>
    <div class="controls">
      <div class="seg" role="group" aria-label="Filter notifikasi">
        <button type="button" class:on={filter === 'all'} onclick={() => (filter = 'all')}>
          Semua
        </button>
        <button type="button" class:on={filter === 'action'} onclick={() => (filter = 'action')}>
          Butuh aksi
        </button>
      </div>
      {#if unreadIds.length > 0}
        <button
          type="button"
          class="mark-all"
          onclick={() => void coreStore.markNotificationsRead(unreadIds)}
        >
          Tandai dibaca
        </button>
      {/if}
    </div>
  </header>

  {#if rows.length === 0}
    <p class="empty">
      {filter === 'action' ? 'Tidak ada notifikasi yang butuh aksi.' : 'Belum ada notifikasi.'}
    </p>
  {:else}
    <ul class="list">
      {#each rows as row (row.id)}
        <li class="item" class:unread={!row.read}>
          <span class="dot" style="background: {row.dotColor}"></span>
          <div class="copy">
            <p class="title">{row.title}</p>
            <p class="meta">{row.meta}</p>
          </div>
          <button type="button" class="act" onclick={() => openNotification(row)}>
            {row.actionLabel}
          </button>
        </li>
      {/each}
    </ul>
  {/if}
</div>

<style>
  .notif {
    width: 100%;
    max-width: 760px;
    margin: 0 auto;
    padding: 32px 24px;
    height: 100%;
    overflow: auto;
  }

  .head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    margin-bottom: 20px;
    flex-wrap: wrap;
  }

  h1 {
    margin: 0;
    font-size: 28px;
    font-weight: 600;
    letter-spacing: -0.025em;
  }

  .controls {
    display: flex;
    align-items: center;
    gap: 10px;
  }

  .seg {
    display: inline-flex;
    background: var(--side);
    border: 1px solid var(--line);
    border-radius: 999px;
    padding: 3px;
    gap: 2px;
  }

  .seg button {
    height: 28px;
    padding: 0 12px;
    border-radius: 999px;
    font-size: 12.5px;
    color: var(--muted);
  }

  .seg button.on {
    background: var(--hover);
    color: var(--text);
  }

  .mark-all {
    height: 30px;
    padding: 0 11px;
    border-radius: 8px;
    border: 1px solid var(--line);
    color: var(--muted);
    font-size: 12px;
  }

  .mark-all:hover {
    color: var(--text);
    background: var(--hover);
  }

  .empty {
    margin: 12px 0;
    color: var(--faint);
    font-size: 13.5px;
  }

  .list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .item {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 14px 16px;
    border-radius: 14px;
    background: var(--side);
    border: 1px solid var(--line);
  }

  .item.unread {
    border-color: var(--line-strong);
  }

  .dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    flex-shrink: 0;
  }

  .copy {
    flex: 1;
    min-width: 0;
  }

  .title {
    margin: 0;
    font-size: 14px;
    font-weight: 500;
  }

  .meta {
    margin: 3px 0 0;
    color: var(--faint);
    font-family: var(--font-mono);
    font-size: 11.5px;
  }

  .act {
    height: 30px;
    padding: 0 12px;
    border-radius: 8px;
    border: 1px solid var(--line);
    color: var(--text);
    font-size: 12.5px;
  }

  .act:hover {
    background: var(--hover);
  }
</style>
