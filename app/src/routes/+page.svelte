<script lang="ts">
  import { onMount } from 'svelte';
  import AddProjectDialog from '$lib/components/AddProjectDialog.svelte';
  import AgentsView from '$lib/components/AgentsView.svelte';
  import HomeView from '$lib/components/HomeView.svelte';
  import JumpPalette from '$lib/components/JumpPalette.svelte';
  import NewOrchDialog from '$lib/components/NewOrchDialog.svelte';
  import NotifView from '$lib/components/NotifView.svelte';
  import RailNav from '$lib/components/RailNav.svelte';
  import RightPanel from '$lib/components/RightPanel.svelte';
  import SettingsView from '$lib/components/SettingsView.svelte';
  import Sidebar from '$lib/components/Sidebar.svelte';
  import SidebarMini from '$lib/components/SidebarMini.svelte';
  import SkillsView from '$lib/components/SkillsView.svelte';
  import StatusBar from '$lib/components/StatusBar.svelte';
  import WorkflowView from '$lib/components/WorkflowView.svelte';
  import WorkspaceMain from '$lib/components/WorkspaceMain.svelte';
  import { chatStore } from '$lib/stores/chat.svelte';
  import { coreStore } from '$lib/stores/core.svelte';
  import type { PageId } from '$lib/stores/coreLogic';
  import { sessionStore } from '$lib/stores/session.svelte';
  import { buildSidebarRows, type SidebarRow } from '$lib/stores/sidebarLogic';

  const pageMeta: Record<PageId, { title: string; subtitle: string }> = {
    home: { title: 'Beranda', subtitle: 'Ringkasan workspace dan perhatian akan hadir di sini.' },
    chat: { title: 'Workspace', subtitle: 'Pilih atau mulai orchestrator untuk memulai.' },
    worker: { title: 'Worker', subtitle: 'Terminal worker akan tampil di sini.' },
    shell: { title: 'Terminal shell', subtitle: 'Terminal shell di worktree aktif.' },
    flow: { title: 'Workflow', subtitle: 'Board task per project akan hadir di sini.' },
    notif: { title: 'Notifikasi', subtitle: 'Peringatan dan permintaan izin akan hadir di sini.' },
    skills: { title: 'Skills', subtitle: 'Pengelolaan skill lokal tiap agent akan hadir di sini.' },
    agents: { title: 'Agent', subtitle: 'Status deteksi CLI resmi akan hadir di sini.' },
    settings: { title: 'Pengaturan', subtitle: 'Preferensi terminal, lampiran, dan core.' }
  };

  let newOrchOpen = $state(false);
  let addProjectOpen = $state(false);
  let paletteOpen = $state(false);
  let rightTab = $state<'files' | 'changes' | 'tasks'>('files');

  const activeMeta = $derived(pageMeta[coreStore.page]);
  const workPage = $derived(
    coreStore.page === 'chat' || coreStore.page === 'worker' || coreStore.page === 'shell'
  );
  const showSidebar = $derived(coreStore.page === 'home' || workPage);
  const sidebarRows = $derived(
    buildSidebarRows(
      coreStore.model,
      coreStore.activeProject?.id ?? null,
      coreStore.folded,
      {
        page: coreStore.page,
        orchId: coreStore.activeOrchId,
        workerId: coreStore.activeWorkerId
      },
      undefined,
      sessionStore.stateByOrch
    )
  );

  $effect(() => {
    const orch = coreStore.activeOrch;
    if (orch) void chatStore.loadOrchestrator(orch);
  });

  function handleOpenRow(row: SidebarRow) {
    if (row.kind === 'orch') coreStore.openOrchestrator(row.id);
    else coreStore.openWorker(row.id);
  }

  function handleSearchTrigger() {
    paletteOpen = !paletteOpen;
  }

  onMount(() => {
    void coreStore.init();
    chatStore.init();
    sessionStore.init();
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        handleSearchTrigger();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      sessionStore.destroy();
      chatStore.destroy();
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
        canCreateOrch={true}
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
        <WorkspaceMain
          onOpenNewOrch={() => (newOrchOpen = true)}
          onOpenDiff={() => (rightTab = 'changes')}
        />
      {:else if coreStore.page === 'home'}
        <HomeView
          onOpenNewOrch={() => (newOrchOpen = true)}
          onOpenAddProject={() => (addProjectOpen = true)}
        />
      {:else if coreStore.page === 'flow'}
        <WorkflowView />
      {:else if coreStore.page === 'notif'}
        <NotifView />
      {:else if coreStore.page === 'skills'}
        <SkillsView />
      {:else if coreStore.page === 'agents'}
        <AgentsView />
      {:else if coreStore.page === 'settings'}
        <SettingsView />
      {:else}
        <div class="empty-page">
          <h1>{activeMeta.title}</h1>
          <p class="subtitle">{activeMeta.subtitle}</p>
          {#if coreStore.model.error}
            <p class="error" role="status">{coreStore.model.error}</p>
          {/if}
        </div>
      {/if}
    </main>

    {#if workPage}
      <RightPanel
        bind:tab={rightTab}
        projectName={coreStore.activeProject?.name ?? null}
        activeOrch={coreStore.activeOrch}
        tasks={coreStore.model.tasks}
        workers={coreStore.model.workers}
        onOpenTask={(t) => {
          if (t.workerId != null) coreStore.openWorker(t.workerId);
          else coreStore.setPage('flow');
        }}
      />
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
    projects={coreStore.model.projects}
    orchestrators={coreStore.model.orchestrators}
    agents={coreStore.model.agents}
    onClose={() => (newOrchOpen = false)}
    onAddProject={(path, name) => coreStore.addProject(path, name)}
    onCreate={(projectId, agent, title, base) =>
      coreStore.createOrchestrator(projectId, agent, title, base)}
  />

  <AddProjectDialog
    open={addProjectOpen}
    onClose={() => (addProjectOpen = false)}
    onAdd={(path, name) => coreStore.addProject(path, name)}
  />

  <JumpPalette open={paletteOpen} onClose={() => (paletteOpen = false)} />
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
    position: relative;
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
  .error {
    margin: var(--space-2) 0 0;
    color: var(--red);
    font-family: var(--font-mono);
    font-size: 12px;
  }
</style>
