<script lang="ts">
  import {
    MAX_VISIBLE_DISCOVERED_GROUPS,
    sliceDiscoveredGroups,
    type DiscoveredBannerSummary
  } from '$lib/stores/discoveredWorktreesLogic';

  interface Props {
    summary: DiscoveredBannerSummary;
    onHide: () => Promise<void> | void;
    onShow: () => Promise<void> | void;
  }

  let { summary, onHide, onShow }: Props = $props();
  let showAllGroups = $state(false);
  let showError = $state('');
  let busy = $state(false);

  const sliced = $derived(sliceDiscoveredGroups(summary.groups, showAllGroups));
  const hasMoreGroups = $derived(summary.groups.length > MAX_VISIBLE_DISCOVERED_GROUPS);

  async function handleShow() {
    if (busy) return;
    showError = '';
    busy = true;
    try {
      await onShow();
    } catch {
      showError = 'Worktree gagal ditampilkan. Coba lagi.';
    } finally {
      busy = false;
    }
  }
</script>

<div class="banner-body">
  <div class="group-list">
    {#each sliced.visible as group (group.root)}
      <div class="group">
        <div class="group-head">
          <span class="group-root">{group.root}</span>
          <span class="badge">{group.count}</span>
        </div>
        <ul class="branches">
          {#each group.branches as branch (branch)}
            <li>{branch}</li>
          {/each}
        </ul>
      </div>
    {/each}
  </div>

  {#if hasMoreGroups}
    <button type="button" class="more-btn" onclick={() => (showAllGroups = !showAllGroups)}>
      {showAllGroups ? 'Tampilkan lebih sedikit' : `Tampilkan ${sliced.hiddenCount} lagi`}
    </button>
  {/if}

  <p class="hint">Bisa diubah nanti dari menu project.</p>

  {#if showError}
    <p class="banner-err" role="alert">{showError}</p>
  {/if}

  <div class="actions">
    <button type="button" class="btn-sm" disabled={busy} onclick={onHide}>
      Tetap sembunyikan
    </button>
    <button type="button" class="btn-sm" disabled={busy} onclick={() => void handleShow()}>
      Tampilkan worktree
    </button>
  </div>
</div>

<style>
  .banner-body {
    margin-top: 8px;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .group-list {
    display: flex;
    flex-direction: column;
    gap: 8px;
    border-left: 1px solid var(--line-strong);
    padding-left: 10px;
  }

  .more-btn {
    align-self: flex-start;
    font-size: 11.5px;
    color: var(--muted);
    padding: 2px 4px;
    border-radius: 4px;
  }

  .more-btn:hover {
    color: var(--text);
    background: var(--hover);
  }

  .banner-err {
    margin: 0;
    font-size: 12px;
    color: var(--red);
  }

  .group-head {
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .group-root {
    font-family: var(--font-mono);
    font-size: 12px;
    color: var(--muted);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    min-width: 0;
  }

  .badge {
    font-size: 11px;
    color: var(--muted);
    background: var(--field);
    border: 1px solid var(--line-strong);
    border-radius: var(--radius-pill);
    padding: 0 6px;
    flex: none;
  }

  .branches {
    margin: 4px 0 0;
    padding-left: 16px;
    font-size: 13px;
    color: var(--text-body);
  }

  .hint {
    margin: 0;
    padding: 6px 8px;
    background: var(--field);
    border-radius: 6px;
    font-size: 12px;
    color: var(--muted);
  }

  .actions {
    display: flex;
    gap: 6px;
    flex-wrap: wrap;
  }

  .btn-sm {
    height: 24px;
    padding: 0 10px;
    border-radius: var(--radius-sm);
    background: var(--field);
    border: 1px solid var(--line-strong);
    color: var(--text);
    font-size: 12px;
  }

  .btn-sm:hover {
    background: var(--hover);
  }
</style>
