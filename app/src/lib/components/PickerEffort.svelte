<script lang="ts">
  import type { ModelOption } from '$lib/ipc/types';
  import { shortEffortLabel } from '$lib/stores/agentPickerLogic';

  interface Props {
    efforts: ModelOption[];
    activeEffort: string | null;
    onPickEffort: (effortId: string) => void;
  }

  let { efforts, activeEffort, onPickEffort }: Props = $props();

  const sliderIndex = $derived(
    Math.max(
      0,
      efforts.findIndex((e) => e.id === activeEffort)
    )
  );
</script>

<div class="effort-bar">
  <span class="eff-label">Effort: {shortEffortLabel(activeEffort) ?? 'Default'}</span>
  <div class="slider-wrap">
    <input
      type="range"
      min="0"
      max={efforts.length - 1}
      step="1"
      value={sliderIndex}
      aria-label="Tingkat effort"
      oninput={(e) => {
        const idx = Number((e.currentTarget as HTMLInputElement).value);
        const chosen = efforts[idx];
        if (chosen) onPickEffort(chosen.id);
      }}
    />
    <div class="dots" aria-hidden="true">
      {#each efforts as eff, idx (eff.id)}
        <span class="dot" class:on={idx <= sliderIndex}></span>
      {/each}
    </div>
  </div>
</div>

<style>
  .effort-bar {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 8px 12px;
    border-top: 1px solid var(--line);
    font-size: 12.5px;
    color: var(--muted);
  }
  .eff-label {
    min-width: 84px;
  }
  .slider-wrap {
    position: relative;
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .slider-wrap input[type='range'] {
    width: 100%;
    accent-color: var(--accent);
    margin: 0;
  }
  .dots {
    display: flex;
    justify-content: space-between;
    padding: 0 4px;
  }
  .dot {
    width: 4px;
    height: 4px;
    border-radius: 50%;
    background: var(--line-strong);
  }
  .dot.on {
    background: var(--accent);
  }
</style>
