<script lang="ts">
  import { onMount } from 'svelte';
  import AddProjectDialog from '$lib/components/AddProjectDialog.svelte';
  import NewOrchDialog from '$lib/components/NewOrchDialog.svelte';
  import OrchTerminalView from '$lib/components/OrchTerminalView.svelte';
  import RailNav from '$lib/components/RailNav.svelte';
  import RightPanel from '$lib/components/RightPanel.svelte';
  import Sidebar from '$lib/components/Sidebar.svelte';
  import SidebarMini from '$lib/components/SidebarMini.svelte';
  import StatusBar from '$lib/components/StatusBar.svelte';
  import TabBar from '$lib/components/TabBar.svelte';
  import WorkerView from '$lib/components/WorkerView.svelte';
  import { coreStore } from '$lib/stores/core.svelte';
  import type { PageId } from '$lib/stores/coreLogic';
  import { buildSidebarRows, type SidebarRow } from '$lib/stores/sidebarLogic';
  import { buildTabViews, type TabRef } from '$lib/stores/tabLogic';

  const pageMeta: Record<PageId, { title: string; subtitle: string }> = {
    home: { title: 'Beranda', subtitle: 'Ringkasan workspace dan perhatian akan hadir di sini.' },
    chat: { title: 'Workspace', subtitle: 'Pilih atau mulai orchestrator untuk memulai.' },
    worker: { title: 'Worker', subtitle: 'Terminal worker akan tampil di sini.' },
    flow: { title: 'Workflow', subtitle: 'Board task per project akan hadir di sini.' },
    notif: { title: 'Notifikasi', subtitle: 'Peringatan dan permintaan izin akan hadir di sini.' },
    skills: { title: 'Skills', subtitle: 'Pengelolaan skill lokal tiap agent akan hadir di sini.' },
    agents: { title: 'Agent', subtitle: 'Status deteksi CLI resmi akan hadir di sini.' },
    settings: { title: 'Pengaturan', subtitle: 'Preferensi terminal, lampiran, dan core.' }
  };

  let newOrchOpen = $state(false);
  let addProjectOpen = $state(false);
  let searchHint = $state('');

  const activeMeta = $derived(pageMeta[coreStore.page]);
  const workPage = $derived(coreStore.page === 'chat' || coreStore.page === 'worker');
  const showSidebar = $derived(coreStore.page === 'home' || workPage);
  const sidebarRows = $derived(
    buildSidebarRows(coreStore.model, coreStore.activeProject?.id ?? null, coreStore.folded, {
      page: coreStore.page,
      orchId: coreStore.activeOrchId,
      workerId: coreStore.activeWorkerId
    })
  );
  const tabViews = $derived(
    buildTabViews(coreStore.openTabs, coreStore.activeTab, coreStore.model)
  );
  const activeWorkerTask = $derived(
    coreStore.activeWorker?.task_id != null
      ? coreStore.model.tasks.find((t) => t.id === coreStore.activeWorker?.task_id)
      : undefined
  );
  const activeWorkerPane = $derived(
    coreStore.activeWorker?.pane_id != null
      ? coreStore.model.panes.find((p) => p.id === coreStore.activeWorker?.pane_id)
      : undefined
  );

  function handleOpenRow(row: SidebarRow) {
    if (row.kind === 'orch') coreStore.openOrchestrator(row.id);
    else coreStore.openWorker(row.id);
  }

  function handlePickTab(ref: TabRef) {
    if (ref.kind === 'orch') coreStore.openOrchestrator(ref.id);
    else coreStore.openWorker(ref.id);
  }

  function handleSearchTrigger() {
    searchHint = 'Panel "Lompat ke" (Ctrl K) akan hadir di tiket 2.8.';
  }

  onMount(() => {
    void coreStore.init();
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        handleSearchTrigger();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      coreStore.destroy();
    };
  });
</script>

