<script lang="ts">
  import { ChevronRight, X } from '@lucide/svelte';
  import SidebarDiscoveredList from '$lib/components/SidebarDiscoveredList.svelte';
  import {
    formatDiscoveredBannerLabel,
    type DiscoveredBannerSummary,
    type ShowDiscoveredSetting
  } from '$lib/stores/discoveredWorktreesLogic';

  interface Props {
    summary: DiscoveredBannerSummary;
    showDiscovered?: ShowDiscoveredSetting;
    onHide: () => Promise<void> | void;
    onShow: () => Promise<void> | void;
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
      <span class="chev" class:open={expanded} aria-hidden="true">
        <ChevronRight size={12} strokeWidth={1.75} />
      </span>
    </button>
    <button
      type="button"
      class="close-btn"
      aria-label="Tutup banner worktree"
      title="Tetap sembunyikan, bisa dibuka lagi dari menu project"
      onclick={onHide}
    >
      <X size={12} strokeWidth={1.75} aria-hidden="true" />
    </button>
  </div>

  <div class="pandora-collapse" class:open={expanded} data-open={expanded} inert={!expanded}>
    <div class="pandora-collapse-inner">
      <SidebarDiscoveredList {summary} {onHide} {onShow} />
    </div>
  </div>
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
    font-size: var(--text-2xs);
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
    display: inline-flex;
    transition: transform var(--dur-fast) var(--ease-standard);
  }

  .chev.open {
    transform: rotate(90deg);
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
</style>
