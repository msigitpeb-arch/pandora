<script lang="ts">
  import { Check } from '@lucide/svelte';
  import type { ModelOption } from '$lib/ipc/types';

  interface Props {
    efforts: ModelOption[];
    activeEffort: string | null;
    onPickEffort: (effortId: string) => void;
  }

  let { efforts, activeEffort, onPickEffort }: Props = $props();
</script>

<div class="effort-col" role="radiogroup" aria-label="Effort">
  <div class="col-head">Effort</div>
  <button
    type="button"
    role="radio"
    aria-checked={!activeEffort}
    class="eff-row"
    class:selected={!activeEffort}
    onclick={() => onPickEffort('')}
  >
    <span class="check" aria-hidden="true">
      {#if !activeEffort}
        <Check size={14} strokeWidth={2} />
      {/if}
    </span>
    <span class="eff-name">Default</span>
  </button>
  {#each efforts as eff (eff.id)}
    {@const selected = activeEffort === eff.id}
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      class="eff-row"
      class:selected
      onclick={() => onPickEffort(eff.id)}
    >
      <span class="check" aria-hidden="true">
        {#if selected}
          <Check size={14} strokeWidth={2} />
        {/if}
      </span>
      <span class="eff-name">{eff.name}</span>
    </button>
  {/each}
</div>

<style>
  .effort-col {
    width: 176px;
    flex: none;
    margin: 6px 6px 6px 0;
    padding: 6px;
    border-radius: var(--radius-md);
    background: var(--effort-bg);
    overflow: auto;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .col-head {
    padding: 4px 8px;
    font-size: 11px;
    font-weight: 600;
    color: var(--faint);
    text-transform: uppercase;
    letter-spacing: 0.04em;
  }
  .eff-row {
    display: flex;
    align-items: center;
    gap: 8px;
    height: 30px;
    padding: 0 8px;
    border-radius: var(--radius-sm);
    font-size: 13px;
    color: var(--text);
    text-align: left;
  }
  .eff-row:hover {
    background: color-mix(in srgb, var(--text) 5%, transparent);
  }
  .eff-row.selected {
    background: color-mix(in srgb, var(--text) 8%, transparent);
  }
  .check {
    width: 14px;
    flex-shrink: 0;
    color: var(--text);
    display: inline-flex;
    align-items: center;
    justify-content: center;
  }
  .eff-name {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
</style>
