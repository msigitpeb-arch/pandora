<script lang="ts">
  import { Check, Circle, X } from '@lucide/svelte';
  import Spinner from '$lib/components/Spinner.svelte';
  import { formatStepSeconds, type PendingOrchEntry } from '$lib/stores/pendingOrchLogic';

  interface Props {
    entry: PendingOrchEntry;
    onRetry: () => void;
    onClose: () => void;
  }

  let { entry, onRetry, onClose }: Props = $props();
  let nowMs = $state(Date.now());

  $effect(() => {
    if (entry.error) return;
    nowMs = Date.now();
    const timer = setInterval(() => {
      nowMs = Date.now();
    }, 200);
    return () => clearInterval(timer);
  });
</script>

<div class="pending-wrap" role="region" aria-label="Menyiapkan workspace">
  <div class="pending-card">
    <h2 class="pending-title">
      {entry.error ? 'Worktree gagal dibuat' : 'Membuka chat…'}
    </h2>

    <ul class="step-list">
      {#each entry.steps as step (step.id)}
        {@const elapsed = formatStepSeconds(step, nowMs)}
        <li class="step-row" data-status={step.status}>
          <span class="step-ico" aria-hidden="true">
            {#if step.status === 'running'}
              <Spinner size={15} />
            {:else if step.status === 'done'}
              <Check size={15} strokeWidth={2} color="var(--green)" />
            {:else if step.status === 'failed'}
              <X size={15} strokeWidth={2} color="var(--red)" />
            {:else}
              <Circle size={15} strokeWidth={1.75} color="var(--faint)" />
            {/if}
          </span>
          <span class="step-label" class:muted={step.status === 'pending'}>{step.label}</span>
          {#if elapsed}
            <span class="step-time">{elapsed}</span>
          {/if}
        </li>
      {/each}
    </ul>

    {#if entry.error}
      <p class="pending-err" role="alert">{entry.error}</p>
      <div class="pending-actions">
        <button type="button" class="pandora-btn-sec" onclick={onClose}>Tutup</button>
        <button type="button" class="pandora-btn-pri" onclick={onRetry}>Coba lagi</button>
      </div>
    {/if}
  </div>
</div>

<style>
  .pending-wrap {
    flex: 1;
    min-height: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 24px;
    background: var(--pane);
  }

  .pending-card {
    width: min(360px, 100%);
    display: flex;
    flex-direction: column;
    gap: 14px;
    padding: 20px;
    border-radius: var(--radius);
    border: 1px solid var(--line);
    background: var(--bg);
  }

  .pending-title {
    margin: 0;
    font-size: 16px;
    font-weight: 600;
    color: var(--text);
  }

  .step-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .step-row {
    display: flex;
    align-items: center;
    gap: 10px;
    font-size: 13.5px;
    color: var(--text);
  }

  .step-ico {
    width: 16px;
    height: 16px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex: none;
  }

  .step-label {
    flex: 1;
    min-width: 0;
  }

  .step-label.muted {
    color: var(--faint);
  }

  .step-time {
    font-size: 12.5px;
    color: var(--muted);
    font-variant-numeric: tabular-nums;
    flex: none;
  }

  .pending-err {
    margin: 0;
    padding: 10px 12px;
    border-radius: var(--radius-md);
    background: color-mix(in srgb, var(--red) 10%, transparent);
    border: 1px solid color-mix(in srgb, var(--red) 30%, transparent);
    color: var(--red);
    font-size: 12.5px;
  }

  .pending-actions {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
  }
</style>
