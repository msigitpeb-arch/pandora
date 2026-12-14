<script lang="ts">
  import ComposerChips from '$lib/components/ComposerChips.svelte';
  import ComposerPopovers from '$lib/components/ComposerPopovers.svelte';
  import ComposerToolbar from '$lib/components/ComposerToolbar.svelte';
  import ModelPopover from '$lib/components/ModelPopover.svelte';
  import {
    applyMenuSelection,
    buildMenuItems,
    formatComposerPayload,
    type AttachedChip
  } from '$lib/stores/composerLogic';
  import type { AgentInfo, Orchestrator } from '$lib/stores/coreLogic';
  import { formatModelEffortLabel, type SessionChatConfig } from '$lib/stores/sessionLogic';
  import { AGENT_DISPLAY_NAMES } from '$lib/stores/sidebarLogic';

  interface Props {
    orch: Orchestrator | null;
    agents: AgentInfo[];
    worktreeFiles: string[];
    attachments: AttachedChip[];
    bypassActive?: boolean;
    sessionChat?: SessionChatConfig | null;
    onRemoveAttach: (id: string) => void;
    onOpenAttach: () => void;
    onPickSwitchAgent: (targetAgent: string) => void;
    onSend: (text: string) => Promise<void>;
  }

  let {
    orch,
    agents,
    worktreeFiles,
    attachments,
    bypassActive = false,
    sessionChat = null,
    onRemoveAttach,
    onOpenAttach,
    onPickSwitchAgent,
    onSend
  }: Props = $props();

  let draft = $state('');
  let error = $state('');
  let busy = $state(false);
  let agentMenuOpen = $state(false);
  let modelMenuOpen = $state(false);

  const modelLabel = $derived(
    sessionChat
      ? formatModelEffortLabel(
          sessionChat.models,
          sessionChat.currentModel,
          sessionChat.effortValues,
          sessionChat.currentEffort
        )
      : null
  );

  const menuItems = $derived(buildMenuItems(draft, worktreeFiles));
  const agentName = $derived(
    orch ? (AGENT_DISPLAY_NAMES[orch.agent] ?? orch.agent) : 'Claude Code'
  );
  const otherAgents = $derived(
    (agents.length > 0
      ? agents.map((a) => ({ id: a.id, label: a.name }))
      : Object.entries(AGENT_DISPLAY_NAMES).map(([id, label]) => ({ id, label }))
    ).filter((a) => a.id !== orch?.agent)
  );

  function handleKeyDown(e: KeyboardEvent) {
    if (e.key === 'Escape' && (agentMenuOpen || modelMenuOpen)) {
      agentMenuOpen = false;
      modelMenuOpen = false;
      return;
    }
    if (e.key !== 'Enter' || e.shiftKey) return;
    if (e.isComposing || e.keyCode === 229) return;
    e.preventDefault();
    (e.currentTarget as HTMLTextAreaElement).form?.requestSubmit();
  }

  async function submit(e: SubmitEvent) {
    e.preventDefault();
    if (!orch) {
      error = 'Pilih atau buat orchestrator dulu.';
      return;
    }
    const payload = formatComposerPayload(draft, attachments);
    if (!payload) {
      error = 'Tulis pesan atau lampirkan file dulu.';
      return;
    }
    busy = true;
    error = '';
    try {
      await onSend(payload);
      draft = '';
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
      {agentMenuOpen}
      orchCode={orch ? `O${orch.number}` : ''}
      {otherAgents}
      onPickMenu={(item) => (draft = applyMenuSelection(draft, item))}
      onPickAgent={(id) => {
        agentMenuOpen = false;
        onPickSwitchAgent(id);
      }}
    />

    {#if sessionChat}
      <ModelPopover
        open={modelMenuOpen}
        models={sessionChat.models}
        currentModel={sessionChat.currentModel}
        effortValues={sessionChat.effortValues}
        currentEffort={sessionChat.currentEffort}
        onPickModel={(id) => {
          modelMenuOpen = false;
          sessionChat.onSetModel(id, undefined);
        }}
        onPickEffort={(eff) => {
          modelMenuOpen = false;
          sessionChat.onSetModel(undefined, eff);
        }}
      />
    {/if}

    <form class="box" onsubmit={submit}>
      <ComposerChips {attachments} onRemove={onRemoveAttach} />

      <label for="pandora-input" class="visually-hidden">Pesan</label>
      <textarea
        id="pandora-input"
        rows="1"
        disabled={!orch}
        bind:value={draft}
        placeholder={orch
          ? 'Tanya apa saja, @ untuk file, / untuk perintah'
          : 'Pilih atau buat orchestrator dulu'}
        oninput={() => (error = '')}
        onkeydown={handleKeyDown}
      ></textarea>

      <ComposerToolbar
        {agentName}
        {agentMenuOpen}
        {bypassActive}
        disabled={!orch}
        {busy}
        chatMode={Boolean(sessionChat)}
        sessionBusy={sessionChat?.busy ?? false}
        {modelLabel}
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

    <div class="meta-row">
      <span>{orch ? `O${orch.number} · ${orch.agent}` : 'Belum ada orchestrator'}</span>
      {#if orch?.branch}
        <span>worktree {orch.branch}</span>
      {/if}
      {#if error}
        <span class="err" role="alert">{error}</span>
      {/if}
    </div>
  </div>
</div>

<style>
  .composer-wrap {
    position: relative;
    z-index: 2;
    flex: none;
    padding: 0 16px 14px;
  }
  .composer-inner {
    width: min(760px, 100%);
    margin: 0 auto;
    position: relative;
  }
  .box {
    background: var(--raised);
    border: 1px solid var(--line-strong);
    border-radius: var(--radius-lg);
    padding: 12px 14px;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .box:focus-within {
    border-color: var(--muted);
  }
  .box:has(textarea:focus-visible) {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }
  textarea {
    background: transparent;
    border: none;
    color: var(--text);
    font-size: 15px;
    line-height: 1.5;
    padding: 4px 0;
    font-family: inherit;
    resize: none;
  }
  textarea:focus-visible {
    outline: none;
    box-shadow: none;
  }
  textarea:disabled {
    opacity: 0.55;
    cursor: not-allowed;
  }
  .meta-row {
    display: flex;
    gap: 14px;
    padding: 6px 6px 0;
    font-size: 11.5px;
    color: var(--faint);
    font-family: var(--font-mono);
    flex-wrap: wrap;
  }
  .err {
    color: var(--red);
  }
</style>
