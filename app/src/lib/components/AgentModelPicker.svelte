<script lang="ts">
  import { tick } from 'svelte';
  import PickerBody from '$lib/components/PickerBody.svelte';
  import PickerFooter from '$lib/components/PickerFooter.svelte';
  import PickerSearch from '$lib/components/PickerSearch.svelte';
  import { pop } from '$lib/motion/transitions';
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
    onConfirmSwitchAgent?: (pending: PendingAgentSwitch) => void;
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
    onConfirmSwitchAgent,
    onCancelSwitch,
    onRefreshAgents,
    onClose
  }: Props = $props();

  let query = $state('');
  let selectedAgentId = $state('');
  let popEl: HTMLDivElement | undefined = $state();
  let searchEl: HTMLInputElement | undefined = $state();

  const searchingAll = $derived(query.trim().length > 0);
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
  const showSwitchAction = $derived(
    layout === 'composer' &&
      Boolean(
        activeEntry &&
        activeEntry.id !== currentAgent &&
        !activeEntry.ackMissing &&
        activeEntry.hasChat
      )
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
    selectedAgentId = entry.id;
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

  function confirmSwitch() {
    if (!activeEntry) return;
    const m = activeEntry.models.find((x) => x.id === activeModel) ?? activeEntry.models[0];
    const pending = createPendingSwitch(activeEntry, m, activeEffort ?? undefined);
    if (onConfirmSwitchAgent) onConfirmSwitchAgent(pending);
    else onSelectOtherAgent(pending);
    onClose();
  }
</script>

{#if open}
  <div
    class="picker"
    class:dialog-layout={layout === 'dialog'}
    role="dialog"
    aria-label="Pilih agent dan model"
    tabindex="-1"
    transition:pop={{ side: 'bottom', duration: 150 }}
    bind:this={popEl}
    onkeydown={(e) => handlePickerKeyDown(e, popEl, onClose)}
  >
    <PickerSearch
      bind:query
      bind:inputEl={searchEl}
      activeAgentName={activeEntry?.name}
      {onRefreshAgents}
    />

    <PickerBody
      {layout}
      entries={filtered}
      {activeEntry}
      {activeModel}
      {activeEfforts}
      {activeEffort}
      {searchingAll}
      onSelectAgent={selectAgent}
      onPickModel={pickModel}
      onPickEffort={pickEffort}
    />

    {#if showSwitchAction}
      <PickerFooter
        targetAgentName={activeEntry?.name ?? ''}
        hasPendingSwitch={Boolean(pendingSwitch)}
        onConfirmSwitch={confirmSwitch}
        {onCancelSwitch}
      />
    {/if}
  </div>
{/if}

<style>
  .picker {
    position: absolute;
    right: 0;
    bottom: 100%;
    width: min(560px, 100%);
    margin-bottom: 8px;
    background: var(--popover);
    border: 1px solid var(--line-strong);
    border-radius: var(--radius-md);
    box-shadow: var(--shadow-popover);
    z-index: 12;
    overflow: hidden;
  }
  .picker.dialog-layout {
    position: static;
    width: 100%;
    margin-bottom: 0;
  }
</style>
