<script lang="ts">
  import { coreStore } from '$lib/stores/core.svelte';
  import {
    buildActiveWorkspaces,
    buildAttentionItems,
    formatHomeDate,
    type ActiveWorkspaceRow,
    type AttentionRow
  } from '$lib/stores/homeLogic';
  import DitherTitle from './DitherTitle.svelte';
  import HomeLists from './HomeLists.svelte';

  let {
    onOpenNewOrch,
    onOpenAddProject
  }: {
    onOpenNewOrch: () => void;
    onOpenAddProject: () => void;
  } = $props();

  const dateText = $derived(formatHomeDate());
  const workspaces = $derived(buildActiveWorkspaces(coreStore.model));
  const attention = $derived(buildAttentionItems(coreStore.model));

  function openPrimaryWorkspace() {
    const target = coreStore.activeOrch ?? coreStore.model.orchestrators[0] ?? null;
    if (target) coreStore.openOrchestrator(target.id);
    else if (coreStore.activeProject) onOpenNewOrch();
    else onOpenAddProject();
  }

  function openWorkspaceRow(row: ActiveWorkspaceRow) {
    if (row.orchId != null) {
      coreStore.openOrchestrator(row.orchId);
      return;
    }
    coreStore.selectProject(row.projectId);
    coreStore.setPage('chat');
  }

  function openAttention(item: AttentionRow) {
    if (item.kind === 'review') {
      const orch = coreStore.model.orchestrators.find((o) => o.id === item.orchestratorId);
      if (orch) coreStore.selectProject(orch.project_id);
      coreStore.setPage('flow');
      return;
    }
    if (item.workerId != null) coreStore.openWorker(item.workerId);
    else coreStore.openOrchestrator(item.orchestratorId);
  }
</script>

<div class="home">
  <section class="hero">
    <p class="date">{dateText}</p>
    <div class="title-wrap">
      <DitherTitle lines={['Selamat datang kembali']} width={820} height={80} />
    </div>
    <p class="lead">
      {coreStore.summary.ongoing} worker jalan, {coreStore.summary.needs} menunggu jawabanmu,
      {coreStore.summary.review} siap review.
    </p>
    <div class="cta">
      <button type="button" class="primary" onclick={openPrimaryWorkspace}>
        Buka orchestrator
      </button>
      <button type="button" class="secondary" onclick={() => coreStore.setPage('flow')}>
        Lihat workflow
      </button>
    </div>
  </section>

  <HomeLists
    {workspaces}
    {attention}
    onOpenWorkspace={openWorkspaceRow}
    onOpenAttention={openAttention}
  />
</div>

<style>
  .home {
    height: 100%;
    overflow: auto;
  }

  .hero {
    padding: 44px 40px 32px;
    border-bottom: 1px solid var(--line);
  }

  .date {
    margin: 0 0 12px;
    color: var(--faint);
    font-family: var(--font-mono);
    font-size: 12px;
  }

  .title-wrap {
    max-width: 100%;
    overflow: hidden;
  }

  .lead {
    margin: 12px 0 0;
    color: var(--muted);
    font-size: 15px;
    max-width: 560px;
  }

  .cta {
    margin-top: 22px;
    display: flex;
    gap: 10px;
    flex-wrap: wrap;
  }

  .cta button {
    height: 36px;
    padding: 0 14px;
    border-radius: 9px;
    font-size: 13px;
    font-weight: 500;
  }

  .primary {
    background: var(--accent);
    color: var(--accent-ink);
  }

  .primary:hover {
    background: var(--accent-hover);
  }

  .secondary {
    border: 1px solid var(--line);
    color: var(--muted);
  }

  .secondary:hover {
    color: var(--text);
    background: var(--hover);
  }
</style>
