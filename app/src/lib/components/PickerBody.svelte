<script lang="ts">
  import { Check } from '@lucide/svelte';
  import AgentIcon from '$lib/components/AgentIcon.svelte';
  import PickerEffort from '$lib/components/PickerEffort.svelte';
  import type { ModelOption } from '$lib/ipc/types';
  import {
    shouldShowModelId,
    splitVisibleModels,
    type PickerAgentEntry
  } from '$lib/stores/agentPickerLogic';

  interface Props {
    layout: 'composer' | 'dialog';
    entries: PickerAgentEntry[];
    activeEntry: PickerAgentEntry | undefined;
    activeModel: string | null;
    activeEfforts: ModelOption[];
    activeEffort: string | null;
    searchingAll: boolean;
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
    searchingAll,
    onSelectAgent,
    onPickModel,
    onPickEffort
  }: Props = $props();

  let expandedAgents = $state<Record<string, boolean>>({});

  function toggleExpand(agentId: string) {
    expandedAgents = { ...expandedAgents, [agentId]: !expandedAgents[agentId] };
  }
</script>

<div class="body">
  {#if !searchingAll}
    <div
      class="rail"
      class:composer={layout === 'composer'}
      role="tablist"
      aria-label="Daftar agent"
      aria-orientation="vertical"
    >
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
          title={disabled ? `${entry.name} (Hanya terminal)` : entry.name}
          {disabled}
          onclick={() => onSelectAgent(entry.id)}
        >
          <AgentIcon agent={entry.id} size={16} />
        </button>
      {/each}
    </div>
  {/if}

  <div class="models-col">
    {#if searchingAll}
      {#if entries.length === 0}
        <p class="ack-note">Tidak ada model yang cocok.</p>
      {:else}
        {#each entries as entry (entry.id)}
          <div class="col-head">{entry.name}</div>
          {#if entry.ackMissing}
            <p class="ack-note">Aktifkan chat Claude di halaman Agent</p>
          {:else if entry.models.length === 0}
            <p class="ack-note">Model bawaan CLI</p>
          {:else}
            {#each entry.models as m (m.id)}
              {@const selected = activeEntry?.id === entry.id && activeModel === m.id}
              <button
                type="button"
                class="model-row"
                class:selected
                onclick={() => onPickModel(entry, m)}
              >
                <span class="check" aria-hidden="true">
                  {#if selected}<Check size={14} strokeWidth={2} />{/if}
                </span>
                <span class="m-name">{m.name}</span>
                {#if shouldShowModelId(m)}<span class="m-id">{m.id}</span>{/if}
              </button>
            {/each}
          {/if}
        {/each}
      {/if}
    {:else if activeEntry}
      {@const { visible, hiddenCount } = splitVisibleModels(
        activeEntry.models,
        searchingAll || Boolean(expandedAgents[activeEntry.id])
      )}
      <div class="col-head">{activeEntry.name}</div>
      {#if activeEntry.ackMissing}
        <p class="ack-note">Aktifkan chat Claude di halaman Agent</p>
      {:else if activeEntry.models.length === 0}
        <p class="ack-note">Model bawaan CLI</p>
      {:else}
        {#each visible as m (m.id)}
          <button
            type="button"
            class="model-row"
            class:selected={activeModel === m.id}
            onclick={() => onPickModel(activeEntry, m)}
          >
            <span class="check" aria-hidden="true">
              {#if activeModel === m.id}<Check size={14} strokeWidth={2} />{/if}
            </span>
            <span class="m-name">{m.name}</span>
            {#if shouldShowModelId(m)}<span class="m-id">{m.id}</span>{/if}
          </button>
        {/each}
        {#if hiddenCount > 0}
          <button type="button" class="more-btn" onclick={() => toggleExpand(activeEntry.id)}>
            Model lain ({hiddenCount})
          </button>
        {/if}
      {/if}
    {:else}
      <p class="ack-note">Tidak ada model yang cocok.</p>
    {/if}
  </div>

  {#if activeEfforts.length > 0 && !activeEntry?.ackMissing}
    <PickerEffort efforts={activeEfforts} {activeEffort} {onPickEffort} />
  {/if}
</div>

<style>
  .body {
    display: flex;
    min-height: 180px;
    max-height: 280px;
  }
  .rail {
    width: 46px;
    flex: none;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 4px;
    padding: 6px 4px;
    border-right: 1px solid var(--line);
  }
  .rail.composer {
    width: 40px;
  }
  .rail-btn {
    width: 28px;
    height: 28px;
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
  .models-col {
    flex: 1;
    min-width: 0;
    overflow: auto;
    padding: 6px;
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
    color: var(--text);
    display: inline-flex;
    align-items: center;
    justify-content: center;
  }
  .m-name,
  .m-id {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .m-name {
    min-width: 0;
  }
  .m-id {
    font-size: 11.5px;
    color: var(--faint);
  }
  .more-btn {
    height: 28px;
    padding: 0 8px 0 30px;
    border-radius: var(--radius-sm);
    font-size: 12px;
    color: var(--muted);
    text-align: left;
  }
  .more-btn:hover {
    background: var(--hover);
    color: var(--text);
  }
  .ack-note {
    margin: 8px;
    font-size: 12.5px;
    color: var(--muted);
  }
</style>
