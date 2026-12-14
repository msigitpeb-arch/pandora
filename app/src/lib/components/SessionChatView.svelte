<script lang="ts">
  import ChatEmpty from '$lib/components/ChatEmpty.svelte';
  import SessionTurn from '$lib/components/SessionTurn.svelte';
  import type { SessionItem } from '$lib/ipc/types';
  import type { Orchestrator } from '$lib/stores/coreLogic';
  import { groupTurns } from '$lib/stores/sessionLogic';
  import { AGENT_DISPLAY_NAMES } from '$lib/stores/sidebarLogic';

  interface Props {
    orch: Orchestrator | null;
    items: SessionItem[];
    userStartMsByItemId: Record<string, number>;
    onSend: (text: string) => void;
    onAnswerPermission: (requestId: string, optionId?: string) => void;
    onOpenNewOrch?: () => void;
  }

  let { orch, items, userStartMsByItemId, onSend, onAnswerPermission, onOpenNewOrch }: Props =
    $props();

  let threadEl: HTMLElement | undefined = $state();
  let stickToBottom = $state(true);

  const agentName = $derived(orch ? (AGENT_DISPLAY_NAMES[orch.agent] ?? orch.agent) : 'Agent');
  const turns = $derived(groupTurns(items, userStartMsByItemId));

  const latestCompletedAnswer = $derived.by(() => {
    for (let i = turns.length - 1; i >= 0; i -= 1) {
      const t = turns[i];
      if (!t.running && t.end && t.answer.length > 0) {
        return t.answer.map((a) => a.text).join('\n');
      }
    }
    return '';
  });

  $effect(() => {
    const scroller = threadEl?.closest('.scroll-area');
    if (!scroller) return;
    const onScroll = () => {
      stickToBottom = scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 40;
    };
    scroller.addEventListener('scroll', onScroll, { passive: true });
    return () => scroller.removeEventListener('scroll', onScroll);
  });

  $effect(() => {
    void items.length;
    void turns[turns.length - 1]?.answer.length;
    if (!stickToBottom || !threadEl) return;
    const scroller = threadEl.closest('.scroll-area');
    if (scroller) scroller.scrollTop = scroller.scrollHeight;
  });
</script>

{#if !orch || items.length === 0}
  <ChatEmpty
    disabled={!orch}
    agentName={orch ? agentName : undefined}
    canCreateOrch={true}
    onPickSuggestion={onSend}
    {onOpenNewOrch}
  />
{:else}
  <div class="thread" bind:this={threadEl}>
    <h1 class="visually-hidden">Chat {orch.slug ?? `O${orch.number}`}</h1>
    {#each turns as turn (turn.id)}
      <SessionTurn
        {turn}
        startedAtMs={turn.user ? userStartMsByItemId[turn.user.item_id] : undefined}
        worktreePath={orch.worktree_path}
        {onAnswerPermission}
      />
    {/each}
    <div class="visually-hidden" aria-live="polite">{latestCompletedAnswer}</div>
  </div>
{/if}

<style>
  .thread {
    max-width: var(--col-read-max);
    width: 100%;
    margin: 0 auto;
    padding: 28px 22px;
    display: flex;
    flex-direction: column;
    gap: var(--space-5);
  }
</style>
