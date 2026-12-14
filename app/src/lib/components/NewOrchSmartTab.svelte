<script lang="ts">
  import { buildSmartSuggestions, type SmartSuggestion } from '$lib/stores/newOrchLogic';

  interface Props {
    branches: string[];
    onSelectBranch: (val: string) => void;
    onChangeTitle: (val: string) => void;
  }

  let { branches, onSelectBranch, onChangeTitle }: Props = $props();
  let smartQuery = $state('');

  const suggestions = $derived(buildSmartSuggestions(smartQuery, branches));

  function pickSuggestion(item: SmartSuggestion) {
    if (item.kind === 'branch') onSelectBranch(item.value);
    onChangeTitle(item.value);
    smartQuery = item.value;
  }
</script>

<div class="search-box">
  <svg
    width="15"
    height="15"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="1.75"
    stroke-linecap="round"
    stroke-linejoin="round"
    class="search-ico"
    aria-hidden="true"
  >
    <circle cx="11" cy="11" r="7"></circle>
    <path d="m20 20-3.5-3.5"></path>
  </svg>
  <input
    type="text"
    value={smartQuery}
    placeholder="Ketik nama, #1234, atau branch"
    autocomplete="off"
    oninput={(e) => {
      smartQuery = (e.currentTarget as HTMLInputElement).value;
      onChangeTitle(smartQuery);
    }}
  />
</div>

{#if suggestions.length > 0}
  <div class="suggestions" role="listbox" aria-label="Saran branch">
    {#each suggestions as s (`${s.kind}-${s.value}`)}
      <button
        type="button"
        role="option"
        aria-selected="false"
        class="sug-row"
        onclick={() => pickSuggestion(s)}
      >
        <span class="sug-kind">{s.kind === 'create' ? '+' : '⎇'}</span>
        <span class="sug-label">{s.label}</span>
      </button>
    {/each}
  </div>
{/if}

<style>
  .search-box {
    position: relative;
    display: flex;
    align-items: center;
  }

  .search-ico {
    position: absolute;
    left: 12px;
    color: var(--faint);
    pointer-events: none;
  }

  .search-box input {
    width: 100%;
    height: 36px;
    background: var(--field);
    border: 1px solid var(--line-strong);
    border-radius: 8px;
    color: var(--text);
    font-size: 14px;
    font-family: inherit;
    padding: 0 12px 0 34px;
  }

  .suggestions {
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

  .sug-row:hover {
    background: var(--hover);
  }

  .sug-kind {
    color: var(--muted);
    width: 14px;
    text-align: center;
    flex: none;
  }

  .sug-label {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
</style>
