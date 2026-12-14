<script lang="ts">
  import { ChevronRight } from '@lucide/svelte';
  import type { DiffEntry, FileTreeRow, PanelTaskRow } from '$lib/stores/rightPanelLogic';

  let {
    tab,
    hasOrch,
    treeRows,
    collapsed,
    diffs,
    orchTasks,
    onToggleDir,
    onOpenTask
  }: {
    tab: 'files' | 'changes' | 'tasks';
    hasOrch: boolean;
    treeRows: FileTreeRow[];
    collapsed: Record<string, boolean>;
    diffs: DiffEntry[];
    orchTasks: PanelTaskRow[];
    onToggleDir: (path: string) => void;
    onOpenTask: (task: PanelTaskRow) => void;
  } = $props();
</script>

{#if tab === 'files'}
  {#if treeRows.length === 0}
    <p class="empty">
      {hasOrch ? 'Belum ada file di worktree aktif.' : 'Daftar file worktree akan tampil di sini.'}
    </p>
  {:else}
    <ul class="list">
      {#each treeRows as row (row.path)}
        <li>
          {#if row.isDir}
            <button
              type="button"
              class="tree-row dir"
              style="padding-left: {row.depth * 14 + 4}px"
              onclick={() => onToggleDir(row.path)}
            >
              <span class="chev" class:open={!collapsed[row.path]} aria-hidden="true">
                <ChevronRight size={12} strokeWidth={1.75} />
              </span>
              <span>{row.name}</span>
            </button>
          {:else}
            <div class="tree-row file" style="padding-left: {row.depth * 14 + 18}px">
              {row.name}
            </div>
          {/if}
        </li>
      {/each}
    </ul>
  {/if}
{:else if tab === 'changes'}
  {#if diffs.length === 0}
    <p class="empty">
      {hasOrch
        ? 'Worktree bersih, belum ada perubahan.'
        : 'Perubahan git worktree akan tampil di sini.'}
    </p>
  {:else}
    <ul class="list">
      {#each diffs as entry (entry.file)}
        <li class="diff-row">
          <span class="diff-file">{entry.file}</span>
          <span class="diff-counts">
            {#if entry.untracked}
              <span class="add">baru</span>
            {:else}
              <span class="add">+{entry.add}</span>
              <span class="del">−{entry.del}</span>
            {/if}
          </span>
        </li>
      {/each}
    </ul>
  {/if}
{:else if orchTasks.length === 0}
  <p class="empty">
    {hasOrch
      ? 'Belum ada task di orchestrator ini.'
      : 'Daftar task orchestrator aktif akan tampil di sini.'}
  </p>
{:else}
  <ul class="list">
    {#each orchTasks as task (task.id)}
      <li>
        <button type="button" class="task-row" onclick={() => onOpenTask(task)}>
          <span class="dot" style="background: {task.dotColor}"></span>
          <span class="task-title">T{task.id} · {task.title}</span>
          <span class="task-st">{task.statusLabel}</span>
        </button>
      </li>
    {/each}
  </ul>
{/if}

<style>
  .empty {
    margin: 0;
    color: var(--faint);
    font-size: 12.5px;
  }
  .list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .tree-row {
    width: 100%;
    text-align: left;
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 3px 4px;
    border-radius: 6px;
    font-family: var(--font-mono);
    font-size: 12px;
  }
  .tree-row.dir {
    color: var(--text);
  }
  .chev {
    display: inline-flex;
    color: var(--muted);
    transition: transform var(--dur-fast) var(--ease-standard);
  }
  .chev.open {
    transform: rotate(90deg);
  }
  .tree-row.dir:hover,
  .task-row:hover {
    background: var(--hover);
  }
  .tree-row.file {
    color: var(--muted);
  }
  .diff-row,
  .task-row {
    width: 100%;
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 7px 10px;
    border-radius: 8px;
    background: var(--raised);
    border: 1px solid var(--line);
    text-align: left;
  }
  .diff-file,
  .task-title {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .diff-file {
    font-family: var(--font-mono);
    font-size: 12px;
    color: var(--text-body);
  }
  .diff-counts {
    display: inline-flex;
    gap: 6px;
    font-family: var(--font-mono);
    font-size: 11.5px;
    flex-shrink: 0;
  }
  .add {
    color: var(--diff-add);
  }
  .del {
    color: var(--diff-del);
  }
  .dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    flex-shrink: 0;
  }
  .task-title {
    font-size: 12.5px;
    color: var(--text);
  }
  .task-st {
    color: var(--faint);
    font-family: var(--font-mono);
    font-size: 11px;
    flex-shrink: 0;
  }
</style>
