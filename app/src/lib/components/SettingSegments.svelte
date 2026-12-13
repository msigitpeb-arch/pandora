<script lang="ts">
  let {
    label,
    groupLabel,
    options,
    value,
    onSelect
  }: {
    label: string;
    groupLabel: string;
    options: { id: string; label: string }[];
    value: string;
    onSelect: (id: string) => void;
  } = $props();
</script>

<div class="row">
  <span>{label}</span>
  <div class="seg" role="group" aria-label={groupLabel}>
    {#each options as opt (opt.id)}
      <button type="button" class:on={value === opt.id} onclick={() => onSelect(opt.id)}>
        {opt.label}
      </button>
    {/each}
  </div>
</div>

<style>
  .row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 14px;
    font-size: 13.5px;
  }
  .seg {
    display: inline-flex;
    background: var(--bg);
    border: 1px solid var(--line);
    border-radius: 999px;
    padding: 3px;
    gap: 2px;
  }
  .seg button {
    height: 26px;
    padding: 0 11px;
    border-radius: 999px;
    font-size: 12px;
    color: var(--muted);
  }
  .seg button.on {
    background: var(--hover);
    color: var(--text);
  }
</style>
