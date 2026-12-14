<script lang="ts">
  import AttachDialog from '$lib/components/AttachDialog.svelte';
  import ChatView from '$lib/components/ChatView.svelte';
  import Composer from '$lib/components/Composer.svelte';
  import DotField from '$lib/components/DotField.svelte';
  import OrchTerminalView from '$lib/components/OrchTerminalView.svelte';
  import SessionWorkspace from '$lib/components/SessionWorkspace.svelte';
  import TabBar from '$lib/components/TabBar.svelte';
  import WorkerView from '$lib/components/WorkerView.svelte';
  import XtermPane from '$lib/components/XtermPane.svelte';
  import { chatStore } from '$lib/stores/chat.svelte';
  import { chatModeFor } from '$lib/stores/chatLogic';
  import { coreStore } from '$lib/stores/core.svelte';
  import { sessionStore } from '$lib/stores/session.svelte';
  import { buildTabViews, type TabRef } from '$lib/stores/tabLogic';

  interface Props {
    onOpenNewOrch: () => void;
    onOpenDiff: () => void;
  }

  let { onOpenNewOrch, onOpenDiff }: Props = $props();
  let attachOpen = $state(false);

  const activeOrch = $derived(coreStore.activeOrch);
  const activeWorker = $derived(coreStore.activeWorker);
  const activeOrchPane = $derived(activeOrch?.pane_id ?? null);
  const isStructuredChat = $derived(activeOrch?.open_in === 'chat');
  const activeOrchMode = $derived(
    activeOrch
      ? chatModeFor(
          activeOrch.agent,
          activeOrchPane != null ? chatStore.modeByPane[activeOrchPane] : undefined
        )
      : 'transcript'
  );
  const isChatEmpty = $derived.by(() => {
    if (!activeOrch) return true;
    if (isStructuredChat) {
      return (sessionStore.itemsByOrch[activeOrch.id]?.length ?? 0) === 0;
    }
    if (coreStore.showOrchTerm || activeOrchMode !== 'transcript') return false;
    const hasPerm = Boolean(activeOrchPane != null && chatStore.permPromptByPane[activeOrchPane]);
    const hasSwitch = chatStore.switchPending?.orchId === activeOrch.id;
    return currentMessages.length === 0 && currentArchives.length === 0 && !hasPerm && !hasSwitch;
  });
  const showDotField = $derived(coreStore.page === 'chat' && isChatEmpty);
  const showComposer = $derived(
    coreStore.page === 'chat' &&
      (!activeOrch || activeOrchMode === 'terminal' || !coreStore.showOrchTerm)
  );
  const showTerminalArea = $derived(
    coreStore.page === 'worker' ||
      coreStore.page === 'shell' ||
      (coreStore.page === 'chat' &&
        Boolean(activeOrch) &&
        (activeOrchMode === 'terminal' || coreStore.showOrchTerm))
  );
  const tabViews = $derived(
    buildTabViews(
      coreStore.openTabs,
      coreStore.activeTab,
      coreStore.model,
      coreStore.shellOrchByPane
    )
  );
  const activeWorkerTask = $derived(
    activeWorker?.task_id != null
      ? coreStore.model.tasks.find((t) => t.id === activeWorker.task_id)
      : undefined
  );
  const activeWorkerPane = $derived(
    activeWorker?.pane_id != null
      ? coreStore.model.panes.find((p) => p.id === activeWorker.pane_id)
      : undefined
  );
  const currentMessages = $derived(
    activeOrchPane != null ? (chatStore.messagesByPane[activeOrchPane] ?? []) : []
  );
  const currentArchives = $derived(
    activeOrch ? (chatStore.archivesByOrch[activeOrch.id] ?? []) : []
  );

  function handlePickSwitchAgent(to: string) {
    if (!activeOrch) return;
    chatStore.requestSwitch(activeOrch, to, currentMessages.length + currentArchives.length > 0);
  }

  function handlePickTab(ref: TabRef) {
    if (ref.kind === 'orch') coreStore.openOrchestrator(ref.id);
    else if (ref.kind === 'worker') coreStore.openWorker(ref.id);
    else coreStore.openShell(ref.id);
  }

  async function handleSendToOrch(text: string) {
    const orch = coreStore.activeOrch;
    if (!orch) return;
    if (orch.pane_id == null) await coreStore.startOrchPane(orch.id);
    const updated = coreStore.model.orchestrators.find((o) => o.id === orch.id);
    if (updated?.pane_id != null) await chatStore.sendMessage(updated.pane_id, text);
  }

  async function handleConfirmSwitch() {
    const pending = chatStore.switchPending;
    if (!pending) return;
    await chatStore.executeSwitch(pending.orchId, pending.fromAgent, pending.toAgent);
    await coreStore.refreshSnapshot();
  }
