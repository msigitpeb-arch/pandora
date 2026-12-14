<script lang="ts">
  import AgentModelPicker from '$lib/components/AgentModelPicker.svelte';
  import ComposerChips from '$lib/components/ComposerChips.svelte';
  import ComposerMeta from '$lib/components/ComposerMeta.svelte';
  import ComposerPopovers from '$lib/components/ComposerPopovers.svelte';
  import ComposerToolbar from '$lib/components/ComposerToolbar.svelte';
  import { type PendingAgentSwitch } from '$lib/stores/agentPickerLogic';
  import {
    applyMenuSelection,
    buildComposerPillParts,
    buildMenuItems,
    formatWorktreeLabel,
    isComposerSubmitKey,
    isMenuTriggerActive,
    listOtherAgents,
    submitComposerPayload,
    type AttachedChip
  } from '$lib/stores/composerLogic';
  import type { AgentInfo, Orchestrator } from '$lib/stores/coreLogic';
  import type { SessionChatConfig } from '$lib/stores/sessionLogic';
  import { AGENT_DISPLAY_NAMES } from '$lib/stores/sidebarLogic';

  interface Props {
    orch: Orchestrator | null;
    agents: AgentInfo[];
    worktreeFiles: string[];
    attachments: AttachedChip[];
    bypassActive?: boolean;
    sessionChat?: SessionChatConfig | null;
    pendingSwitch?: PendingAgentSwitch | null;
    draft?: string;
    onRemoveAttach: (id: string) => void;
    onOpenAttach: () => void;
    onPickSwitchAgent: (targetAgent: string) => void;
    onSelectOtherAgent?: (pending: PendingAgentSwitch) => void;
    onConfirmSwitchAgent?: (pending: PendingAgentSwitch) => void;
    onCancelSwitch?: () => void;
    onRefreshAgents?: () => void;
    onSend: (text: string) => Promise<void>;
  }

  let {
    orch,
    agents,
    worktreeFiles,
    attachments,
    bypassActive = false,
    sessionChat = null,
    pendingSwitch = null,
    draft = $bindable(''),
    onRemoveAttach,
    onOpenAttach,
    onPickSwitchAgent,
    onSelectOtherAgent,
    onConfirmSwitchAgent,
    onCancelSwitch,
    onRefreshAgents,
    onSend
  }: Props = $props();

  let error = $state('');
  let busy = $state(false);
  let agentMenuOpen = $state(false);
  let modelMenuOpen = $state(false);

  const pillAgent = $derived(pendingSwitch?.agent ?? orch?.agent ?? 'claude');
  const pillParts = $derived(
    buildComposerPillParts(sessionChat, pendingSwitch, orch?.agent ?? 'claude')
  );

  const menuItems = $derived(buildMenuItems(draft, worktreeFiles));
  const menuActive = $derived(isMenuTriggerActive(draft));
  const stopping = $derived(Boolean(sessionChat?.stopping));
  const placeholderText = $derived(
    !orch
      ? 'Pilih atau buat orchestrator dulu'
      : stopping
        ? 'Antre pesan untuk dijalankan setelah berhenti'
        : 'Tanya apa saja, @ untuk file, / untuk perintah'
  );
  const agentName = $derived(
    orch ? (AGENT_DISPLAY_NAMES[orch.agent] ?? orch.agent) : 'Claude Code'
  );
  const otherAgents = $derived(listOtherAgents(agents, orch?.agent));
  const worktreeLabel = $derived(formatWorktreeLabel(orch));

  function handleKeyDown(e: KeyboardEvent) {
    if (e.key === 'Escape' && (agentMenuOpen || modelMenuOpen)) {
      agentMenuOpen = false;
      modelMenuOpen = false;
      return;
    }
    if (!isComposerSubmitKey(e)) return;
    e.preventDefault();
    (e.currentTarget as HTMLTextAreaElement).form?.requestSubmit();
  }

  async function submit(e: SubmitEvent) {
    e.preventDefault();
    busy = true;
    error = '';
    try {
      const validationError = await submitComposerPayload(orch, draft, attachments, onSend);
      if (validationError) error = validationError;
      else draft = '';
    } catch (err) {
      error = err instanceof Error ? err.message : String(err);
    } finally {
      busy = false;
    }
  }
