<script lang="ts">
  interface Props {
    targetAgentName: string;
    hasPendingSwitch?: boolean;
    onConfirmSwitch?: () => void;
    onCancelSwitch?: () => void;
  }

  let {
    targetAgentName,
    hasPendingSwitch = false,
    onConfirmSwitch,
    onCancelSwitch
  }: Props = $props();
</script>

<div class="switch-foot">
  <button type="button" class="switch-btn" onclick={() => onConfirmSwitch?.()}>
    Ganti ke {targetAgentName}
  </button>
  {#if hasPendingSwitch && onCancelSwitch}
    <button type="button" class="cancel-sw" onclick={onCancelSwitch}>Batal</button>
  {/if}
</div>

<style>
  .switch-foot {
    height: 38px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 0 10px;
    border-top: 1px solid var(--line);
    background: var(--side);
    font-size: 12px;
    color: var(--muted);
  }
  .switch-btn {
    height: 26px;
    padding: 0 10px;
    border-radius: var(--radius-sm);
    background: var(--accent);
    color: var(--accent-ink);
    font-size: 12px;
    font-weight: 600;
  }
  .switch-btn:hover {
    background: var(--accent-hover);
  }
  .cancel-sw {
    height: 26px;
    padding: 0 10px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--line-strong);
    color: var(--text);
    font-size: 12px;
  }
  .cancel-sw:hover {
    background: var(--hover);
  }
</style>
