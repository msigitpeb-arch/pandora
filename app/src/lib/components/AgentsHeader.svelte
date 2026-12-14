<script lang="ts">
  import { RefreshCw } from '@lucide/svelte';
  import type { AgentInfo } from '$lib/stores/coreLogic';
  import Spinner from './Spinner.svelte';

  let {
    detecting,
    agents,
    defaultAgent,
    statusNote,
    onRefresh,
    onSelectDefault
  }: {
    detecting: boolean;
    agents: AgentInfo[];
    defaultAgent: string | null;
    statusNote: string;
    onRefresh: () => void;
    onSelectDefault: (agentId: string) => void;
  } = $props();
</script>

<header class="head">
  <div>
    <h1>Agent</h1>
    <p class="sub">Hanya menjalankan CLI resmi milik user. Pandora tidak pernah menyimpan token.</p>
  </div>
  <button type="button" class="refresh-btn" disabled={detecting} onclick={onRefresh}>
    {#if detecting}
      <Spinner size={14} />
      <span>Mendeteksi agent terpasang…</span>
    {:else}
      <RefreshCw size={14} strokeWidth={1.75} aria-hidden="true" />
      <span>Segarkan</span>
    {/if}
  </button>
</header>

<div class="default-row">
  <label for="default-agent-select">Agent default</label>
  <select
    id="default-agent-select"
    value={defaultAgent ?? ''}
    onchange={(e) => onSelectDefault((e.currentTarget as HTMLSelectElement).value)}
  >
    <option value="">Otomatis (agent terakhir / pertama)</option>
    {#each agents as agent (agent.id)}
      <option value={agent.id}>{agent.name}</option>
    {/each}
  </select>
</div>

{#if statusNote}
  <p class="note" role="status">{statusNote}</p>
{/if}

<style>
  .head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 16px;
    margin-bottom: 18px;
  }
  .refresh-btn {
    height: 32px;
    padding: 0 12px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--line-strong);
    background: var(--field);
    color: var(--text);
    font-size: 12.5px;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    flex-shrink: 0;
  }
  .refresh-btn:hover:not(:disabled) {
    background: var(--hover);
  }
  .refresh-btn:disabled {
    opacity: 0.65;
  }
  .default-row {
    display: flex;
    align-items: center;
    gap: 12px;
    margin-bottom: 20px;
  }
  .default-row label {
    font-size: 13px;
    color: var(--muted);
  }
  .default-row select {
    background: var(--field);
    border: 1px solid var(--line-strong);
    border-radius: var(--radius-md);
    padding: 7px 12px;
    color: var(--text);
    font-size: 13.5px;
    font-family: inherit;
  }
  h1 {
    margin: 0;
    font-size: 28px;
    font-weight: 600;
    letter-spacing: -0.025em;
  }
  .sub,
  .note {
    margin: 6px 0 0;
    color: var(--muted);
    font-size: 13.5px;
  }
  .note {
    margin-bottom: 14px;
    font-family: var(--font-mono);
    font-size: 12px;
    color: var(--text);
  }
</style>
