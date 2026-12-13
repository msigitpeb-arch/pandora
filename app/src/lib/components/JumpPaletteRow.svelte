<script lang="ts">
  import type { PaletteItem } from '$lib/stores/paletteLogic';

  let {
    item,
    selected,
    onSelect,
    onHover
  }: {
    item: PaletteItem;
    selected: boolean;
    onSelect: (item: PaletteItem) => void;
    onHover: () => void;
  } = $props();
</script>

<button
  type="button"
  role="option"
  aria-selected={selected}
  class="row"
  class:selected
  onmouseenter={onHover}
  onclick={() => onSelect(item)}
>
  <span class="dot" style="background: {item.dotColor}"></span>
  <span class="title">{item.title}</span>
  <span class="meta">{item.meta}</span>
  {#if item.shortcut}
    <kbd class="kbd">{item.shortcut}</kbd>
  {/if}
  <span class="badge">{item.badge}</span>
</button>

<style>
  .row {
    width: 100%;
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 9px 12px;
    border-radius: 10px;
    border: 1px solid transparent;
    text-align: left;
    color: var(--muted);
  }

  .row:hover,
  .row.selected {
    background: var(--row-selected);
    border-color: var(--row-selected-border);
    color: var(--text);
  }

  .dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    flex-shrink: 0;
  }

  .title {
    font-size: 13.5px;
    font-weight: 500;
    color: var(--text);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .meta {
    margin-left: auto;
    color: var(--faint);
    font-family: var(--font-mono);
    font-size: 11.5px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .kbd,
  .badge {
    padding: 2px 6px;
    border-radius: 6px;
    border: 1px solid var(--line);
    color: var(--faint);
    font-family: var(--font-mono);
    font-size: 11px;
    flex-shrink: 0;
  }
</style>
