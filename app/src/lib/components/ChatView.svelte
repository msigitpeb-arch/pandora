<script lang="ts">
  import ChatEmpty from '$lib/components/ChatEmpty.svelte';
  import ChatThread from '$lib/components/ChatThread.svelte';
  import HandoffCard from '$lib/components/HandoffCard.svelte';
  import type { ArchivedSession, SwitchPending } from '$lib/stores/chat.svelte';
  import { buildChatDisplayItems, type RawChatMessage } from '$lib/stores/chatLogic';
  import type { Orchestrator } from '$lib/stores/coreLogic';
  import { AGENT_DISPLAY_NAMES } from '$lib/stores/sidebarLogic';

  interface Props {
    orch: Orchestrator | null;
    canCreateOrch?: boolean;
    messages: RawChatMessage[];
    archives: ArchivedSession[];
    blockedPrompt: string | null;
    switchPending: SwitchPending | null;
    onSend: (text: string) => void;
    onAllow: () => void;
    onDeny: () => void;
    onOpenNewOrch?: () => void;
    onConfirmSwitch: () => void;
    onCancelSwitch: () => void;
  }

  let {
    orch,
    canCreateOrch = false,
    messages,
    archives,
    blockedPrompt,
    switchPending,
    onSend,
    onAllow,
    onDeny,
    onOpenNewOrch,
    onConfirmSwitch,
    onCancelSwitch
  }: Props = $props();

  const agentName = $derived(orch ? (AGENT_DISPLAY_NAMES[orch.agent] ?? orch.agent) : 'Agent');
  const archivedItems = $derived(
    archives.flatMap((a) => buildChatDisplayItems(a.messages, a.agent))
  );
  const currentItems = $derived(buildChatDisplayItems(messages, orch?.agent ?? 'claude'));
  const allItems = $derived([...archivedItems, ...currentItems]);
  const showSwitch = $derived(Boolean(orch && switchPending && switchPending.orchId === orch.id));
</script>

{#if !orch || (allItems.length === 0 && !blockedPrompt && !showSwitch)}
  <ChatEmpty
    disabled={!orch}
    agentName={orch ? agentName : undefined}
    {canCreateOrch}
    onPickSuggestion={onSend}
    {onOpenNewOrch}
  />
{:else}
  <div class="thread">
    <h1 class="visually-hidden">Chat {orch.slug ?? `O${orch.number}`}</h1>
    <ChatThread items={allItems} onRetry={onSend} />

    {#if showSwitch && switchPending}
      <HandoffCard
        orchCode={`O${orch.number}`}
        fromAgent={switchPending.fromAgent}
        toAgent={switchPending.toAgent}
        inProgress={switchPending.inProgress}
        error={switchPending.error}
        onConfirm={onConfirmSwitch}
        onCancel={onCancelSwitch}
      />
    {/if}

    {#if blockedPrompt}
      <div class="perm-bar" role="region" aria-label="Permintaan izin agent">
        <span class="perm-text">{agentName} {blockedPrompt}</span>
        <button type="button" class="perm-allow" onclick={onAllow}>Izinkan</button>
        <button type="button" class="perm-deny" onclick={onDeny}>Tolak</button>
      </div>
    {/if}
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
  .perm-bar {
    display: flex;
    align-items: center;
    gap: 10px;
    background: var(--amber-bg);
    border: 1px solid var(--amber-line);
    border-radius: var(--radius-md);
    padding: 10px 14px;
    flex-wrap: wrap;
  }
  .perm-text {
    flex: 1;
    min-width: 220px;
    color: var(--amber);
  }
  .perm-allow {
    height: 32px;
    padding: 0 14px;
    background: var(--amber);
    border: none;
    color: var(--accent-ink);
    border-radius: var(--radius-pill);
    font-weight: 500;
    font-family: inherit;
  }
  .perm-deny {
    height: 32px;
    padding: 0 14px;
    background: transparent;
    border: 1px solid var(--amber-line);
    color: var(--amber);
    border-radius: var(--radius-pill);
    font-family: inherit;
  }
</style>
