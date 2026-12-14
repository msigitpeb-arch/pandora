<script lang="ts">
  let {
    label,
    hint = '',
    checked,
    disabled = false,
    amber = false,
    onToggle
  }: {
    label: string;
    hint?: string;
    checked: boolean;
    disabled?: boolean;
    amber?: boolean;
    onToggle: () => void;
  } = $props();
</script>

<div class="row">
  <div class="copy">
    <span class="label">{label}</span>
    {#if hint}
      <span class="hint">{hint}</span>
    {/if}
  </div>
  <button
    type="button"
    role="switch"
    aria-label={label}
    aria-checked={checked}
    {disabled}
    class="switch"
    class:on={checked}
    class:amber
    onclick={onToggle}
  >
    <span class="knob"></span>
  </button>
</div>

<style>
  .row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 14px;
  }
  .copy {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .label {
    font-size: 13.5px;
    color: var(--text);
  }
  .hint {
    font-size: 12px;
    color: var(--faint);
  }
  .switch {
    width: 38px;
    height: 22px;
    border-radius: 999px;
    background: var(--hover);
    border: 1px solid var(--line-strong);
    padding: 2px;
    display: flex;
    align-items: center;
    flex-shrink: 0;
  }
  .switch.on {
    background: var(--accent);
    border-color: var(--accent);
    justify-content: flex-end;
  }
  .switch.on.amber {
    background: var(--amber);
    border-color: var(--amber);
  }
  .knob {
    width: 16px;
    height: 16px;
    border-radius: 50%;
    background: var(--text);
  }
  .switch.on .knob {
    background: var(--accent-ink);
  }
  .switch:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }
</style>
