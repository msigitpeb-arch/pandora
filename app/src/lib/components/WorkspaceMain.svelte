<script lang="ts">
  import ChatView from '$lib/components/ChatView.svelte';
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
      messages={activeOrchPane != null ? (chatStore.messagesByPane[activeOrchPane] ?? []) : []}
      archives={coreStore.activeOrch
        ? (chatStore.archivesByOrch[coreStore.activeOrch.id] ?? [])
        : []}
      mode={activeOrchPane != null
        ? (chatStore.modeByPane[activeOrchPane] ?? 'transcript')
        : 'transcript'}
      blockedPrompt={activeOrchPane != null
        ? (chatStore.permPromptByPane[activeOrchPane] ?? null)
        : null}
      onSend={(t) => void handleSendToOrch(t)}
      onAllow={() =>
        activeOrchPane != null && void chatStore.answerPermission(activeOrchPane, true)}
      onDeny={() =>
        activeOrchPane != null && void chatStore.answerPermission(activeOrchPane, false)}
      onOpenTerminal={() => coreStore.toggleOrchTerm()}
    />
  {/if}
</div>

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
