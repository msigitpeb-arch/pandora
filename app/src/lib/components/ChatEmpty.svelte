<script lang="ts">
  import DitherTitle from '$lib/components/DitherTitle.svelte';

  interface Props {
    disabled?: boolean;
    agentName?: string;
    canCreateOrch?: boolean;
    onPickSuggestion: (text: string) => void;
    onOpenNewOrch?: () => void;
  }

  let {
    disabled = false,
    agentName,
    canCreateOrch = false,
    onPickSuggestion,
    onOpenNewOrch
  }: Props = $props();

  const suggestions = [
    'Pecah fitur menjadi task untuk worker',
    'Review perubahan hari ini dan tulis ringkasan',
    'Cari penyebab test yang gagal di tests/'
  ];
</script>

<div class="empty">
  <DitherTitle lines={['Mulai dari', 'tugas besar']} width={600} height={190} center={true} />
  <p class="lead">
    {#if agentName}
      Mulai chat dengan {agentName}. Orchestrator memecah tugas jadi task, menjalankan worker CLI,
      dan melapor ke Workflow.
    {:else}
      Orchestrator memecahnya jadi task, menjalankan worker CLI, dan melapor ke Workflow.
    {/if}
  </p>
  {#if disabled}
    <div class="no-orch">
      {#if canCreateOrch && onOpenNewOrch}
        <button type="button" class="pandora-btn-pri" onclick={onOpenNewOrch}>
          Workspace baru
        </button>
      {:else}
        <p class="hint">Tambah project di sidebar dulu untuk membuat orchestrator.</p>
      {/if}
    </div>
  {/if}
  <div class="suggestions">
    {#each suggestions as label (label)}
      <button type="button" class="chip" {disabled} onclick={() => onPickSuggestion(label)}>
        <span>{label}</span>
        <span class="arrow" aria-hidden="true">↗</span>
      </button>
    {/each}
  </div>
</div>

<style>
  .empty {
    flex: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: var(--space-3);
    padding: 24px;
    text-align: center;
  }
  .lead {
    margin: 0;
    color: var(--muted);
    max-width: 440px;
  }
  .suggestions {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    width: 100%;
    max-width: 440px;
    margin-top: 6px;
  }
  .chip {
    height: 44px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    border: 1px solid var(--line);
    border-radius: 10px;
    background: var(--side);
    color: var(--text);
    text-align: left;
    padding: 0 16px;
    font-family: inherit;
    font-size: 13.5px;
    font-weight: 500;
  }
  .chip:hover:not(:disabled) {
    background: var(--hover);
    border-color: var(--line-strong);
  }
  .chip:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }
  .no-orch {
    margin-top: 2px;
  }
  .hint {
    margin: 0;
    color: var(--faint);
    font-size: 13px;
  }
  .arrow {
    color: var(--faint);
    font-size: 12px;
  }
</style>
