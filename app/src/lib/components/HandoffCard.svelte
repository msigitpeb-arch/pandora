<script lang="ts">
  import { AGENT_DISPLAY_NAMES } from '$lib/stores/sidebarLogic';

  interface Props {
    orchCode: string;
    fromAgent: string;
    toAgent: string;
    inProgress: boolean;
    error: string;
    onConfirm: () => void;
    onCancel: () => void;
  }

  let { orchCode, fromAgent, toAgent, inProgress, error, onConfirm, onCancel }: Props = $props();

  const fromName = $derived(AGENT_DISPLAY_NAMES[fromAgent] ?? fromAgent);
  const toName = $derived(AGENT_DISPLAY_NAMES[toAgent] ?? toAgent);
</script>

<div class="handoff-card" role="alertdialog" aria-label="Ganti agent orchestrator">
  <span class="title">
    {inProgress
      ? `Menunggu handoff ${orchCode} ke ${toName}...`
      : `Ganti ${orchCode} dari ${fromName} ke ${toName}?`}
  </span>
  <span class="body">
    {fromName} menulis ringkasan ke <code>.pandora/handoff.md</code>. {toName} dimulai di terminal baru,
    di worktree yang sama, lalu membaca file itu. Chat lama disimpan sebagai riwayat. Worker yang sedang
    jalan tidak dihentikan.
  </span>
  {#if error}
    <span class="err" role="alert">{error}</span>
  {/if}
  <div class="actions">
    {#if !inProgress}
      <button type="button" class="pandora-btn-pri" onclick={onConfirm}>Ganti agent</button>
    {/if}
    <button type="button" class="pandora-btn-sec" onclick={onCancel}>
      {inProgress ? 'Batalkan handoff' : 'Batal'}
    </button>
  </div>
</div>

<style>
  .handoff-card {
    background: var(--raised);
    border: 1px solid var(--line-strong);
    border-radius: var(--radius-md);
    padding: 14px 16px;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .title {
    font-weight: 600;
    color: var(--text);
  }
  .body {
    color: var(--muted);
    font-size: 13.5px;
    line-height: 1.6;
  }
  code {
    font-family: var(--font-mono);
    font-size: 12px;
  }
  .err {
    color: var(--red);
    font-size: 12.5px;
    font-family: var(--font-mono);
  }
  .actions {
    display: flex;
    gap: 8px;
  }
</style>
