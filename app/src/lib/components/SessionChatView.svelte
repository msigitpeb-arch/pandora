<script lang="ts">
  import { ArrowDown, ArrowRight } from '@lucide/svelte';
  import AgentIcon from '$lib/components/AgentIcon.svelte';
  import ChatEmpty from '$lib/components/ChatEmpty.svelte';
  import SessionTurn from '$lib/components/SessionTurn.svelte';
  import type { SessionItem, SessionState } from '$lib/ipc/types';
  import type { Orchestrator } from '$lib/stores/coreLogic';
  import { groupThreadEntries } from '$lib/stores/sessionLogic';
  import { AGENT_DISPLAY_NAMES } from '$lib/stores/sidebarLogic';

  interface Props {
    orch: Orchestrator | null;
    items: SessionItem[];
    sessionState?: SessionState;
    stopping?: boolean;
    userStartMsByItemId: Record<string, number>;
    onSend: (text: string) => void;
    onAnswerPermission: (requestId: string, optionId?: string) => void;
    onReply?: (text: string) => void;
    onOpenNewOrch?: () => void;
  }

  let {
    orch,
    items,
    sessionState,
    stopping = false,
    userStartMsByItemId,
    onSend,
    onAnswerPermission,
    onReply,
    onOpenNewOrch
  }: Props = $props();

  let threadEl: HTMLElement | undefined = $state();
  let stickToBottom = $state(true);

  const agentName = $derived(orch ? (AGENT_DISPLAY_NAMES[orch.agent] ?? orch.agent) : 'Agent');
  const entries = $derived(groupThreadEntries(items, userStartMsByItemId));

  const latestCompletedAnswer = $derived.by(() => {
    for (let i = entries.length - 1; i >= 0; i -= 1) {
      const e = entries[i];
      if (e.kind === 'turn' && !e.turn.running && e.turn.end && e.turn.answer.length > 0) {
        return e.turn.answer.map((a) => a.text).join('\n');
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
    const last = entries[entries.length - 1];
    if (last?.kind === 'turn') void last.turn.answer.length;
    if (!stickToBottom || !threadEl) return;
    const scroller = threadEl.closest('.scroll-area');
    if (scroller) scroller.scrollTop = scroller.scrollHeight;
  });

  function scrollToBottom() {
    const scroller = threadEl?.closest('.scroll-area');
    if (scroller) {
      stickToBottom = true;
      scroller.scrollTo({ top: scroller.scrollHeight, behavior: 'smooth' });
    }
  }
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
    {#each entries as entry (entry.kind === 'turn' ? entry.turn.id : entry.id)}
      {#if entry.kind === 'agent_switch'}
        {@const fromName = AGENT_DISPLAY_NAMES[entry.from] ?? entry.from}
        {@const toName = AGENT_DISPLAY_NAMES[entry.to] ?? entry.to}
        <div class="switch-sep" role="separator" aria-label="Berpindah dari {fromName} ke {toName}">
          <span class="switch-line"></span>
          <span class="switch-label">
            <AgentIcon agent={entry.from} size={12} />
            <span class="sw-from">{fromName}</span>
            <span class="sw-arrow" aria-hidden="true">
              <ArrowRight size={12} strokeWidth={1.75} />
            </span>
            <span class="sw-to">{toName}</span>
          </span>
          <span class="switch-line"></span>
        </div>
      {:else}
        <SessionTurn
          turn={entry.turn}
          startedAtMs={entry.turn.user ? userStartMsByItemId[entry.turn.user.item_id] : undefined}
          worktreePath={orch.worktree_path}
          sessionState={entry.turn.running ? sessionState : undefined}
          stopping={entry.turn.running ? stopping : false}
          {agentName}
          {onAnswerPermission}
          {onReply}
          onRejectAndSend={onSend}
        />
      {/if}
    {/each}
    <div class="visually-hidden" aria-live="polite">{latestCompletedAnswer}</div>
  </div>
  {#if !stickToBottom}
    <button
      type="button"
      class="scroll-down"
      aria-label="Gulir ke bawah"
      title="Gulir ke bawah"
      onclick={scrollToBottom}
    >
      <ArrowDown size={16} strokeWidth={1.75} aria-hidden="true" />
    </button>
  {/if}
{/if}

<style>
  .thread {
    width: min(var(--col-read-max), 100% - 48px);
    margin: 0 auto;
    padding: 28px 0;
    display: flex;
    flex-direction: column;
    gap: 32px;
  }
  .switch-sep {
    display: flex;
    align-items: center;
    gap: 12px;
    margin: 28px 0;
  }
  .switch-line {
    flex: 1;
    height: 1px;
    background: var(--line);
  }
  .switch-label {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 12px;
    color: var(--faint);
  }
  .sw-from {
    color: var(--faint);
  }
  .sw-arrow {
    display: inline-flex;
    opacity: 0.6;
  }
  .sw-to {
    color: var(--muted);
    font-weight: 500;
  }
  .scroll-down {
    position: sticky;
    bottom: 12px;
    align-self: center;
    width: 32px;
    height: 32px;
    border-radius: 50%;
    background: var(--raised);
    border: 1px solid var(--line-strong);
    color: var(--text);
    box-shadow: var(--shadow-popover);
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    z-index: 3;
  }
  .scroll-down:hover {
    background: var(--hover);
  }
</style>
