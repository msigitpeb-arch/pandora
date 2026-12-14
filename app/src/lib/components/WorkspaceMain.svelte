<script lang="ts">
  import AttachDialog from '$lib/components/AttachDialog.svelte';
  import ChatView from '$lib/components/ChatView.svelte';
  import Composer from '$lib/components/Composer.svelte';
  import DotField from '$lib/components/DotField.svelte';
  import OrchTerminalView from '$lib/components/OrchTerminalView.svelte';
  import TabBar from '$lib/components/TabBar.svelte';
  import WorkerView from '$lib/components/WorkerView.svelte';
  import { chatStore } from '$lib/stores/chat.svelte';
  import { coreStore } from '$lib/stores/core.svelte';
  import { buildTabViews, type TabRef } from '$lib/stores/tabLogic';

  interface Props {
    onOpenNewOrch: () => void;
  }

  let { onOpenNewOrch }: Props = $props();
  let attachOpen = $state(false);

  const showDotField = $derived(coreStore.page === 'chat' && !coreStore.showOrchTerm);
  const tabViews = $derived(
    buildTabViews(coreStore.openTabs, coreStore.activeTab, coreStore.model)
  );
  const activeWorkerTask = $derived(
    coreStore.activeWorker?.task_id != null
      ? coreStore.model.tasks.find((t) => t.id === coreStore.activeWorker?.task_id)
      : undefined
  );
  const activeWorkerPane = $derived(
    coreStore.activeWorker?.pane_id != null
      ? coreStore.model.panes.find((p) => p.id === coreStore.activeWorker?.pane_id)
      : undefined
  );
  const activeOrchPane = $derived(coreStore.activeOrch?.pane_id ?? null);
  const currentMessages = $derived(
    activeOrchPane != null ? (chatStore.messagesByPane[activeOrchPane] ?? []) : []
  );
  const currentArchives = $derived(
    coreStore.activeOrch ? (chatStore.archivesByOrch[coreStore.activeOrch.id] ?? []) : []
  );

  function handlePickTab(ref: TabRef) {
    if (ref.kind === 'orch') coreStore.openOrchestrator(ref.id);
    else coreStore.openWorker(ref.id);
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
  showTermToggle={coreStore.page === 'chat'}
  showOrchTerm={coreStore.showOrchTerm}
  canNewTab={Boolean(coreStore.activeProject)}
  onPick={handlePickTab}
  onClose={(ref) => coreStore.closeTab(ref)}
  onNewTab={onOpenNewOrch}
  onToggleTerm={() => coreStore.toggleOrchTerm()}
/>

<div class="scroll-area">
  {#if coreStore.page === 'worker' && coreStore.activeWorker}
    <WorkerView
      worker={coreStore.activeWorker}
      task={activeWorkerTask}
      pane={activeWorkerPane}
      paneState={coreStore.activeWorker.pane_id != null
        ? coreStore.model.paneStates[coreStore.activeWorker.pane_id]
        : undefined}
      rendererPref={coreStore.rendererPref}
    />
  {:else if coreStore.page === 'chat' && coreStore.showOrchTerm && coreStore.activeOrch}
    <OrchTerminalView
      orch={coreStore.activeOrch}
      rendererPref={coreStore.rendererPref}
      onStartPane={(id) => coreStore.startOrchPane(id)}
    />
  {:else}
    <ChatView
      orch={coreStore.activeOrch}
      canCreateOrch={Boolean(coreStore.activeProject)}
      messages={currentMessages}
      archives={currentArchives}
      mode={activeOrchPane != null
        ? (chatStore.modeByPane[activeOrchPane] ?? 'transcript')
        : 'transcript'}
      blockedPrompt={activeOrchPane != null
        ? (chatStore.permPromptByPane[activeOrchPane] ?? null)
        : null}
      switchPending={chatStore.switchPending}
      onSend={(t) => void handleSendToOrch(t)}
      onAllow={() =>
        activeOrchPane != null && void chatStore.answerPermission(activeOrchPane, true)}
      onDeny={() =>
        activeOrchPane != null && void chatStore.answerPermission(activeOrchPane, false)}
      onOpenTerminal={() => coreStore.toggleOrchTerm()}
      {onOpenNewOrch}
      onConfirmSwitch={() => void handleConfirmSwitch()}
      onCancelSwitch={() => void chatStore.cancelSwitch()}
    />
  {/if}
</div>

{#if showDotField}
  <Composer
    orch={coreStore.activeOrch}
    agents={coreStore.model.agents}
    bypassActive={Boolean(
      coreStore.activeOrch && coreStore.bypassByAgent[coreStore.activeOrch.agent]
    )}
    worktreeFiles={coreStore.activeOrch
      ? (chatStore.filesByOrch[coreStore.activeOrch.id] ?? [])
      : []}
    attachments={chatStore.attachments}
    onRemoveAttach={(id) => chatStore.removeAttachment(id)}
    onOpenAttach={() => (attachOpen = true)}
    onPickSwitchAgent={(to) => {
      if (!coreStore.activeOrch) return;
      chatStore.requestSwitch(
        coreStore.activeOrch,
        to,
        currentMessages.length + currentArchives.length > 0
      );
    }}
    onSend={handleSendToOrch}
  />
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
</style>
