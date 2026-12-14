<script lang="ts">
  import { RefreshCw } from '@lucide/svelte';
  import Spinner from '$lib/components/Spinner.svelte';
  import { coreCall, hasTauriRuntime } from '$lib/ipc/client';
  import type { Orchestrator, TaskItem, WorkerRecord } from '$lib/stores/coreLogic';
  import {
    buildFileTreeRows,
    buildOrchTaskRows,
    loadRightPanelWidth,
    visibleTreeRows,
    type DiffEntry,
    type PanelTaskRow
  } from '$lib/stores/rightPanelLogic';
  import RightPanelActivityBar from './RightPanelActivityBar.svelte';
  import RightPanelBody from './RightPanelBody.svelte';
  import RightPanelResizeHandle from './RightPanelResizeHandle.svelte';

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
  let panelWidth = $state(loadRightPanelWidth());

  const tabs: { id: 'files' | 'changes' | 'tasks'; label: string }[] = [
    { id: 'files', label: 'File' },
    { id: 'changes', label: 'Perubahan' },
    { id: 'tasks', label: 'Task' }
  ];

  const activeLabel = $derived(tabs.find((t) => t.id === tab)?.label ?? 'File');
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

<aside class="panel" style:width="{panelWidth}px" aria-label="Panel project">
  <RightPanelResizeHandle bind:panelWidth />

  <div class="main-col">
    <div class="header">
      <span class="tab-title">{activeLabel}</span>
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
  </div>

  <RightPanelActivityBar {tabs} bind:tab />
</aside>

<style>
  .panel {
    position: relative;
    flex: none;
    border-left: 1px solid var(--line);
    background: var(--side);
    display: flex;
    flex-direction: row;
  }
  .main-col {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
  }
  .header {
    height: var(--tabbar-h);
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 0 10px 0 14px;
    border-bottom: 1px solid var(--line);
  }
  .tab-title {
    font-size: 12px;
    font-weight: 600;
    color: var(--muted);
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
