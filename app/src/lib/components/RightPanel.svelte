<script lang="ts">
  import { RefreshCw } from '@lucide/svelte';
  import Spinner from '$lib/components/Spinner.svelte';
  import { coreCall, hasTauriRuntime } from '$lib/ipc/client';
  import type { Orchestrator, TaskItem, WorkerRecord } from '$lib/stores/coreLogic';
  import {
    buildFileTreeRows,
    buildOrchTaskRows,
    visibleTreeRows,
    type DiffEntry,
    type PanelTaskRow
  } from '$lib/stores/rightPanelLogic';
  import RightPanelBody from './RightPanelBody.svelte';

  let {
    projectName,
    activeOrch,
    tasks,
    workers,
    tab = $bindable('files'),
    onOpenTask
  }: {
    projectName: string | null;
    activeOrch: Orchestrator | null;
    tasks: TaskItem[];
    workers: WorkerRecord[];
    tab?: 'files' | 'changes' | 'tasks';
    onOpenTask: (task: PanelTaskRow) => void;
  } = $props();

  let files = $state<string[]>([]);
  let diffs = $state<DiffEntry[]>([]);
  let collapsed = $state<Record<string, boolean>>({});
  let loading = $state(false);
  let loadError = $state('');

  const tabs: { id: 'files' | 'changes' | 'tasks'; label: string }[] = [
    { id: 'files', label: 'File' },
    { id: 'changes', label: 'Perubahan' },
    { id: 'tasks', label: 'Task' }
  ];

  const treeRows = $derived(visibleTreeRows(buildFileTreeRows(files), collapsed));
  const orchTasks = $derived(buildOrchTaskRows(tasks, workers, activeOrch?.id ?? null));

  async function refreshWorktree(orch: Orchestrator | null) {
    if (!orch || !orch.worktree_path || !hasTauriRuntime()) {
      files = [];
      diffs = [];
      loadError = '';
      return;
    }
    loading = true;
    loadError = '';
    try {
      const [f, d] = await Promise.all([
        coreCall<string[]>('worktree.files', { orchestrator_id: orch.id }),
        coreCall<DiffEntry[]>('worktree.diff', { orchestrator_id: orch.id })
      ]);
      files = f;
      diffs = d;
    } catch (err) {
      loadError = err instanceof Error ? err.message : String(err);
    } finally {
      loading = false;
    }
  }

  $effect(() => {
    const orch = activeOrch;
    collapsed = {};
    void refreshWorktree(orch);
  });

  function toggleDir(path: string) {
    collapsed = { ...collapsed, [path]: !collapsed[path] };
  }
</script>

<aside class="panel" aria-label="Panel project">
  <div class="header">
    <div class="seg" role="tablist" aria-label="Isi panel project">
      {#each tabs as item (item.id)}
        <button
          type="button"
          role="tab"
          aria-selected={tab === item.id}
          class="seg-btn"
          class:active={tab === item.id}
          onclick={() => (tab = item.id)}
        >
          {item.label}
        </button>
      {/each}
    </div>
    {#if activeOrch && tab !== 'tasks'}
      <button
        type="button"
        class="refresh"
        aria-label="Muat ulang worktree"
        disabled={loading}
        onclick={() => void refreshWorktree(activeOrch)}
      >
        {#if loading}
          <Spinner size={14} delayed />
        {:else}
          <RefreshCw size={14} strokeWidth={1.75} aria-hidden="true" />
        {/if}
      </button>
    {/if}
  </div>

  <div class="body">
    <div class="project-title">
      {activeOrch
        ? `${projectName ?? 'Project'} · O${activeOrch.number}`
        : (projectName ?? 'Belum ada project')}
    </div>
    {#if loadError}
      <p class="err" role="status">{loadError}</p>
    {/if}
    <RightPanelBody
      {tab}
      hasOrch={Boolean(activeOrch)}
      {treeRows}
      {collapsed}
      {diffs}
      {orchTasks}
      onToggleDir={toggleDir}
      {onOpenTask}
    />
  </div>
</aside>

<style>
  .panel {
    width: var(--right-w);
    flex: none;
    border-left: 1px solid var(--line);
    background: var(--side);
    display: flex;
    flex-direction: column;
  }
  .header {
    height: var(--tabbar-h);
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 0 10px;
    border-bottom: 1px solid var(--line);
  }
  .seg {
    display: flex;
    background: var(--bg);
    border: 1px solid var(--line);
    border-radius: var(--radius-pill);
    padding: 3px;
  }
  .seg-btn {
    height: 26px;
    padding: 0 10px;
    border-radius: var(--radius-pill);
    font-size: 12px;
    color: var(--muted);
  }
  .seg-btn.active {
    background: var(--hover);
    color: var(--text);
  }
  .refresh {
    margin-left: auto;
    width: 26px;
    height: 26px;
    border-radius: 7px;
    color: var(--muted);
    display: inline-flex;
    align-items: center;
    justify-content: center;
  }
  .refresh:hover {
    color: var(--text);
    background: var(--hover);
  }
  .body {
    flex: 1;
    overflow: auto;
    padding: var(--space-3) 14px;
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    font-size: 13px;
  }
  .project-title {
    font-weight: 600;
    color: var(--text);
  }
  .err {
    margin: 0;
    color: var(--red);
    font-size: 12px;
  }
</style>
