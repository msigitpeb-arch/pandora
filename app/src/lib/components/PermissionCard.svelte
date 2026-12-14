<script lang="ts">
  import { ShieldQuestion } from '@lucide/svelte';
  import type { PermissionOption, SessionItem } from '$lib/ipc/types';

  type PermissionItem = Extract<SessionItem, { kind: 'permission' }>;

  interface Props {
    item: PermissionItem;
    agentName?: string;
    onAnswer: (requestId: string, optionId?: string) => void;
    onRejectAndSend?: (text: string) => void;
  }

  let { item, agentName = 'Agent', onAnswer, onRejectAndSend }: Props = $props();
  let feedback = $state('');

  function formatTitle(title: string): string {
    const clean = title.trim().replace(/\?+$/, '');
    return `Izinkan ${clean}?`;
  }

  function formatOptionLabel(opt: PermissionOption): string {
    if (opt.kind === 'allow_once') return 'Izinkan sekali';
    if (opt.kind === 'allow_always') return 'Izinkan untuk sesi ini';
    if (opt.kind === 'reject' || opt.kind === 'reject_once' || opt.kind === 'deny') return 'Tolak';
    return opt.name;
  }

  function findRejectOptionId(): string {
    const rejectOpt = item.options.find(
      (o) => o.kind === 'reject' || o.kind === 'reject_once' || o.kind === 'deny'
    );
    return rejectOpt?.id ?? 'reject';
  }

  function handleRejectAndSend(e: SubmitEvent) {
    e.preventDefault();
    const text = feedback.trim();
    if (!text) return;
    onAnswer(item.request_id, findRejectOptionId());
    onRejectAndSend?.(text);
    feedback = '';
  }
</script>

<div class="perm-bar" role="region" aria-label="Permintaan izin agent">
  <div class="perm-top">
    <div class="perm-info">
      <div class="perm-title">
        <ShieldQuestion size={16} strokeWidth={1.75} aria-hidden="true" />
        <span>{formatTitle(item.title)}</span>
      </div>
      <div class="perm-sub">Agent meminta izin untuk melanjutkan langkah ini.</div>
    </div>
    <div class="perm-actions">
      {#if item.options.length > 0}
        {#each item.options as opt (opt.id)}
          <button
            type="button"
            class={opt.kind.startsWith('allow') ? 'perm-allow' : 'perm-deny'}
            onclick={() => onAnswer(item.request_id, opt.id)}
          >
            {formatOptionLabel(opt)}
          </button>
        {/each}
      {:else}
        <button type="button" class="perm-allow" onclick={() => onAnswer(item.request_id)}>
          Izinkan sekali
        </button>
        <button type="button" class="perm-deny" onclick={() => onAnswer(item.request_id, 'reject')}>
          Tolak
        </button>
      {/if}
    </div>
  </div>
  <form class="perm-feedback" onsubmit={handleRejectAndSend}>
    <input
      type="text"
      class="perm-input"
      bind:value={feedback}
      placeholder="Atau beri tahu {agentName} apa yang harus dilakukan…"
      aria-label="Atau beri tahu {agentName} apa yang harus dilakukan"
    />
    <button type="submit" class="perm-deny" disabled={!feedback.trim()}> Tolak dan kirim </button>
  </form>
</div>

<style>
  .perm-bar {
    display: flex;
    flex-direction: column;
    gap: 10px;
    background: var(--amber-bg);
    border: 1px solid var(--amber-line);
    border-radius: var(--radius-md);
    padding: 10px 14px;
  }
  .perm-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
  }
  .perm-info {
    flex: 1;
    min-width: 220px;
  }
  .perm-title {
    display: flex;
    align-items: center;
    gap: 6px;
    color: var(--amber);
    font-size: 13.5px;
    font-weight: 500;
  }
  .perm-feedback {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .perm-input {
    flex: 1;
    height: 32px;
    padding: 0 10px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--amber-line);
    background: var(--field);
    color: var(--text);
    font-size: 12.5px;
    font-family: inherit;
  }
  .perm-input::placeholder {
    color: var(--faint);
  }
  .perm-deny:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }
  .perm-sub {
    color: var(--amber);
    opacity: 0.85;
    font-size: 12px;
  }
  .perm-actions {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }
  .perm-allow,
  .perm-deny {
    height: 32px;
    padding: 0 14px;
    border-radius: var(--radius-pill);
    font-size: 12.5px;
    font-family: inherit;
  }
  .perm-allow {
    background: var(--amber);
    color: var(--side);
    font-weight: 500;
  }
  .perm-deny {
    background: transparent;
    border: 1px solid var(--amber-line);
    color: var(--amber);
  }
  .perm-deny:hover {
    background: rgba(226, 201, 143, 0.08);
  }
</style>