</script>

{#if showDotField}
  <DotField />
{/if}

<TabBar
  tabs={tabViews}
  showTermToggle={coreStore.page === 'chat' &&
    Boolean(activeOrch) &&
    !isStructuredChat &&
    activeOrchMode === 'transcript'}
  showOrchTerm={coreStore.showOrchTerm}
  canNewTab={true}
  hasActiveOrch={Boolean(activeOrch)}
  onPick={handlePickTab}
  onClose={(ref) => coreStore.closeTab(ref)}
  onNewTab={onOpenNewOrch}
  onNewShell={() => void coreStore.spawnShellTab()}
  {onOpenDiff}
  onToggleTerm={() => coreStore.toggleOrchTerm()}
/>

{#if coreStore.page === 'chat' && activeOrch && isStructuredChat}
  <SessionWorkspace
    orch={activeOrch}
    {onOpenNewOrch}
    onOpenAttach={() => (attachOpen = true)}
    onPickSwitchAgent={handlePickSwitchAgent}
  />
{:else}
  <div class="scroll-area" class:no-scroll={showTerminalArea}>
    {#if coreStore.page === 'worker' && activeWorker}
      <WorkerView
        worker={activeWorker}
        task={activeWorkerTask}
        pane={activeWorkerPane}
        paneState={activeWorker.pane_id != null
          ? coreStore.model.paneStates[activeWorker.pane_id]
          : undefined}
        rendererPref={coreStore.rendererPref}
      />
    {:else if coreStore.page === 'shell' && coreStore.activeShellPaneId != null}
      <div class="shell-pane">
        {#key coreStore.activeShellPaneId}
          <XtermPane paneId={coreStore.activeShellPaneId} rendererPref={coreStore.rendererPref} />
        {/key}
      </div>
    {:else if coreStore.page === 'chat' && activeOrch && (activeOrchMode === 'terminal' || coreStore.showOrchTerm)}
      <OrchTerminalView
        orch={activeOrch}
        rendererPref={coreStore.rendererPref}
        showInput={activeOrchMode === 'transcript'}
        onStartPane={(id) => coreStore.startOrchPane(id)}
      />
    {:else}
      <ChatView
        orch={activeOrch}
        canCreateOrch={true}
        messages={currentMessages}
        archives={currentArchives}
        blockedPrompt={activeOrchPane != null
          ? (chatStore.permPromptByPane[activeOrchPane] ?? null)
          : null}
        switchPending={chatStore.switchPending}
        onSend={(t) => void handleSendToOrch(t)}
        onAllow={() =>
          activeOrchPane != null && void chatStore.answerPermission(activeOrchPane, true)}
        onDeny={() =>
          activeOrchPane != null && void chatStore.answerPermission(activeOrchPane, false)}
        {onOpenNewOrch}
        onConfirmSwitch={() => void handleConfirmSwitch()}
        onCancelSwitch={() => void chatStore.cancelSwitch()}
      />
    {/if}
  </div>

  {#if showComposer}
    <Composer
      orch={activeOrch}
      agents={coreStore.model.agents}
      bypassActive={Boolean(activeOrch && coreStore.bypassByAgent[activeOrch.agent])}
      worktreeFiles={activeOrch ? (chatStore.filesByOrch[activeOrch.id] ?? []) : []}
      attachments={chatStore.attachments}
      onRemoveAttach={(id) => chatStore.removeAttachment(id)}
      onOpenAttach={() => (attachOpen = true)}
      onPickSwitchAgent={handlePickSwitchAgent}
      onSend={handleSendToOrch}
    />
  {/if}
{/if}

<AttachDialog
  open={attachOpen}
  onClose={() => (attachOpen = false)}
  onAttach={(path, allow) => {
    if (!coreStore.activeOrch) return Promise.reject(new Error('Belum ada orchestrator'));
    return chatStore.addAttachment(coreStore.activeOrch.id, path, allow);
  }}
/>

<style>
  .scroll-area {
    position: relative;
    z-index: 1;
    flex: 1;
    min-height: 0;
    overflow: auto;
    display: flex;
    flex-direction: column;
  }
  .scroll-area.no-scroll {
    overflow: hidden;
  }
  .shell-pane {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    background: var(--bg);
  }
</style>
