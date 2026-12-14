<script lang="ts">
  interface Props {
    worktreeLabel: string;
    branch?: string | null;
    error: string;
  }

  let { worktreeLabel, branch = null, error }: Props = $props();
</script>

<div class="meta-row">
  <span>{worktreeLabel}</span>
  {#if branch}
    <span class="branch">{branch}</span>
  {/if}
  {#if error}
    <span class="err" role="alert">{error}</span>
  {/if}
</div>

<style>
  .meta-row {
    display: flex;
    gap: 14px;
    padding: 6px 4px 0;
    font-size: 13px;
    color: var(--faint);
    flex-wrap: wrap;
  }
  .branch {
    font-family: var(--font-mono);
    font-size: 12.5px;
  }
  .err {
    color: var(--red);
  }
</style>
