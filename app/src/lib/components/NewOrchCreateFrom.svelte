<script lang="ts">
  import { GitBranch, Sparkles } from '@lucide/svelte';
  import NewOrchBranchTab from '$lib/components/NewOrchBranchTab.svelte';
  import NewOrchSmartTab from '$lib/components/NewOrchSmartTab.svelte';

  interface Props {
    branches: string[];
    selectedBranch: string;
    loadingBranches: boolean;
    disabled: boolean;
    onSelectBranch: (val: string) => void;
    onChangeTitle: (val: string) => void;
  }

  let {
    branches,
    selectedBranch,
    loadingBranches,
    disabled,
    onSelectBranch,
    onChangeTitle
  }: Props = $props();

  let tab = $state<'smart' | 'branch'>('smart');
</script>

<div class="wrap">
  <div class="section-head">
    <span class="label-text">Nama workspace</span>
    <div class="tabs" role="tablist" aria-label="Mode buat workspace">
      <button
        type="button"
        role="tab"
        aria-selected={tab === 'smart'}
        aria-label="Smart"
        title="Smart"
        class="tab"
        class:active={tab === 'smart'}
        onclick={() => (tab = 'smart')}
      >
        <Sparkles size={14} strokeWidth={1.75} aria-hidden="true" />
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={tab === 'branch'}
        aria-label="Branch"
        title="Branch"
        class="tab"
        class:active={tab === 'branch'}
        onclick={() => (tab = 'branch')}
      >
        <GitBranch size={14} strokeWidth={1.75} aria-hidden="true" />
      </button>
    </div>
  </div>

  {#if tab === 'smart'}
    <NewOrchSmartTab {branches} {onSelectBranch} {onChangeTitle} />
  {:else}
    <NewOrchBranchTab {branches} {selectedBranch} {onSelectBranch} />
  {/if}

  <div class="head-row">
    <label class="label-text" for="new-ws-base-branch">
      Buat dari <span class="opt">[Opsional]</span>
    </label>
    <select
      id="new-ws-base-branch"
      class="branch-pill"
      aria-label="Base branch"
      value={selectedBranch}
      disabled={disabled || loadingBranches}
      onchange={(e) => onSelectBranch((e.currentTarget as HTMLSelectElement).value)}
    >
      {#if disabled || branches.length === 0}
        <option value="">main</option>
      {:else}
        {#each branches as br (br)}
          <option value={br}>{br}</option>
        {/each}
      {/if}
    </select>
  </div>
</div>

<style>
  .wrap {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .section-head,
  .head-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }

  .label-text {
    font-size: 13px;
    color: var(--muted);
  }

  .opt {
    color: var(--faint);
  }

  .branch-pill {
    height: 28px;
    max-width: 240px;
    padding: 0 8px;
    border-radius: var(--radius-sm);
    background: var(--field);
    border: 1px solid var(--line-strong);
    color: var(--text);
    font-family: var(--font-mono);
    font-size: 12px;
  }

  .tabs {
    display: flex;
    gap: 4px;
    border-bottom: 1px solid var(--line);
  }

  .tab {
    height: 26px;
    padding: 0 10px;
    color: var(--muted);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    border-bottom: 2px solid transparent;
    margin-bottom: -1px;
  }

  .tab.active {
    color: var(--text);
    border-bottom-color: var(--text);
  }
</style>
