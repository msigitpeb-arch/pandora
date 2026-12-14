<script lang="ts">
  import { tick } from 'svelte';
  import PickerBody from '$lib/components/PickerBody.svelte';
  import PickerEffort from '$lib/components/PickerEffort.svelte';
  import PickerFooter from '$lib/components/PickerFooter.svelte';
  import PickerSearch from '$lib/components/PickerSearch.svelte';
  import type { ModelOption } from '$lib/ipc/types';
  import {
    buildPickerEntries,
    createPendingSwitch,
    filterPickerEntries,
    handlePickerKeyDown,
    resolveActiveEffort,
    resolveActiveModel,
    type PendingAgentSwitch,
    type PickerAgentEntry
  } from '$lib/stores/agentPickerLogic';
  import type { AgentInfo } from '$lib/stores/coreLogic';

  interface Props {
    open: boolean;
    layout?: 'composer' | 'dialog';
    agents: AgentInfo[];
    currentAgent: string;
    currentModel: string | null;
    effortValues: ModelOption[];
    currentEffort: string | null;
    sessionModels?: ModelOption[];
    pendingSwitch?: PendingAgentSwitch | null;
    onSelectSameAgent: (model?: string, effort?: string) => void;
    onSelectOtherAgent: (pending: PendingAgentSwitch) => void;
    onCancelSwitch?: () => void;
    onRefreshAgents?: () => void;
    onClose: () => void;
  }

  let {
    open,
    layout = 'composer',
    agents,
    currentAgent,
    currentModel,
    effortValues,
    currentEffort,
    sessionModels = [],
    pendingSwitch = null,
    onSelectSameAgent,
    onSelectOtherAgent,
    onCancelSwitch,
    onRefreshAgents,
    onClose
  }: Props = $props();

  let query = $state('');
  let selectedAgentId = $state('');
  let popEl: HTMLDivElement | undefined = $state();
  let searchEl: HTMLInputElement | undefined = $state();

  const effectiveAgent = $derived(pendingSwitch?.agent ?? currentAgent);
  const allEntries = $derived(
    buildPickerEntries(agents, currentAgent, sessionModels, effortValues)
  );
  const filtered = $derived(filterPickerEntries(allEntries, query));
  const activeEntry = $derived<PickerAgentEntry | undefined>(
    filtered.find((e) => e.id === selectedAgentId) ??
      filtered.find((e) => e.id === effectiveAgent) ??
      filtered[0]
  );
  const activeModel = $derived(
    resolveActiveModel(activeEntry, currentAgent, currentModel, pendingSwitch)
  );
  const activeEfforts = $derived(activeEntry?.effortValues ?? []);
  const activeEffort = $derived(
    resolveActiveEffort(activeEntry, currentAgent, currentEffort, pendingSwitch)
  );

  $effect(() => {
    if (!open) return;
    selectedAgentId = effectiveAgent;
    query = '';
    void tick().then(() => searchEl?.focus());
  });

  $effect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (popEl && !popEl.contains(e.target as Node)) onClose();
    };
    window.addEventListener('pointerdown', onPointerDown);
    return () => window.removeEventListener('pointerdown', onPointerDown);
  });

  function selectAgent(id: string) {
    selectedAgentId = id;
    if (layout !== 'dialog' || id === currentAgent) return;
    const entry = allEntries.find((e) => e.id === id);
    if (entry && !entry.ackMissing) {
      onSelectOtherAgent(createPendingSwitch(entry, entry.models[0], undefined));
    }
  }

  function pickModel(entry: PickerAgentEntry, model: ModelOption) {
    if (entry.ackMissing || (layout === 'composer' && !entry.hasChat)) return;
    if (entry.id === currentAgent) {
      onCancelSwitch?.();
      onSelectSameAgent(model.id, undefined);
      onClose();
    } else {
      onSelectOtherAgent(createPendingSwitch(entry, model, activeEffort ?? undefined));
    }
  }

  function pickEffort(effortId: string) {
    if (!activeEntry) return;
    if (activeEntry.id === currentAgent) {
      onSelectSameAgent(undefined, effortId);
    } else {
      const m = activeEntry.models.find((x) => x.id === activeModel) ?? activeEntry.models[0];
      onSelectOtherAgent(createPendingSwitch(activeEntry, m, effortId));
    }
  }
</script>

{#if open}
  <div
    class="picker"
    class:dialog-layout={layout === 'dialog'}
    role="dialog"
    aria-label="Pilih agent dan model"
    tabindex="-1"
    bind:this={popEl}
    onkeydown={(e) => handlePickerKeyDown(e, popEl, onClose)}
  >
    <PickerSearch bind:query bind:inputEl={searchEl} {onRefreshAgents} />

    <PickerBody
      {layout}
      entries={filtered}
      {activeEntry}
      {activeModel}
      {activeEfforts}
      {activeEffort}
      onSelectAgent={selectAgent}
      onPickModel={pickModel}
      onPickEffort={pickEffort}
    />

    {#if layout === 'composer' && activeEfforts.length > 0 && !activeEntry?.ackMissing}
      <PickerEffort efforts={activeEfforts} {activeEffort} onPickEffort={pickEffort} />
    {/if}

    {#if pendingSwitch}
      <PickerFooter {pendingSwitch} onCancel={onCancelSwitch} />
    {/if}
  </div>
{/if}

<style>
  .picker {
    position: absolute;
    right: 0;
    bottom: 100%;
    width: min(520px, 100%);
    margin-bottom: 8px;
    background: #242424;
    border: 1px solid var(--line-strong);
    border-radius: var(--radius-md);
    box-shadow: var(--shadow-popover);
    z-index: 12;
    overflow: hidden;
    animation: pop-in 100ms ease-out;
  }
  .picker.dialog-layout {
    position: static;
    width: 100%;
    margin-bottom: 0;
  }
  @keyframes pop-in {
    from {
      opacity: 0;
      transform: scale(0.98);
    }
    to {
      opacity: 1;
      transform: scale(1);
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .picker {
      animation: none;
    }
  }
</style>
