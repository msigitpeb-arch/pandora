<script lang="ts">
  import {
    formatDiscoveredBannerLabel,
    type DiscoveredBannerSummary,
    type ShowDiscoveredSetting
  } from '$lib/stores/discoveredWorktreesLogic';

  interface Props {
    summary: DiscoveredBannerSummary;
    showDiscovered?: ShowDiscoveredSetting;
    onHide: () => void;
    onShow: () => void;
  }

  let { summary, showDiscovered = null, onHide, onShow }: Props = $props();
  let expanded = $state(false);
</script>

<div class="banner">
  <div class="banner-head">
    <button
      type="button"
      class="toggle-btn"
      aria-expanded={expanded}
      onclick={() => (expanded = !expanded)}
    >
      <span class="toggle-text">{formatDiscoveredBannerLabel(summary.total, showDiscovered)}</span>
      <svg
        width="14"
        height="14"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="1.75"
        stroke-linecap="round"
        stroke-linejoin="round"
        class="chev"
        class:open={expanded}
        aria-hidden="true"
      >
        <path d="m6 9 6 6 6-6"></path>
      </svg>
    </button>
    <button type="button" class="close-btn" aria-label="Tutup banner worktree" onclick={onHide}>
      <svg
        width="12"
        height="12"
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

  {#if expanded}
    <div class="banner-body">
      {#each summary.groups as group (group.root)}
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

      <p class="hint">Bisa diubah nanti dari menu project.</p>

      <div class="actions">
        <button type="button" class="btn-sm" onclick={onHide}>Tetap sembunyikan</button>
        <button type="button" class="btn-sm" onclick={onShow}>Tampilkan worktree</button>
      </div>
    </div>
  {/if}
</div>

<style>
  .banner {
    margin: 4px 2px 6px;
    padding: 6px 8px;
    border-radius: 8px;
    background: var(--bg);
    border: 1px solid var(--line);
  }

  .banner-head {
    display: flex;
    align-items: center;
    gap: 4px;
  }

  .toggle-btn {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 4px;
    text-align: left;
    font-size: 12px;
    color: var(--muted);
    padding: 2px 0;
  }

  .toggle-btn:hover {
    color: var(--text);
  }

  .toggle-text {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .chev {
    flex: none;
    transition: transform 150ms;
  }

  .chev.open {
    transform: rotate(180deg);
  }

  .close-btn {
    width: 22px;
    height: 22px;
    flex: none;
    border-radius: 4px;
    color: var(--faint);
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .close-btn:hover {
    background: var(--hover);
    color: var(--text);
  }

  .banner-body {
    margin-top: 8px;
    display: flex;
    flex-direction: column;
    gap: 8px;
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
    height: 26px;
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
