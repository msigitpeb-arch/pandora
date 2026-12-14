<script lang="ts">
  import { coreCall, hasTauriRuntime } from '$lib/ipc/client';
  import { coreStore } from '$lib/stores/core.svelte';
  import { buildWorkflowColumns, type WorkflowCard } from '$lib/stores/workflowLogic';
  import NewTaskDialog from './NewTaskDialog.svelte';
  import WorkflowColumn from './WorkflowColumn.svelte';

  interface InboxMessage {
    worker_id: number | null;
    body: unknown;
  }

  let filterOrchId = $state<number | null>(null);
  let newTaskOpen = $state(false);
  let busyTaskId = $state<number | null>(null);
  let errorMsg = $state('');
  let taskOutputs = $state<Record<number, string>>({});

  const projectOrchs = $derived(
    coreStore.activeProject
      ? coreStore.model.orchestrators.filter((o) => o.project_id === coreStore.activeProject?.id)
      : []
  );
  const newTaskDisabledHint = $derived(
    !coreStore.activeProject
      ? 'Tambah project dulu'
      : projectOrchs.length === 0
        ? 'Buat orchestrator dulu'
        : ''
  );

  const columns = $derived(
    buildWorkflowColumns(
      coreStore.model.tasks,
      coreStore.model.orchestrators,
      coreStore.model.workers,
      coreStore.activeProject?.id ?? null,
      filterOrchId,
      taskOutputs
    )
  );

  $effect(() => {
    const valid = filterOrchId == null || projectOrchs.some((o) => o.id === filterOrchId);
    if (!valid) filterOrchId = null;
  });

  $effect(() => {
    if (!hasTauriRuntime() || coreStore.model.connection !== 'connected') return;
    const orchIds = projectOrchs.map((o) => o.id);
    const workers = coreStore.model.workers;
    if (orchIds.length === 0) return;
    let active = true;
    void (async () => {
      const next: Record<number, string> = {};
      const workerTask = new Map(
        workers.filter((w) => w.task_id != null).map((w) => [w.id, w.task_id as number])
      );
      for (const oid of orchIds) {
        try {
          const msgs = await coreCall<InboxMessage[]>('inbox.list', {
            orchestrator_id: oid,
            unread_only: false
          });
          for (const msg of msgs) {
            if (msg.worker_id == null) continue;
            const tid = workerTask.get(msg.worker_id);
            if (tid != null) next[tid] = formatInboxLine(msg.body);
          }
        } catch {
          // Ignore transient fetch errors
        }
      }
      if (active) taskOutputs = next;
    })();
    return () => {
      active = false;
    };
  });

  function formatInboxLine(body: unknown): string {
    if (typeof body === 'string') return body;
    if (body && typeof body === 'object') {
      const r = body as Record<string, unknown>;
      const t = r.summary ?? r.message ?? r.question ?? r.reason ?? r.text;
      if (typeof t === 'string' && t.trim()) return t.trim();
    }
    return JSON.stringify(body);
  }

  function handleOpen(card: WorkflowCard) {
    if (card.workerId != null) coreStore.openWorker(card.workerId);
    else coreStore.openOrchestrator(card.orchestratorId);
  }

  async function handleAction(taskId: number, action: 'start' | 'approve' | 'revise' | 'retry') {
    if (busyTaskId != null) return;
    busyTaskId = taskId;
    errorMsg = '';
    try {
      if (action === 'start') await coreStore.dispatchTask(taskId, null);
      else if (action === 'approve') await coreStore.setTaskStatus(taskId, 'done');
      else if (action === 'revise') await coreStore.setTaskStatus(taskId, 'on_going');
      else await coreStore.setTaskStatus(taskId, 'ready');
    } catch (err) {
      errorMsg = err instanceof Error ? err.message : String(err);
    } finally {
      busyTaskId = null;
    }
  }
</script>

<div class="flow">
  <header class="head">
    <div>
      <span class="sub">{coreStore.activeProject?.name ?? 'Belum ada project'}</span>
      <h1>Workflow</h1>
    </div>
    <div class="controls">
      <div class="seg" role="group" aria-label="Filter orchestrator">
        <button type="button" class:on={filterOrchId == null} onclick={() => (filterOrchId = null)}>
          Semua
        </button>
        {#each projectOrchs as orch (orch.id)}
          <button
            type="button"
            class:on={filterOrchId === orch.id}
            onclick={() => (filterOrchId = orch.id)}
          >
            O{orch.number} · {orch.agent}
          </button>
        {/each}
      </div>
      <button
        type="button"
        class="primary"
        disabled={projectOrchs.length === 0}
        title={newTaskDisabledHint || undefined}
        aria-describedby={newTaskDisabledHint ? 'new-task-hint' : undefined}
        onclick={() => (newTaskOpen = true)}
      >
        Task baru
      </button>
      {#if newTaskDisabledHint}
        <span id="new-task-hint" class="task-hint">{newTaskDisabledHint}</span>
      {/if}
    </div>
  </header>

  {#if errorMsg}
    <p class="err" role="status">{errorMsg}</p>
  {/if}

  <div class="cols">
    {#each columns as column (column.key)}
      <WorkflowColumn {column} {busyTaskId} onOpen={handleOpen} onAction={handleAction} />
    {/each}
  </div>

  <NewTaskDialog
    open={newTaskOpen}
    orchestrators={projectOrchs}
    defaultOrchId={coreStore.activeOrchId}
    agents={coreStore.model.agents}
    onClose={() => (newTaskOpen = false)}
    onCreate={async (orchId, title, spec, agent) => {
      await coreStore.createTask(orchId, title, spec, agent);
    }}
  />
</div>

<style>
  .flow {
    height: 100%;
    overflow: auto;
    padding: 28px 36px;
  }
  .head {
    display: flex;
    align-items: flex-end;
    justify-content: space-between;
    gap: 16px;
    margin-bottom: 22px;
    flex-wrap: wrap;
  }
  .sub {
    display: block;
    color: var(--faint);
    font-family: var(--font-mono);
    font-size: 12px;
  }
  h1 {
    margin: 4px 0 0;
    font-size: 28px;
    font-weight: 600;
    letter-spacing: -0.025em;
  }
  .controls {
    display: flex;
    align-items: center;
    gap: 10px;
    flex-wrap: wrap;
  }
  .seg {
    display: inline-flex;
    background: var(--side);
    border: 1px solid var(--line);
    border-radius: 999px;
    padding: 3px;
    gap: 2px;
  }
  .seg button {
    height: 28px;
    padding: 0 12px;
    border-radius: 999px;
    font-size: 12.5px;
    color: var(--muted);
  }
  .seg button.on {
    background: var(--hover);
    color: var(--text);
  }
  .primary {
    height: 36px;
    padding: 0 14px;
    border-radius: 9px;
    background: var(--accent);
    color: var(--bg);
    font-size: 13px;
    font-weight: 500;
  }

  .primary:disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }
  .task-hint {
    color: var(--faint);
    font-family: var(--font-mono);
    font-size: 11.5px;
  }
  .err {
    margin: 0 0 14px;
    color: var(--red);
    font-size: 13px;
  }
  .cols {
    display: grid;
    grid-template-columns: repeat(4, minmax(230px, 1fr));
    gap: 12px;
  }
</style>
