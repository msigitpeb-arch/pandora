<script lang="ts">
  import Composer from '$lib/components/Composer.svelte';
  import SessionChatView from '$lib/components/SessionChatView.svelte';
  import { chatStore } from '$lib/stores/chat.svelte';
  import { coreStore } from '$lib/stores/core.svelte';
  import type { Orchestrator } from '$lib/stores/coreLogic';
  import { sessionStore } from '$lib/stores/session.svelte';
  import { buildSessionChatConfig, formatReplyQuote } from '$lib/stores/sessionLogic';

  interface Props {
    orch: Orchestrator;
    onOpenNewOrch: () => void;
    onOpenAttach: () => void;
    onPickSwitchAgent: (targetAgent: string) => void;
  }

  let { orch, onOpenNewOrch, onOpenAttach, onPickSwitchAgent }: Props = $props();
  let draft = $state('');

  const sessionItems = $derived(sessionStore.itemsByOrch[orch.id] ?? []);
  const sessionState = $derived(sessionStore.stateByOrch[orch.id]);
  const stopping = $derived(Boolean(sessionStore.stoppingByOrch[orch.id]));
  const pendingSwitch = $derived(sessionStore.pendingSwitchByOrch[orch.id] ?? null);
  const sessionChatConfig = $derived.by(() => {
    const meta = sessionStore.metaByOrch[orch.id];
    return buildSessionChatConfig(
      meta?.models ?? [],
      meta?.current_model ?? null,
      meta?.effort_values ?? [],
      meta?.current_effort ?? null,
      sessionState,
      () => void sessionStore.cancel(orch.id),
      (model, effort) => void sessionStore.setModel(orch.id, model, effort),
      stopping
    );
  });

  $effect(() => {
    void sessionStore.load(orch.id);
  });

  async function handleSendToSession(text: string) {
    await sessionStore.send(orch.id, text);
  }

  function handleReply(answerText: string) {
    draft = `${formatReplyQuote(answerText)}${draft}`;
    document.getElementById('pandora-input')?.focus();
  }
</script>

<div class="scroll-area">
  <SessionChatView
    {orch}
    items={sessionItems}
    {sessionState}
    {stopping}
    userStartMsByItemId={sessionStore.userStartMsByItemId}
    onSend={(t) => void handleSendToSession(t)}
    onAnswerPermission={(reqId, optId) => void sessionStore.answerPermission(orch.id, reqId, optId)}
    onReply={handleReply}
    {onOpenNewOrch}
  />
</div>

<Composer
  {orch}
  bind:draft
  agents={coreStore.model.agents}
  bypassActive={Boolean(coreStore.bypassByAgent[orch.agent])}
  worktreeFiles={chatStore.filesByOrch[orch.id] ?? []}
  attachments={chatStore.attachments}
  sessionChat={sessionChatConfig}
  {pendingSwitch}
  onRemoveAttach={(id) => chatStore.removeAttachment(id)}
  {onOpenAttach}
  {onPickSwitchAgent}
  onSelectOtherAgent={(p) => sessionStore.setPendingSwitch(orch.id, p)}
  onConfirmSwitchAgent={(p) => void sessionStore.switchAgent(orch.id, p.agent, p.model, p.effort)}
  onCancelSwitch={() => sessionStore.setPendingSwitch(orch.id, null)}
  onRefreshAgents={() => void coreStore.refreshSnapshot()}
  onSend={handleSendToSession}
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
    background: var(--pane);
  }
</style>
