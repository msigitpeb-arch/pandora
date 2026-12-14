<script lang="ts">
  import { FolderOpen, Globe, Plus } from '@lucide/svelte';
  import Spinner from '$lib/components/Spinner.svelte';
  import { addProjectStatusLabel, type AddProjectStage } from '$lib/stores/addProjectLogic';

  interface Props {
    stage: AddProjectStage;
    onPickFolder: () => void;
    onPickClone: () => void;
    onPickCreate: () => void;
  }

  let { stage, onPickFolder, onPickClone, onPickCreate }: Props = $props();
  let cardsEl: HTMLDivElement | undefined = $state();
  const busy = $derived(stage !== 'idle');

  function handleKeydown(e: KeyboardEvent) {
    if (busy || !cardsEl) return;
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const btns = Array.from(cardsEl.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'));
    if (btns.length === 0) return;
    e.preventDefault();
    const idx = btns.indexOf(document.activeElement as HTMLButtonElement);
    const step = e.key === 'ArrowDown' ? 1 : -1;
    const next = idx === -1 ? 0 : (idx + step + btns.length) % btns.length;
    btns[next].focus();
  }
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div bind:this={cardsEl} class="cards" class:dimmed={busy} onkeydown={handleKeydown}>
  <button type="button" class="big-card" disabled={busy} onclick={onPickFolder}>
    <span class="card-icon" aria-hidden="true">
      <FolderOpen size={16} strokeWidth={1.75} />
    </span>
    <span class="card-copy">
      <span class="card-title">Pilih folder</span>
      <span class="card-sub">Project lokal atau repo Git</span>
    </span>
  </button>

  <p class="group-label">CARA LAIN</p>

  <div class="group-card">
    <button type="button" class="row-card" disabled={busy} onclick={onPickClone}>
      <span class="card-icon" aria-hidden="true">
        <Globe size={16} strokeWidth={1.75} />
      </span>
      <span class="card-copy">
        <span class="card-title">Clone dari URL</span>
        <span class="card-sub">Clone repo Git remote</span>
      </span>
    </button>

    <div class="sep" aria-hidden="true"></div>

    <button type="button" class="row-card" disabled={busy} onclick={onPickCreate}>
      <span class="card-icon" aria-hidden="true">
        <Plus size={16} strokeWidth={1.75} />
      </span>
      <span class="card-copy">
        <span class="card-title">Buat project baru</span>
        <span class="card-sub">Mulai dari folder kosong</span>
      </span>
    </button>
  </div>
</div>

{#if busy}
  <div class="scan-bar" role="status">
    <Spinner size={14} delayed={stage === 'scanning'} />
    <span>{addProjectStatusLabel(stage)}</span>
  </div>
{/if}

<style>
  .cards {
    display: flex;
    flex-direction: column;
    gap: 14px;
    transition: opacity 150ms;
  }

  .cards.dimmed {
    opacity: 0.45;
    pointer-events: none;
  }

  .big-card,
  .row-card {
    width: 100%;
    min-height: 52px;
    display: flex;
    align-items: center;
    gap: 12px;
    text-align: left;
    padding: 10px 14px;
    background: var(--field);
    transition: background 100ms;
  }

  .big-card {
    border: 1px solid var(--line-strong);
    border-radius: 8px;
  }

  .big-card:hover:not(:disabled),
  .row-card:hover:not(:disabled) {
    background: var(--hover);
  }

  .group-label {
    margin: 2px 0 -6px;
    font-size: 11px;
    font-weight: 600;
    letter-spacing: 0.04em;
    color: var(--faint);
  }

  .group-card {
    border: 1px solid var(--line-strong);
    border-radius: 8px;
    overflow: hidden;
    background: var(--field);
  }

  .sep {
    height: 1px;
    background: var(--line);
  }

  .card-icon {
    width: 32px;
    height: 32px;
    border-radius: var(--radius-sm);
    background: var(--raised);
    color: var(--text);
    display: flex;
    align-items: center;
    justify-content: center;
    flex: none;
  }

  .card-copy {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }

  .card-title {
    font-size: 14px;
    font-weight: 600;
    color: var(--text);
  }

  .card-sub {
    font-size: 12px;
    color: var(--muted);
  }

  .scan-bar {
    height: 40px;
    padding: 0 14px;
    background: var(--field);
    border: 1px solid var(--line-strong);
    border-radius: 8px;
    display: flex;
    align-items: center;
    gap: 10px;
    font-size: 13px;
    color: var(--muted);
  }
</style>
