<script lang="ts">
  import { Check } from '@lucide/svelte';
  import AgentIcon from '$lib/components/AgentIcon.svelte';
  import type { ModelOption } from '$lib/ipc/types';
  import type { PickerAgentEntry } from '$lib/stores/agentPickerLogic';

  interface Props {
    layout: 'composer' | 'dialog';
    entries: PickerAgentEntry[];
    activeEntry: PickerAgentEntry | undefined;
    activeModel: string | null;
    activeEfforts: ModelOption[];
    activeEffort: string | null;
    onSelectAgent: (id: string) => void;
    onPickModel: (entry: PickerAgentEntry, model: ModelOption) => void;
    onPickEffort: (effortId: string) => void;
  }

  let {
    layout,
    entries,
    activeEntry,
    activeModel,
    activeEfforts,
    activeEffort,
    onSelectAgent,
    onPickModel,
    onPickEffort
  }: Props = $props();
</script>

<div class="body">
  <div class="rail" role="tablist" aria-label="Daftar agent" aria-orientation="vertical">
    {#each entries as entry (entry.id)}
      {@const disabled = layout === 'composer' && !entry.hasChat}
      <button
        type="button"
        role="tab"
        class="rail-btn"
        class:active={activeEntry?.id === entry.id}
        class:dimmed={disabled}
        aria-selected={activeEntry?.id === entry.id}
        aria-label={disabled ? `${entry.name} (Hanya terminal)` : entry.name}
        title={disabled ? 'Hanya terminal' : entry.name}
        {disabled}
        onclick={() => onSelectAgent(entry.id)}
      >
        <AgentIcon agent={entry.id} size={16} />
      </button>
    {/each}
  </div>

  <div class="models-col">
    {#if activeEntry}
      <div class="col-head">{activeEntry.name}</div>
      {#if activeEntry.ackMissing}
        <p class="ack-note">Aktifkan chat Claude di halaman Agent</p>
      {:else if activeEntry.models.length === 0}
        <p class="ack-note">Model bawaan CLI</p>
      {:else}
        {#each activeEntry.models as m (m.id)}
          <button
            type="button"
            class="model-row"
            class:selected={activeModel === m.id}
            onclick={() => onPickModel(activeEntry, m)}
          >
            <span class="check" aria-hidden="true">
              {#if activeModel === m.id}
                <Check size={14} strokeWidth={2} />
              {/if}
            </span>
            <span class="m-name">{m.name}</span>
          </button>
        {/each}
      {/if}
    {:else}
      <p class="ack-note">Tidak ada model yang cocok.</p>
    {/if}
  </div>

  {#if layout === 'dialog' && activeEfforts.length > 0}
    <div class="effort-col">
      <div class="col-head">Effort</div>
      <button
        type="button"
        class="model-row"
        class:selected={!activeEffort}
        onclick={() => onPickEffort('')}
      >
        <span class="check" aria-hidden="true">
          {#if !activeEffort}
            <Check size={14} strokeWidth={2} />
          {/if}
        </span>
        <span class="m-name">Default</span>
      </button>
      {#each activeEfforts as eff (eff.id)}
        <button
          type="button"
          class="model-row"
          class:selected={activeEffort === eff.id}
          onclick={() => onPickEffort(eff.id)}
        >
          <span class="check" aria-hidden="true">
            {#if activeEffort === eff.id}
              <Check size={14} strokeWidth={2} />
            {/if}
          </span>
          <span class="m-name">{eff.name}</span>
        </button>
      {/each}
    </div>
  {/if}
</div>

<style>
  .body {
    display: flex;
    min-height: 180px;
    max-height: 260px;
  }
  .rail {
    width: 44px;
    flex: none;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 4px;
    padding: 6px 4px;
    border-right: 1px solid var(--line);
  }
  .rail-btn {
    width: 32px;
    height: 32px;
    border-radius: var(--radius-sm);
    display: inline-flex;
    align-items: center;
    justify-content: center;
  }
  .rail-btn:hover:not(:disabled),
  .rail-btn.active {
    background: var(--hover);
  }
  .rail-btn.dimmed {
    opacity: 0.4;
  }
  .models-col,
  .effort-col {
    flex: 1;
    min-width: 0;
    overflow: auto;
    padding: 6px;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .effort-col {
    max-width: 150px;
    border-left: 1px solid var(--line);
  }
  .col-head {
    padding: 4px 8px;
    font-size: 11px;
    font-weight: 600;
    color: var(--faint);
    text-transform: uppercase;
    letter-spacing: 0.04em;
  }
  .model-row {
    display: flex;
    align-items: center;
    gap: 8px;
    height: 32px;
    padding: 0 8px;
    border-radius: var(--radius-sm);
    font-size: 13px;
    color: var(--text);
    text-align: left;
  }
  .model-row:hover,
  .model-row.selected {
    background: var(--hover);
  }
  .check {
    width: 14px;
    flex-shrink: 0;
    color: var(--accent);
    font-size: 12px;
  }
  .m-name {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .ack-note {
    margin: 8px;
    font-size: 12.5px;
    color: var(--muted);
  }
</style>
