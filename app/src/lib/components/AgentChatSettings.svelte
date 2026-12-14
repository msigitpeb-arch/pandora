<script lang="ts">
  import type { AgentInfo } from '$lib/stores/coreLogic';
  import { canUseChat } from '$lib/stores/nameLogic';
  import SettingSwitch from './SettingSwitch.svelte';

  let {
    agent,
    openIn,
    onChangeOpenIn,
    onToggleAck,
    onOpenAckDialog
  }: {
    agent: AgentInfo;
    openIn: 'chat' | 'terminal';
    onChangeOpenIn: (mode: 'chat' | 'terminal') => void;
    onToggleAck: () => void;
    onOpenAckDialog: () => void;
  } = $props();

  const chatCheck = $derived(canUseChat(agent));
  const needsAck = $derived(Boolean(agent.chat?.ack_required && !agent.chat.ack));
  const activeMode = $derived(chatCheck.allowed ? openIn : 'terminal');
</script>

{#if agent.chat}
  <div class="chat-settings">
    <div class="open-row">
      <span class="row-label">Buka workspace baru di</span>
      <div class="seg" role="group" aria-label="Buka workspace baru di {agent.name}">
        <button
          type="button"
          class="seg-btn"
          class:active={activeMode === 'terminal'}
          aria-pressed={activeMode === 'terminal'}
          onclick={() => onChangeOpenIn('terminal')}
        >
          Terminal
        </button>
        <button
          type="button"
          class="seg-btn"
          class:active={activeMode === 'chat'}
          aria-pressed={activeMode === 'chat'}
          disabled={!chatCheck.allowed}
          onclick={() => onChangeOpenIn('chat')}
        >
          Chat
        </button>
      </div>
      {#if needsAck}
        <button type="button" class="ack-link" onclick={onOpenAckDialog}>
          Aktifkan chat Claude
        </button>
      {/if}
    </div>

    {#if agent.chat.ack_required}
      <SettingSwitch
        label="Chat terstruktur (opt-in)"
        checked={agent.chat.ack}
        onToggle={onToggleAck}
      />
    {/if}
  </div>
{/if}

<style>
  .chat-settings {
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding-top: 10px;
    border-top: 1px solid var(--line);
  }
  .open-row {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .row-label {
    font-size: 12.5px;
    color: var(--muted);
  }
  .seg {
    display: inline-flex;
    gap: 4px;
    padding: 3px;
    border-radius: 999px;
    border: 1px solid var(--line-strong);
    background: var(--bg);
    width: fit-content;
  }
  .seg-btn {
    height: 26px;
    padding: 0 12px;
    border: none;
    border-radius: 999px;
    background: transparent;
    color: var(--muted);
    font-size: 12.5px;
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
  .ack-link {
    align-self: flex-start;
    padding: 0;
    border: none;
    background: transparent;
    color: var(--text);
    font-size: 12px;
    text-decoration: underline;
    text-underline-offset: 3px;
  }
  .ack-link:hover {
    color: var(--accent-hover);
  }
  @media (prefers-reduced-motion: reduce) {
    .seg-btn {
      transition: none;
    }
  }
</style>