<div class="shell">
  <div class="workspace-row">
    <RailNav
      activePage={coreStore.page}
      hasAlert={coreStore.hasAlert}
      onSelect={(next) => coreStore.setPage(next)}
    />

    {#if showSidebar && coreStore.sideMini}
      <SidebarMini
        rows={sidebarRows.mini}
        canCreateOrch={Boolean(coreStore.activeProject)}
        onExpand={() => coreStore.toggleSidebar()}
        onOpenSearch={handleSearchTrigger}
        onOpenNewOrch={() => (newOrchOpen = true)}
        onOpenRow={handleOpenRow}
      />
    {:else if showSidebar}
      <Sidebar
        projects={coreStore.model.projects}
        activeProject={coreStore.activeProject}
        rows={sidebarRows.full}
        onCollapse={() => coreStore.toggleSidebar()}
        onOpenSearch={handleSearchTrigger}
        onOpenAddProject={() => (addProjectOpen = true)}
        onSelectProject={(id) => coreStore.selectProject(id)}
        onOpenNewOrch={() => (newOrchOpen = true)}
        onToggleFold={(id) => coreStore.toggleFoldOrch(id)}
        onOpenRow={handleOpenRow}
      />
    {/if}

    <main class="center" aria-label={activeMeta.title}>
      {#if workPage}
        <TabBar
          tabs={tabViews}
          showTermToggle={coreStore.page === 'chat'}
          showOrchTerm={coreStore.showOrchTerm}
          canNewTab={Boolean(coreStore.activeProject)}
          onPick={handlePickTab}
          onClose={(ref) => coreStore.closeTab(ref)}
          onNewTab={() => (newOrchOpen = true)}
          onToggleTerm={() => coreStore.toggleOrchTerm()}
        />
      {/if}

      {#if coreStore.page === 'worker' && coreStore.activeWorker}
        <WorkerView
          worker={coreStore.activeWorker}
          task={activeWorkerTask}
          pane={activeWorkerPane}
          paneState={coreStore.activeWorker.pane_id != null
            ? coreStore.model.paneStates[coreStore.activeWorker.pane_id]
            : undefined}
          rendererPref={coreStore.rendererPref}
        />
      {:else if coreStore.page === 'chat' && coreStore.showOrchTerm && coreStore.activeOrch}
        <OrchTerminalView
          orch={coreStore.activeOrch}
          rendererPref={coreStore.rendererPref}
          onStartPane={(id) => coreStore.startOrchPane(id)}
        />
      {:else}
        <div class="empty-page">
          <h1>{activeMeta.title}</h1>
          <p class="subtitle">{activeMeta.subtitle}</p>
          {#if searchHint}
            <p class="hint" role="status">{searchHint}</p>
          {/if}
          {#if coreStore.model.error}
            <p class="error" role="status">{coreStore.model.error}</p>
          {/if}
        </div>
      {/if}
    </main>

    {#if workPage}
      <RightPanel projectName={coreStore.activeProject?.name ?? null} />
    {/if}
  </div>

  <StatusBar
    connection={coreStore.model.connection}
    status={coreStore.model.status}
    envChanged={coreStore.model.envChanged}
    restarted={coreStore.model.restarted}
    summaryText={coreStore.summary.text}
    onRestart={() => void coreStore.restartCore()}
    onReconnect={() => void coreStore.connectAndSync()}
  />

  <NewOrchDialog
    open={newOrchOpen}
    project={coreStore.activeProject}
    orchestrators={coreStore.model.orchestrators}
    agents={coreStore.model.agents}
    onClose={() => (newOrchOpen = false)}
    onCreate={(projectId, agent, title) => coreStore.createOrchestrator(projectId, agent, title)}
  />

  <AddProjectDialog
    open={addProjectOpen}
    onClose={() => (addProjectOpen = false)}
    onAdd={(path, name) => coreStore.addProject(path, name)}
  />
</div>

<style>
  .shell {
    height: 100vh;
    display: flex;
    flex-direction: column;
    background: var(--bg);
    color: var(--text);
  }
  .workspace-row {
    flex: 1;
    min-height: 0;
    display: flex;
  }
  .center {
    flex: 1;
    min-width: 0;
    min-height: 0;
    display: flex;
    flex-direction: column;
    overflow: auto;
  }
  .empty-page {
    max-width: var(--col-read-max);
    padding: 36px 24px;
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }
  h1 {
    margin: 0;
    font-size: 28px;
    font-weight: 600;
    letter-spacing: -0.025em;
  }
  .subtitle {
    margin: 0;
    color: var(--muted);
  }
  .hint {
    margin: var(--space-2) 0 0;
    color: var(--muted);
    font-family: var(--font-mono);
    font-size: 12px;
  }
  .error {
    margin: var(--space-2) 0 0;
    color: var(--red);
    font-family: var(--font-mono);
    font-size: 12px;
  }
</style>
