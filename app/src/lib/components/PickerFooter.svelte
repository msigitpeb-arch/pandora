<script lang="ts">
  import type { PendingAgentSwitch } from '$lib/stores/agentPickerLogic';

  interface Props {
    pendingSwitch: PendingAgentSwitch;
    onCancel?: () => void;
  }

  let { pendingSwitch, onCancel }: Props = $props();
</script>

<div class="switch-foot">
  <span>Pindah ke {pendingSwitch.agentName} untuk pesan berikutnya</span>
  <button type="button" class="cancel-sw" onclick={() => onCancel?.()}>Batal</button>
</div>

<style>
  .switch-foot {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 8px 12px;
    border-top: 1px solid var(--line);
    background: var(--side);
    font-size: 12.5px;
    color: var(--muted);
  }
  .cancel-sw {
    padding: 4px 10px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--line-strong);
    color: var(--text);
    font-size: 12px;
  }
  .cancel-sw:hover {
    background: var(--hover);
  }
</style>
