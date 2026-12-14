<script lang="ts">
  import { FolderPlus, GitBranchPlus } from '@lucide/svelte';
  import HomeLists from '$lib/components/HomeLists.svelte';
  import HomePreflightCard from '$lib/components/HomePreflightCard.svelte';
  import { coreStore } from '$lib/stores/core.svelte';
  import {
    buildActiveWorkspaces,
    buildAttentionItems,
    findMissingDefaultAgent,
    type ActiveWorkspaceRow,
    type AttentionRow
  } from '$lib/stores/homeLogic';

  const PREFLIGHT_DISMISS_KEY = 'pandora.preflight.dismissed';

  let {
    onOpenNewOrch,
    onOpenAddProject
  }: {
    onOpenNewOrch: () => void;
    onOpenAddProject: () => void;
  } = $props();

  let preflightDismissed = $state(
    typeof window !== 'undefined' && window.localStorage.getItem(PREFLIGHT_DISMISS_KEY) === '1'
  );

  const hasProjects = $derived(coreStore.model.projects.length > 0);
  const workspaces = $derived(buildActiveWorkspaces(coreStore.model));
  const attention = $derived(buildAttentionItems(coreStore.model));
  const missingAgent = $derived(
    findMissingDefaultAgent(coreStore.model.agents, coreStore.defaultAgent)
  );
  const showPreflight = $derived(!preflightDismissed && missingAgent !== null);

  function dismissPreflight() {
    preflightDismissed = true;
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(PREFLIGHT_DISMISS_KEY, '1');
    }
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

<div class="home" class:empty-only={!hasProjects}>
  <section class="hero">
    <div class="logo-box" aria-hidden="true">P</div>
    <h1>Pandora</h1>
    <p class="lead">
      {hasProjects ? 'Pilih workspace di sidebar untuk mulai.' : 'Tambahkan project untuk mulai.'}
    </p>

    <div class="cta">
      <button type="button" class="btn-sec" onclick={onOpenAddProject}>
        <FolderPlus size={16} strokeWidth={1.75} aria-hidden="true" />
        <span>Tambah project</span>
      </button>
      <button type="button" class="btn-sec" onclick={onOpenNewOrch}>
        <GitBranchPlus size={16} strokeWidth={1.75} aria-hidden="true" />
        <span>Buat workspace</span>
      </button>
    </div>

    {#if showPreflight && missingAgent}
      <HomePreflightCard agentName={missingAgent.name} onDismiss={dismissPreflight} />
    {/if}

    <ul class="shortcuts" aria-label="Pintasan keyboard">
      <li>
        <span>Buat workspace</span>
        <kbd>Ctrl + N</kbd>
      </li>
      <li>
        <span>Pindah workspace</span>
        <kbd>Ctrl + Shift + ↑/↓</kbd>
      </li>
    </ul>
  </section>

  {#if hasProjects}
    <HomeLists
      {workspaces}
      {attention}
      onOpenWorkspace={openWorkspaceRow}
      onOpenAttention={openAttention}
    />
  {/if}
</div>

<style>
  .home {
    height: 100%;
    overflow: auto;
    background: var(--bg);
  }

  .home.empty-only {
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .hero {
    max-width: 512px;
    width: 100%;
    margin: 0 auto;
    display: flex;
    flex-direction: column;
    align-items: center;
    text-align: center;
    padding: 48px 24px 32px;
  }

  .logo-box {
    width: 76px;
    height: 76px;
    border-radius: 14px;
    background: var(--brand-orange);
    color: var(--accent-ink);
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 36px;
    font-weight: 700;
    user-select: none;
  }

  h1 {
    margin: 18px 0 0;
    font-size: 32px;
    font-weight: 700;
    color: var(--text);
    letter-spacing: -0.02em;
  }

  .lead {
    margin: 8px 0 0;
    color: var(--muted);
    font-size: 14px;
  }

  .cta {
    margin-top: 22px;
    display: flex;
    gap: 10px;
    flex-wrap: wrap;
    justify-content: center;
  }

  .btn-sec {
    height: 32px;
    padding: 0 14px;
    border-radius: var(--radius-sm);
    background: var(--field);
    border: 1px solid var(--line-strong);
    color: var(--text);
    font-size: 13px;
    font-weight: 500;
    display: inline-flex;
    align-items: center;
    gap: 8px;
    transition: background 100ms;
  }

  .btn-sec:hover {
    background: var(--hover);
  }

  .shortcuts {
    list-style: none;
    margin: 28px 0 0;
    padding: 0;
    width: min(320px, 100%);
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .shortcuts li {
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: 13px;
    color: var(--muted);
  }

  .shortcuts kbd {
    font-family: var(--font-mono);
    font-size: 11.5px;
    color: var(--text);
    background: var(--field);
    border: 1px solid var(--line-strong);
    border-radius: var(--radius-sm);
    padding: 2px 7px;
  }
</style>