</script>

<div class="composer-wrap">
  <div class="composer-inner">
    <ComposerPopovers
      {menuItems}
      {menuActive}
      {agentMenuOpen}
      orchCode={orch ? `O${orch.number}` : ''}
      {otherAgents}
      onPickMenu={(item) => (draft = applyMenuSelection(draft, item))}
      onPickAgent={(id) => {
        agentMenuOpen = false;
        onPickSwitchAgent(id);
      }}
    />

    {#if sessionChat && orch}
      <AgentModelPicker
        open={modelMenuOpen}
        layout="composer"
        {agents}
        currentAgent={orch.agent}
        currentModel={sessionChat.currentModel}
        effortValues={sessionChat.effortValues}
        currentEffort={sessionChat.currentEffort}
        sessionModels={sessionChat.models}
        {pendingSwitch}
        onSelectSameAgent={(m, eff) => sessionChat.onSetModel(m, eff)}
        onSelectOtherAgent={(p) => onSelectOtherAgent?.(p)}
        {onConfirmSwitchAgent}
        {onCancelSwitch}
        {onRefreshAgents}
        onClose={() => (modelMenuOpen = false)}
      />
    {/if}

    <form class="box" onsubmit={submit}>
      <ComposerChips {attachments} onRemove={onRemoveAttach} />
      <label for="pandora-input" class="visually-hidden">Pesan</label>
      <textarea
        id="pandora-input"
        rows="2"
        disabled={!orch}
        bind:value={draft}
        placeholder={placeholderText}
        oninput={() => (error = '')}
        onkeydown={handleKeyDown}
      ></textarea>

      <ComposerToolbar
        agentId={pillAgent}
        {agentName}
        {agentMenuOpen}
        {bypassActive}
        disabled={!orch}
        {busy}
        chatMode={Boolean(sessionChat)}
        sessionBusy={sessionChat?.busy ?? false}
        pillModel={pillParts?.model ?? null}
        pillEffort={pillParts?.effort ?? null}
        {modelMenuOpen}
        {onOpenAttach}
        onToggleAgentMenu={() => {
          modelMenuOpen = false;
          agentMenuOpen = !agentMenuOpen;
        }}
        onPickModelCmd={() => (draft = '/model')}
        onToggleModelMenu={() => {
          agentMenuOpen = false;
          modelMenuOpen = !modelMenuOpen;
        }}
        onCancel={sessionChat?.onCancel}
      />
    </form>

    <ComposerMeta {worktreeLabel} branch={orch?.branch} {error} />
  </div>
</div>

<style>
  .composer-wrap {
    position: relative;
    z-index: 2;
    flex: none;
    padding: 0 24px 14px;
    background: var(--pane);
  }
  .composer-inner {
    width: min(var(--col-read-max), 100%);
    margin: 0 auto;
    position: relative;
  }
  .box {
    min-height: 96px;
    background: var(--raised);
    border: 1px solid var(--border-composer);
    border-radius: 14px;
    padding: 6px;
    box-shadow: var(--shadow-xs);
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    gap: 8px;
  }
  .box:has(textarea:focus-visible) {
    border-color: var(--line-focus);
  }
  textarea {
    background: transparent;
    border: none;
    color: var(--text);
    font-size: 14px;
    line-height: 1.55;
    padding: 8px 10px;
    font-family: inherit;
    resize: none;
  }
  textarea::placeholder {
    color: var(--faint);
  }
  textarea:focus-visible {
    outline: none;
    box-shadow: none;
  }
  textarea:disabled {
    opacity: 0.55;
    cursor: not-allowed;
  }
</style>
