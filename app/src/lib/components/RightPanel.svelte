<script lang="ts">
  interface Props {
    projectName: string | null;
  }

  let { projectName }: Props = $props();

  let tab = $state<'files' | 'changes' | 'tasks'>('files');

  const tabs: { id: 'files' | 'changes' | 'tasks'; label: string }[] = [
    { id: 'files', label: 'Files' },
    { id: 'changes', label: 'Perubahan' },
    { id: 'tasks', label: 'Task' }
  ];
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
  </div>
  <div class="body">
    <div class="project-title">{projectName ?? 'Belum ada project'}</div>
    <p class="empty">
      {#if tab === 'files'}
        Daftar file worktree akan tampil di sini.
      {:else if tab === 'changes'}
        Perubahan git worktree akan tampil di sini.
      {:else}
        Daftar task orchestrator aktif akan tampil di sini.
      {/if}
    </p>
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
    padding: 0 11px;
    border: none;
    border-radius: var(--radius-pill);
    font-size: 12px;
    font-family: inherit;
    background: transparent;
    color: var(--muted);
  }

  .seg-btn.active {
    background: var(--text);
    color: var(--accent-ink);
  }

  .body {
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

  .empty {
    margin: 0;
    color: var(--faint);
    font-size: 12.5px;
  }
</style>
