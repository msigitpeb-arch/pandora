<script lang="ts">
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
        <svg
          width="14"
          height="14"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="1.75"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <path
            d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"
          ></path>
          <circle cx="12" cy="12" r="3"></circle>
        </svg>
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
