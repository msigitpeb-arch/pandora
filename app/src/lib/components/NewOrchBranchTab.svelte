<script lang="ts">
  interface Props {
    branches: string[];
    selectedBranch: string;
    onSelectBranch: (val: string) => void;
  }

  let { branches, selectedBranch, onSelectBranch }: Props = $props();
</script>

<div class="branch-list" role="listbox" aria-label="Daftar branch">
  {#each branches as br (br)}
    <button
      type="button"
      role="option"
      aria-selected={selectedBranch === br}
      class="sug-row"
      class:active={selectedBranch === br}
      onclick={() => onSelectBranch(br)}
    >
      <span class="sug-label mono">{br}</span>
    </button>
  {/each}
</div>

<style>
  .branch-list {
    max-height: 132px;
    overflow: auto;
    border: 1px solid var(--line-strong);
    border-radius: 8px;
    background: var(--field);
    padding: 4px;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .sug-row {
    width: 100%;
    min-height: 30px;
    padding: 4px 8px;
    border-radius: var(--radius-sm);
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 13px;
    color: var(--text);
    text-align: left;
  }

  .sug-row:hover,
  .sug-row.active {
    background: var(--hover);
  }

  .sug-label {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .mono {
    font-family: var(--font-mono);
    font-size: 12.5px;
  }
</style>
