<script lang="ts">
  import { Folder, Globe, Plus } from '@lucide/svelte';
  import Spinner from '$lib/components/Spinner.svelte';

  interface Props {
    scanning: boolean;
    onPickFolder: () => void;
    onPickClone: () => void;
    onPickCreate: () => void;
  }

  let { scanning, onPickFolder, onPickClone, onPickCreate }: Props = $props();
</script>

<div class="cards" class:dimmed={scanning}>
  <button type="button" class="big-card" disabled={scanning} onclick={onPickFolder}>
    <span class="card-icon" aria-hidden="true">
      <Folder size={18} strokeWidth={1.75} />
    </span>
    <span class="card-copy">
      <span class="card-title">Pilih folder</span>
      <span class="card-sub">Project lokal, repo Git, atau folder berisi banyak repo</span>
    </span>
  </button>

  <p class="group-label">CARA LAIN</p>

  <div class="group-card">
    <button type="button" class="row-card" disabled={scanning} onclick={onPickClone}>
      <span class="card-icon" aria-hidden="true">
        <Globe size={16} strokeWidth={1.75} />
      </span>
      <span class="card-copy">
        <span class="card-title">Clone dari URL</span>
        <span class="card-sub">Clone repo Git remote</span>
      </span>
    </button>

    <div class="sep" aria-hidden="true"></div>

    <button type="button" class="row-card" disabled={scanning} onclick={onPickCreate}>
      <span class="card-icon" aria-hidden="true">
        <Plus size={16} strokeWidth={1.75} />
      </span>
      <span class="card-copy">
        <span class="card-title">Project baru</span>
        <span class="card-sub">Mulai dari folder kosong</span>
      </span>
    </button>
  </div>
</div>

{#if scanning}
  <div class="scan-bar" role="status">
    <Spinner size={14} delayed />
    <span>Memindai repository…</span>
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
    display: flex;
    align-items: center;
    gap: 12px;
    text-align: left;
    padding: 14px;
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
    font-size: 12.5px;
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
