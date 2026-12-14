<script lang="ts">
  import XtermPane from '$lib/components/XtermPane.svelte';
  import { coreCall, hasTauriRuntime } from '$lib/ipc/client';
  import type { Orchestrator } from '$lib/stores/coreLogic';
  import type { RendererPreference } from '$lib/terminal/renderer';

  interface Props {
    orch: Orchestrator;
    rendererPref: RendererPreference;
    showInput?: boolean;
    splitHeader?: string | null;
    onStartPane: (orchId: number) => Promise<void>;
  }

  let { orch, rendererPref, showInput = true, splitHeader = null, onStartPane }: Props = $props();
  let draft = $state('');
  let starting = $state(false);
  let startError = $state('');

  async function handleStart() {
    starting = true;
    startError = '';
    try {
      await onStartPane(orch.id);
    } catch (err) {
      startError = err instanceof Error ? err.message : String(err);
    } finally {
      starting = false;
    }
  }

  function submitLine(e: SubmitEvent) {
    e.preventDefault();
    if (!draft.trim() || orch.pane_id == null || !hasTauriRuntime()) return;
    const text = draft;
    draft = '';
    void coreCall('pane.write', { id: orch.pane_id, data: `${text}\r` });
  }

  function handleKeyDown(e: KeyboardEvent) {
    if (e.key !== 'Enter') return;
    if (e.isComposing || e.keyCode === 229) return;
    e.preventDefault();
    (e.currentTarget as HTMLInputElement).form?.requestSubmit();
  }
</script>

<div class="orch-term">
  {#if splitHeader}
    <div class="pane-head">{splitHeader}</div>
  {/if}
  {#if orch.pane_id != null}
    {#key orch.pane_id}
      <XtermPane paneId={orch.pane_id} {rendererPref} />
    {/key}
  {:else}
    <div class="offline">
      <p>Terminal orchestrator O{orch.number} ({orch.agent}) belum aktif.</p>
      <button type="button" class="pandora-btn-pri" disabled={starting} onclick={handleStart}>
        {starting ? 'Menjalankan...' : `Mulai ${orch.agent}`}
      </button>
      {#if startError}
        <p class="err" role="alert">{startError}</p>
      {/if}
    </div>
  {/if}

  {#if showInput}
    <form class="prompt-row" onsubmit={submitLine}>
      <span aria-hidden="true">&gt;</span>
      <label for="pandora-term-o" class="visually-hidden">Input terminal orchestrator</label>
      <input
        id="pandora-term-o"
        bind:value={draft}
        placeholder="Ketik ke terminal lalu Enter"
        autocomplete="off"
        disabled={orch.pane_id == null}
        onkeydown={handleKeyDown}
      />
    </form>
  {/if}
</div>

<style>
  .orch-term {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    background: var(--bg);
  }
  .pane-head {
    height: var(--pane-header-h);
    flex: none;
    display: flex;
    align-items: center;
    padding: 0 12px;
    border-bottom: 1px solid var(--line);
    background: var(--side);
    color: var(--muted);
    font-family: var(--font-mono);
    font-size: 11.5px;
  }
  .offline {
    flex: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: var(--space-3);
    color: var(--muted);
  }
  .offline p {
    margin: 0;
  }
  .err {
    color: var(--red);
    font-family: var(--font-mono);
    font-size: 12px;
  }
  .prompt-row {
    flex: none;
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 8px 16px 12px;
    border-top: 1px solid var(--line);
    font-family: var(--font-mono);
    font-size: 13px;
    color: var(--faint);
  }
  .prompt-row:focus-within {
    outline: 2px solid var(--accent);
    outline-offset: -2px;
  }
  .prompt-row input {
    flex: 1;
    min-width: 0;
    background: transparent;
    border: none;
    color: var(--text);
    font: inherit;
  }
  .prompt-row input:focus-visible {
    outline: none;
    box-shadow: none;
  }
</style>
