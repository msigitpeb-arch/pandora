<script lang="ts">
  import type { ActiveWorkspaceRow, AttentionRow } from '$lib/stores/homeLogic';

  let {
    workspaces,
    attention,
    onOpenWorkspace,
    onOpenAttention
  }: {
    workspaces: ActiveWorkspaceRow[];
    attention: AttentionRow[];
    onOpenWorkspace: (row: ActiveWorkspaceRow) => void;
    onOpenAttention: (item: AttentionRow) => void;
  } = $props();
</script>

<section class="grid">
  <div class="panel">
    <h2>Workspace aktif</h2>
    {#if workspaces.length === 0}
      <p class="empty">Belum ada project atau orchestrator aktif.</p>
    {:else}
      <ul class="rows">
        {#each workspaces as row (row.key)}
          <li>
            <button type="button" class="row-btn" onclick={() => onOpenWorkspace(row)}>
              <span class="dot" style="background: {row.dotColor}"></span>
              <span class="row-name">{row.projectName}</span>
              <span class="row-meta">{row.meta}</span>
            </button>
          </li>
        {/each}
      </ul>
    {/if}
  </div>

  <div class="panel">
    <h2>Perlu perhatian</h2>
    {#if attention.length === 0}
      <p class="empty">Semua beres. Tidak ada yang menunggu.</p>
    {:else}
      <ul class="rows">
        {#each attention as item (item.taskId)}
          <li class="attn-row">
            <span class="dot" style="background: {item.dotColor}"></span>
            <div class="attn-copy">
              <p class="row-name">{item.title}</p>
              <p class="row-meta">{item.meta}</p>
            </div>
            <button type="button" class="act-btn" onclick={() => onOpenAttention(item)}>
              {item.actionLabel}
            </button>
          </li>
        {/each}
      </ul>
    {/if}
  </div>
</section>

<style>
  .grid {
    max-width: 512px;
    width: 100%;
    margin: 0 auto;
    display: grid;
    grid-template-columns: 1fr;
    gap: 20px;
    padding: 0 24px 32px;
  }

  h2 {
    margin: 0 0 14px;
    color: var(--muted);
    font-size: 13px;
    font-weight: 500;
  }

  .empty {
    margin: 0;
    color: var(--faint);
    font-size: 13px;
  }

  .rows {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .row-btn,
  .attn-row {
    width: 100%;
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 12px 14px;
    border-radius: 12px;
    background: var(--side);
    border: 1px solid var(--line);
    text-align: left;
  }

  .row-btn:hover {
    background: var(--hover);
  }

  .dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    flex-shrink: 0;
  }

  .row-name {
    margin: 0;
    color: var(--text);
    font-size: 13.5px;
    font-weight: 500;
  }

  .row-meta {
    margin: 0 0 0 auto;
    color: var(--faint);
    font-family: var(--font-mono);
    font-size: 11.5px;
  }

  .attn-copy {
    flex: 1;
    min-width: 0;
  }

  .attn-copy .row-meta {
    margin: 3px 0 0;
  }

  .act-btn {
    height: 28px;
    padding: 0 11px;
    border-radius: 8px;
    border: 1px solid var(--line);
    color: var(--text);
    font-size: 12px;
    flex-shrink: 0;
  }

  .act-btn:hover {
    background: var(--hover);
  }
</style>
