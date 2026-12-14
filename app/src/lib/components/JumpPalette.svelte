<script lang="ts">
  import { Search } from '@lucide/svelte';
  import { coreStore } from '$lib/stores/core.svelte';
  import {
    buildPaletteSections,
    clampSelectedIndex,
    cyclePaletteFilter,
    type PaletteFilter,
    type PaletteItem
  } from '$lib/stores/paletteLogic';
  import JumpPaletteRow from './JumpPaletteRow.svelte';

  let { open, onClose }: { open: boolean; onClose: () => void } = $props();

  let dialogEl: HTMLDialogElement | undefined = $state();
  let inputEl: HTMLInputElement | undefined = $state();
  let query = $state('');
  let filter = $state<PaletteFilter>('semua');
  let selectedIdx = $state(0);

  const sections = $derived(
    buildPaletteSections(coreStore.model, coreStore.activeProject?.id ?? null, query, filter)
  );

  $effect(() => {
    if (!dialogEl) return;
    if (open && !dialogEl.open) {
      query = '';
      filter = 'semua';
      selectedIdx = 0;
      dialogEl.showModal();
      queueMicrotask(() => inputEl?.focus());
    } else if (!open && dialogEl.open) {
      dialogEl.close();
    }
  });

  $effect(() => {
    const total = sections.flat.length;
    if (total === 0) selectedIdx = -1;
    else if (selectedIdx < 0 || selectedIdx >= total) selectedIdx = 0;
  });

  function choose(item: PaletteItem) {
    if (item.actionKind === 'orch') coreStore.openOrchestrator(item.targetId);
    else if (item.actionKind === 'worker') coreStore.openWorker(item.targetId);
    else {
      coreStore.selectProject(item.targetId);
      coreStore.setPage('chat');
    }
    onClose();
  }

  function onKeyDown(e: KeyboardEvent) {
    if (e.key === 'Tab') {
      e.preventDefault();
      filter = cyclePaletteFilter(filter);
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      selectedIdx = clampSelectedIndex(selectedIdx + 1, sections.flat.length);
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      selectedIdx = clampSelectedIndex(selectedIdx - 1, sections.flat.length);
      return;
    }
    if (e.key === 'Enter' && selectedIdx >= 0) {
      const target = sections.flat[selectedIdx];
      if (target) {
        e.preventDefault();
        choose(target);
      }
    }
  }
</script>

<dialog
  bind:this={dialogEl}
  class="palette-dialog"
  closedby="any"
  aria-label="Lompat ke"
  onclose={onClose}
  onclick={(e) => {
    if (e.target === dialogEl) onClose();
  }}
  onkeydown={onKeyDown}
>
  <div class="box">
    <header class="search-bar">
      <span class="search-ic" aria-hidden="true">
        <Search size={15} strokeWidth={1.75} />
      </span>
      <input
        bind:this={inputEl}
        bind:value={query}
        placeholder="Cari chat, terminal, atau workspace..."
        aria-label="Cari chat, terminal, atau workspace"
      />
      <button
        type="button"
        class="filter-btn"
        onclick={() => (filter = cyclePaletteFilter(filter))}
      >
        Filter: {filter}
      </button>
    </header>

    <div class="results" role="listbox" aria-label="Hasil Lompat ke">
      {#if sections.flat.length === 0}
        <p class="empty">
          {query.trim()
            ? `Tidak ada chat atau workspace yang cocok dengan "${query.trim()}"`
            : 'Belum ada chat atau workspace'}
        </p>
      {:else}
        {#if sections.chats.length > 0}
          <p class="sec-title">Chat dan terminal terakhir</p>
          {#each sections.chats as item, idx (item.key)}
            <JumpPaletteRow
              {item}
              selected={idx === selectedIdx}
              onSelect={choose}
              onHover={() => (selectedIdx = idx)}
            />
          {/each}
        {/if}

        {#if sections.workspaces.length > 0}
          <p class="sec-title">Workspace terakhir</p>
          {#each sections.workspaces as item, idx (item.key)}
            {@const flatIdx = sections.chats.length + idx}
            <JumpPaletteRow
              {item}
              selected={flatIdx === selectedIdx}
              onSelect={choose}
              onHover={() => (selectedIdx = flatIdx)}
            />
          {/each}
        {/if}
      {/if}
    </div>

    <footer class="hints">
      <span><kbd>Enter</kbd> Buka</span>
      <span><kbd>Esc</kbd> Tutup</span>
      <span><kbd>↑↓</kbd> Pindah</span>
      <span><kbd>Tab</kbd> Filter</span>
    </footer>
  </div>
</dialog>

<style>
  .palette-dialog {
    margin: 64px auto auto;
    padding: 0;
    border: 0;
    background: transparent;
    width: min(880px, calc(100% - 48px));
    max-width: none;
    color: var(--text);
  }
  .palette-dialog::backdrop {
    background: var(--backdrop);
  }
  .palette-dialog[open] {
    animation: modal-in var(--dur-dialog) var(--ease-standard);
  }
  .palette-dialog[open]::backdrop {
    animation: scrim-in var(--dur-dialog) var(--ease-standard);
  }
  .box {
    background: var(--raised);
    border: 1px solid var(--line-strong);
    border-radius: 16px;
    overflow: hidden;
    box-shadow: var(--shadow-dialog);
  }
  .search-bar {
    height: 48px;
    padding: 0 14px;
    background: var(--hover);
    border-bottom: 1px solid var(--line);
    display: flex;
    align-items: center;
    gap: 10px;
  }
  .search-ic {
    color: var(--faint);
    display: inline-flex;
    flex-shrink: 0;
  }
  .search-bar input {
    flex: 1;
    border: 0;
    background: transparent;
    color: var(--text);
    font: inherit;
    font-size: 14px;
    outline: none;
  }
  .filter-btn {
    padding: 4px 10px;
    border-radius: 999px;
    border: 1px solid var(--line);
    color: var(--muted);
    font-family: var(--font-mono);
    font-size: 11.5px;
  }
  .filter-btn:hover {
    color: var(--text);
  }
  .results {
    max-height: 420px;
    overflow: auto;
    padding: 10px 12px 14px;
  }
  .sec-title {
    margin: 10px 8px 6px;
    color: var(--faint);
    font-family: var(--font-mono);
    font-size: 11px;
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }
  .empty {
    margin: 24px 12px;
    color: var(--muted);
    font-size: 13.5px;
    text-align: center;
  }
  .hints {
    display: flex;
    gap: 16px;
    padding: 10px 16px;
    border-top: 1px solid var(--line);
    color: var(--faint);
    font-size: 12px;
  }
  .hints kbd {
    padding: 1px 6px;
    border-radius: 5px;
    border: 1px solid var(--line);
    font-family: var(--font-mono);
    font-size: 11px;
    color: var(--muted);
  }
</style>
