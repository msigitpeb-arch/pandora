<script lang="ts">
  import XtermPane from '$lib/components/XtermPane.svelte';
  import { coreCall, hasTauriRuntime } from '$lib/ipc/client';
  import type { PaneInfo, TaskItem, WorkerRecord } from '$lib/stores/coreLogic';
  import { resolveWorkerStatus } from '$lib/stores/tabLogic';
  import type { RendererPreference } from '$lib/terminal/renderer';

  interface Props {
    worker: WorkerRecord;
    task: TaskItem | undefined;
    pane: PaneInfo | undefined;
    paneState: string | undefined;
    rendererPref: RendererPreference;
  }

  let { worker, task, pane, paneState, rendererPref }: Props = $props();
  let draft = $state('');

  const statusInfo = $derived(resolveWorkerStatus(worker, task, paneState, pane));
  const titleText = $derived(`T${worker.task_id ?? worker.id} · ${task?.title ?? 'Worker'}`);
  const metaText = $derived(
    `${worker.agent} · ${statusInfo.label} · ${statusInfo.live ? 'terminal live' : 'selesai'}`
  );
  const promptPlaceholder = $derived(
    statusInfo.needsYou ? 'Ketik jawaban lalu Enter' : 'Ketik ke terminal lalu Enter'
  );

  function submitLine(e: SubmitEvent) {
    e.preventDefault();
    if (!draft.trim() || worker.pane_id == null || !hasTauriRuntime()) return;
    const text = draft;
    draft = '';
    void coreCall('pane.write', { id: worker.pane_id, data: `${text}\r` });
  }

  function handleKeyDown(e: KeyboardEvent) {
    if (e.key !== 'Enter') return;
    if (e.isComposing || e.keyCode === 229) return;
    e.preventDefault();
    (e.currentTarget as HTMLInputElement).form?.requestSubmit();
  }
</script>

<div class="worker-view">
  <div class="strip">
    <h1>{titleText}</h1>
    <span class="meta">{metaText}</span>
    {#if statusInfo.needsYou}
      <span class="needs-pill">Needs you</span>
    {/if}
  </div>

  {#if worker.pane_id != null}
    {#key worker.pane_id}
      <XtermPane paneId={worker.pane_id} {rendererPref} />
    {/key}
  {:else}
    <div class="no-pane">Terminal worker belum dimulai atau sudah ditutup.</div>
  {/if}

  <form class="prompt-row" onsubmit={submitLine}>
    <span aria-hidden="true">&gt;</span>
    <label for="pandora-term-w" class="visually-hidden">Input terminal worker</label>
    <input
      id="pandora-term-w"
      bind:value={draft}
      placeholder={promptPlaceholder}
      autocomplete="off"
      disabled={worker.pane_id == null}
      onkeydown={handleKeyDown}
    />
  </form>
</div>

<style>
  .worker-view {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    background: var(--bg);
  }
  .strip {
    height: 36px;
    flex: none;
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 0 16px;
    border-bottom: 1px solid var(--line);
    font-family: var(--font-mono);
    font-size: 12px;
    color: var(--muted);
  }
  h1 {
    margin: 0;
    font-size: 12px;
    font-weight: 500;
    color: var(--text);
  }
  .needs-pill {
    font-family: var(--font-sans);
    font-size: 11px;
    background: var(--amber-bg);
    color: var(--amber);
    border-radius: var(--radius-pill);
    padding: 1px 8px;
  }
  .no-pane {
    flex: 1;
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--faint);
    font-family: var(--font-mono);
    font-size: 12.5px;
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
  .prompt-row input {
    flex: 1;
    min-width: 0;
    background: transparent;
    border: none;
    color: var(--text);
    font: inherit;
  }
  .prompt-row:focus-within {
    outline: 2px solid var(--accent);
    outline-offset: -2px;
  }
  .prompt-row input:focus-visible {
    outline: none;
    box-shadow: none;
  }
</style>
