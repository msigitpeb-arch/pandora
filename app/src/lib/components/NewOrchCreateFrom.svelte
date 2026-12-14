<script lang="ts">
  import { GitBranch, Sparkles } from '@lucide/svelte';
  import NewOrchBranchTab from '$lib/components/NewOrchBranchTab.svelte';
  import NewOrchSmartTab from '$lib/components/NewOrchSmartTab.svelte';

  interface Props {
    branches: string[];
    selectedBranch: string;
    loadingBranches: boolean;
    disabled: boolean;
    title: string;
    placeholderName: string;
    onSelectBranch: (val: string) => void;
    onChangeTitle: (val: string) => void;
  }

  let {
    branches,
    selectedBranch,
    loadingBranches,
    disabled,
    title,
    placeholderName,
    onSelectBranch,
    onChangeTitle
  }: Props = $props();

  let tab = $state<'smart' | 'branch' | 'name'>('smart');
</script>

<div class="wrap">
  <div class="head-row">
    <span class="label-text">Buat dari <span class="opt">[Opsional]</span></span>
    <div class="branch-pill-wrap">
      <select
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

  <div class="tabs" role="tablist" aria-label="Mode buat workspace">
    <button
      type="button"
      role="tab"
      aria-selected={tab === 'smart'}
      aria-label="Pintar"
      title="Pintar"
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
    <button
      type="button"
      role="tab"
      aria-selected={tab === 'name'}
      aria-label="Nama"
      title="Nama"
      class="tab"
      class:active={tab === 'name'}
      onclick={() => (tab = 'name')}
    >
      <span class="aa">Aa</span>
    </button>
  </div>

  {#if tab === 'smart'}
    <NewOrchSmartTab {branches} {onSelectBranch} {onChangeTitle} />
  {:else if tab === 'branch'}
    <NewOrchBranchTab {branches} {selectedBranch} {onSelectBranch} />
  {:else}
    <input
      id="new-ws-title"
      class="name-input"
      value={title}
      placeholder={placeholderName}
      autocomplete="off"
      oninput={(e) => onChangeTitle((e.currentTarget as HTMLInputElement).value)}
    />
  {/if}
</div>

<style>
  .wrap {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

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
    height: 24px;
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
    height: 30px;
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

  .aa {
    font-size: 12.5px;
    font-weight: 600;
  }

  .name-input {
    width: 100%;
    height: 36px;
    background: var(--field);
    border: 1px solid var(--line-strong);
    border-radius: 8px;
    color: var(--text);
    font-size: 14px;
    font-family: inherit;
    padding: 0 12px;
  }
</style>
