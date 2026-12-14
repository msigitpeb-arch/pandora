<script lang="ts">
  import { Settings } from '@lucide/svelte';
  import AgentModelPicker from '$lib/components/AgentModelPicker.svelte';
  import NewOrchAgentTrigger from '$lib/components/NewOrchAgentTrigger.svelte';
  import { fullEffortLabel, shortEffortLabel } from '$lib/stores/agentPickerLogic';
  import type { AgentInfo } from '$lib/stores/coreLogic';
  import { canUseChat } from '$lib/stores/nameLogic';
  import { AGENT_DISPLAY_NAMES } from '$lib/stores/sidebarLogic';

  interface Props {
    agents: AgentInfo[];
    selectedAgent: string;
    openIn: 'chat' | 'terminal';
    model: string;
    effort: string;
    onSelectAgent: (id: string) => void;
    onSelectOpenIn: (mode: 'chat' | 'terminal') => void;
    onSelectModel: (val: string) => void;
    onSelectEffort: (val: string) => void;
    onOpenAgentsPage?: () => void;
  }

  let {
    agents,
    selectedAgent,
    openIn,
    model,
    effort,
    onSelectAgent,
    onSelectOpenIn,
    onSelectModel,
    onSelectEffort,
    onOpenAgentsPage
  }: Props = $props();

  let pickerOpen = $state(false);

  const activeAgent = $derived(agents.find((a) => a.id === selectedAgent));
  const agentName = $derived(
    AGENT_DISPLAY_NAMES[selectedAgent] ?? activeAgent?.name ?? selectedAgent
  );
  const chatAllowed = $derived(canUseChat(activeAgent).allowed);
  const effortLabel = $derived(shortEffortLabel(effort));
  const effortValues = $derived(
    (activeAgent?.effort_values ?? [])
      .filter((id) => id.toLowerCase() !== 'none')
      .map((id) => ({ id, name: fullEffortLabel(id) ?? id }))
  );
</script>

<div class="wrap">
  <div class="head-row">
    <span class="label-text">Agent <span class="opt">[Opsional]</span></span>
    {#if onOpenAgentsPage}
      <button
        type="button"
        class="gear-btn"
        aria-label="Pengaturan agent"
        title="Pengaturan agent"
        onclick={onOpenAgentsPage}
      >
        <Settings size={14} strokeWidth={1.75} aria-hidden="true" />
      </button>
    {/if}
  </div>

  <NewOrchAgentTrigger
    {selectedAgent}
    {agentName}
    {model}
    {effortLabel}
    {openIn}
    {chatAllowed}
    {pickerOpen}
    onTogglePicker={() => (pickerOpen = !pickerOpen)}
    onToggleOpenIn={() =>
      onSelectOpenIn(openIn === 'terminal' && chatAllowed ? 'chat' : 'terminal')}
  />

  {#if pickerOpen}
    <AgentModelPicker
      open={pickerOpen}
      layout="dialog"
      {agents}
      currentAgent={selectedAgent}
      currentModel={model || null}
      {effortValues}
      currentEffort={effort || null}
      onSelectSameAgent={(m, e) => {
        if (m !== undefined) onSelectModel(m);
        if (e !== undefined) onSelectEffort(e);
      }}
      onSelectOtherAgent={(pending) => {
        onSelectAgent(pending.agent);
        onSelectModel(pending.model ?? '');
        onSelectEffort(pending.effort ?? '');
      }}
      onClose={() => (pickerOpen = false)}
    />
  {/if}
</div>

<style>
  .wrap {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .head-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }

  .label-text {
    font-size: 13px;
    color: var(--muted);
  }

  .opt {
    color: var(--faint);
  }

  .gear-btn {
    width: 24px;
    height: 24px;
    border-radius: 6px;
    color: var(--muted);
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .gear-btn:hover {
    background: var(--hover);
    color: var(--text);
  }
</style>
