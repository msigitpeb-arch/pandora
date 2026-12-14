<script lang="ts">
  import type { AgentInfo } from '$lib/stores/coreLogic';
  import { canUseChat } from '$lib/stores/nameLogic';
  import { AGENT_DISPLAY_NAMES } from '$lib/stores/sidebarLogic';

  interface Props {
    agents: AgentInfo[];
    selectedAgent: string;
    openIn: 'chat' | 'terminal';
    model: string;
    effort: string;
    onSelectAgent: (id: string) => void;
    onSelectOpenIn: (mode: 'chat' | 'terminal') => void;
    onSelectModel: (val: string) => void;
    onSelectEffort: (val: string) => void;
  }

  let {
    agents,
    selectedAgent,
    openIn,
    model,
    effort,
    onSelectAgent,
    onSelectOpenIn,
    onSelectModel,
    onSelectEffort
  }: Props = $props();

  const agentOptions = $derived(
    agents.length > 0
      ? agents.map((a) => ({ id: a.id, label: a.name }))
      : Object.entries(AGENT_DISPLAY_NAMES).map(([id, label]) => ({ id, label }))
  );

  const activeAgent = $derived(agents.find((a) => a.id === selectedAgent));
  const chatCheck = $derived(canUseChat(activeAgent));
  const needsClaudeAck = $derived(
    Boolean(activeAgent?.chat?.ack_required && !activeAgent.chat.ack)
  );
  const models = $derived((activeAgent?.chat?.models ?? []).filter((m) => m.id !== 'default'));
  const effortValues = $derived(activeAgent?.effort_values ?? []);
</script>

<div class="pandora-field">
  <label for="new-ws-agent">Agent</label>
  <select
    id="new-ws-agent"
    value={selectedAgent}
    onchange={(e) => onSelectAgent((e.currentTarget as HTMLSelectElement).value)}
  >
    {#each agentOptions as opt (opt.id)}<option value={opt.id}>{opt.label}</option>{/each}
  </select>
</div>

<div class="pandora-field">
  <span class="pandora-label">Buka di</span>
  <div class="seg" role="group" aria-label="Mode buka workspace">
    <button
      type="button"
      class="seg-btn"
      class:active={openIn === 'terminal'}
      aria-pressed={openIn === 'terminal'}
      onclick={() => onSelectOpenIn('terminal')}
    >
      Terminal
    </button>
    <button
      type="button"
      class="seg-btn"
      class:active={openIn === 'chat'}
      aria-pressed={openIn === 'chat'}
      disabled={!chatCheck.allowed}
      onclick={() => onSelectOpenIn('chat')}
    >
      Chat
    </button>
  </div>
  {#if needsClaudeAck}
    <p class="hint">Aktifkan chat Claude di halaman Agent</p>
  {/if}
</div>

{#if models.length > 0 || effortValues.length > 0}
  <div class="opt-row">
    {#if models.length > 0}
      <div class="pandora-field">
        <label for="new-ws-model">Model</label>
        <select
          id="new-ws-model"
          value={model}
          onchange={(e) => onSelectModel((e.currentTarget as HTMLSelectElement).value)}
        >
          <option value="">Default</option>
          {#each models as m (m.id)}<option value={m.id}>{m.name}</option>{/each}
        </select>
      </div>
    {/if}
    {#if effortValues.length > 0}
      <div class="pandora-field">
        <label for="new-ws-effort">Effort</label>
        <select
          id="new-ws-effort"
          value={effort}
          onchange={(e) => onSelectEffort((e.currentTarget as HTMLSelectElement).value)}
        >
          <option value="">Default</option>
          {#each effortValues as ev (ev)}<option value={ev}>{ev}</option>{/each}
        </select>
      </div>
    {/if}
  </div>
{/if}

<style>
  .seg {
    display: inline-flex;
    gap: 4px;
    padding: 4px;
    border-radius: var(--radius-pill);
    border: 1px solid var(--line-strong);
    background: var(--bg);
    width: fit-content;
  }
  .seg-btn {
    height: 28px;
    padding: 0 12px;
    border: none;
    border-radius: var(--radius-pill);
    background: transparent;
    color: var(--muted);
    font-size: 13px;
    font-family: inherit;
    transition:
      background var(--motion-fast),
      color var(--motion-fast);
  }
  .seg-btn.active {
    background: var(--text);
    color: var(--bg);
    font-weight: 500;
  }
  .seg-btn:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }
  .hint {
    margin: 2px 0 0;
    font-size: 12px;
    color: var(--faint);
  }
  .opt-row {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(160px, 1fr));
    gap: 12px;
  }
  @media (prefers-reduced-motion: reduce) {
    .seg-btn {
      transition: none;
    }
  }
</style>
