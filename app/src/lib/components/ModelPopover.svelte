<script lang="ts">
  import type { ModelOption } from '$lib/ipc/types';

  interface Props {
    open: boolean;
    models: ModelOption[];
    currentModel: string | null;
    effortValues: string[];
    currentEffort: string | null;
    onPickModel: (modelId: string) => void;
    onPickEffort: (effort: string) => void;
  }

  let {
    open,
    models,
    currentModel,
    effortValues,
    currentEffort,
    onPickModel,
    onPickEffort
  }: Props = $props();
</script>

{#if open && (models.length > 0 || effortValues.length > 0)}
  <div class="model-pop" role="dialog" aria-label="Pilih model dan effort">
    {#if models.length > 0}
      <div class="col">
        <div class="pop-head">Model</div>
        {#each models as m (m.id)}
          <button
            type="button"
            class="pop-item"
            class:selected={currentModel === m.id}
            onclick={() => onPickModel(m.id)}
          >
            {m.name}
          </button>
        {/each}
      </div>
    {/if}

    {#if effortValues.length > 0}
      <div class="col">
        <div class="pop-head">Effort</div>
        <button
          type="button"
          class="pop-item"
          class:selected={!currentEffort}
          onclick={() => onPickEffort('')}
        >
          Default
        </button>
        {#each effortValues as eff (eff)}
          <button
            type="button"
            class="pop-item"
            class:selected={currentEffort === eff}
            onclick={() => onPickEffort(eff)}
          >
            {eff}
          </button>
        {/each}
      </div>
    {/if}
  </div>
{/if}

<style>
  .model-pop {
    position: absolute;
    right: 0;
    bottom: 100%;
    width: 280px;
    background: var(--raised);
    border: 1px solid var(--line-strong);
    border-radius: var(--radius-md);
    padding: 6px;
    margin-bottom: 6px;
    box-shadow: var(--shadow-popover);
    display: flex;
    gap: 6px;
    z-index: 10;
  }
  .col {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .pop-head {
    padding: 4px 8px;
    font-family: var(--font-mono);
    font-size: 11px;
    color: var(--faint);
  }
  .pop-item {
    display: block;
    width: 100%;
    text-align: left;
    background: transparent;
    border: none;
    color: var(--text);
    padding: 6px 8px;
    border-radius: 8px;
    font-size: 12.5px;
    font-family: inherit;
  }
  .pop-item:hover {
    background: var(--hover);
  }
  .pop-item.selected {
    background: var(--row-selected);
    border: 1px solid var(--row-selected-border);
  }
</style>
