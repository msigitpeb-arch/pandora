<script lang="ts">
  import Composer from '$lib/components/Composer.svelte';
  import SessionChatView from '$lib/components/SessionChatView.svelte';
  import { chatStore } from '$lib/stores/chat.svelte';
  import { coreStore } from '$lib/stores/core.svelte';
  import type { Orchestrator } from '$lib/stores/coreLogic';
  import { sessionStore } from '$lib/stores/session.svelte';
  import { buildSessionChatConfig } from '$lib/stores/sessionLogic';

  interface Props {
    orch: Orchestrator;
    onOpenNewOrch: () => void;
    onOpenAttach: () => void;
    onPickSwitchAgent: (targetAgent: string) => void;
  }

  let { orch, onOpenNewOrch, onOpenAttach, onPickSwitchAgent }: Props = $props();

  const sessionItems = $derived(sessionStore.itemsByOrch[orch.id] ?? []);
  const sessionChatConfig = $derived.by(() => {
    const meta = sessionStore.metaByOrch[orch.id];
    return buildSessionChatConfig(
      meta?.models ?? [],
      meta?.current_model ?? null,
      meta?.effort_values ?? [],
      meta?.current_effort ?? null,
      sessionStore.stateByOrch[orch.id],
      () => void sessionStore.cancel(orch.id),
      (model, effort) => void sessionStore.setModel(orch.id, model, effort)
    );
  });

  $effect(() => {
    void sessionStore.load(orch.id);
  });

  async function handleSendToSession(text: string) {
    await sessionStore.send(orch.id, text);
  }
</script>

<div class="scroll-area">
  <SessionChatView
    {orch}
    items={sessionItems}
    userStartMsByItemId={sessionStore.userStartMsByItemId}
    onSend={(t) => void handleSendToSession(t)}
    onAnswerPermission={(reqId, optId) => void sessionStore.answerPermission(orch.id, reqId, optId)}
    {onOpenNewOrch}
  />
</div>

<Composer
  {orch}
  agents={coreStore.model.agents}
  bypassActive={Boolean(coreStore.bypassByAgent[orch.agent])}
  worktreeFiles={chatStore.filesByOrch[orch.id] ?? []}
  attachments={chatStore.attachments}
  sessionChat={sessionChatConfig}
  onRemoveAttach={(id) => chatStore.removeAttachment(id)}
  {onOpenAttach}
  {onPickSwitchAgent}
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
  }
</style>
