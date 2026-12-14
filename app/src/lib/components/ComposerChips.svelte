<script lang="ts">
  import type { AttachedChip } from '$lib/stores/composerLogic';

  interface Props {
    attachments: AttachedChip[];
    onRemove: (id: string) => void;
  }

  let { attachments, onRemove }: Props = $props();
</script>

{#if attachments.length > 0}
  <div class="chips">
    {#each attachments as file (file.id)}
      <button
        type="button"
        class="chip"
        class:warn={file.sensitive}
        aria-label="Hapus lampiran {file.label}"
        onclick={() => onRemove(file.id)}
      >
        {file.label} ×
      </button>
    {/each}
  </div>
{/if}

<style>
  .chips {
    display: flex;
    gap: 6px;
    flex-wrap: wrap;
  }
  .chip {
    background: var(--hover);
    border: 1px solid var(--line-strong);
    color: var(--text);
    border-radius: var(--radius-sm);
    padding: 4px 9px;
    font-size: 12px;
    font-family: var(--font-mono);
  }
  .chip.warn {
    border-color: var(--amber-line);
    color: var(--amber);
    background: var(--amber-bg);
  }
</style>
