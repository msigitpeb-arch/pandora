<script lang="ts">
  import type { ChatDisplayItem } from '$lib/stores/chatLogic';

  interface Props {
    items: ChatDisplayItem[];
    onRetry: (text: string) => void;
  }

  let { items, onRetry }: Props = $props();
  let copiedId = $state<string | null>(null);

  async function copyText(id: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      copiedId = id;
      setTimeout(() => {
        if (copiedId === id) copiedId = null;
      }, 1500);
    } catch {
      // Clipboard unavailable in test/restricted contexts
    }
  }
</script>

{#each items as item (item.id)}
  {#if item.role === 'user'}
    <div class="bubble">{item.text}</div>
  {:else if item.role === 'tool'}
    <div class="tool" class:err={item.isError}>{item.text}</div>
  {:else if item.role === 'note'}
    <div class="note">{item.text}</div>
  {:else}
    <article class="agent-msg">
      <div class="agent-body">{item.text}</div>
      <div class="agent-foot">
        <span class="by">{item.by}</span>
        <div class="msg-actions">
          <button type="button" class="act-btn" onclick={() => copyText(item.id, item.text)}>
            {copiedId === item.id ? 'Tersalin' : 'Salin'}
          </button>
          {#if item.retryText}
            <button type="button" class="act-btn" onclick={() => onRetry(item.retryText ?? '')}>
              Ulang
            </button>
          {/if}
        </div>
      </div>
    </article>
  {/if}
{/each}

<style>
  .bubble {
    align-self: flex-end;
    max-width: 560px;
    background: var(--hover);
    border-radius: 18px 18px 6px 18px;
    padding: 10px 14px;
    white-space: pre-wrap;
  }
  .tool {
    align-self: flex-start;
    font-size: 12px;
    color: var(--muted);
    border: 1px solid var(--line);
    border-radius: var(--radius-sm);
    padding: 4px 10px;
    font-family: var(--font-mono);
    background: var(--bg);
  }
  .tool.err {
    color: var(--red);
    border-color: var(--red);
  }
  .note {
    font-family: var(--font-mono);
    font-size: 11.5px;
    color: var(--amber);
  }
  .agent-msg {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .agent-body {
    font-size: 15px;
    line-height: 1.7;
    color: var(--text-body);
    white-space: pre-wrap;
  }
  .agent-foot {
    display: flex;
    align-items: center;
    justify-content: space-between;
    min-height: 32px;
  }
  .by {
    font-family: var(--font-mono);
    font-size: 11px;
    color: var(--faint);
  }
  .msg-actions {
    display: flex;
    gap: 4px;
    opacity: 0;
    transition: opacity var(--motion-fast);
  }
  .agent-msg:hover .msg-actions,
  .agent-msg:focus-within .msg-actions {
    opacity: 1;
  }
  .act-btn {
    height: 32px;
    padding: 0 10px;
    border: 1px solid var(--line-strong);
    border-radius: var(--radius-pill);
    background: var(--bg);
    color: var(--muted);
    font-size: 11.5px;
    font-family: inherit;
  }
  .act-btn:hover {
    color: var(--text);
    background: var(--hover);
  }
</style>
