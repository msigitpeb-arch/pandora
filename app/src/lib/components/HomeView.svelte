<script lang="ts">
  import HomeLists from '$lib/components/HomeLists.svelte';
  import { coreStore } from '$lib/stores/core.svelte';
  import {
    buildActiveWorkspaces,
    buildAttentionItems,
    type ActiveWorkspaceRow,
    type AttentionRow
  } from '$lib/stores/homeLogic';

  let {
    onOpenNewOrch,
    onOpenAddProject
  }: {
    onOpenNewOrch: () => void;
    onOpenAddProject: () => void;
  } = $props();

  const hasProjects = $derived(coreStore.model.projects.length > 0);
  const workspaces = $derived(buildActiveWorkspaces(coreStore.model));
  const attention = $derived(buildAttentionItems(coreStore.model));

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
      {hasProjects ? 'Pilih workspace atau buat yang baru.' : 'Tambahkan project untuk mulai.'}
    </p>

    <div class="cta">
      <button type="button" class="btn-sec" onclick={onOpenAddProject}>
        <svg
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="1.75"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <path d="M12 10v6"></path>
          <path d="M9 13h6"></path>
          <path
            d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"
          ></path>
        </svg>
        <span>Tambah project</span>
      </button>
      <button type="button" class="btn-sec" onclick={onOpenNewOrch}>
        <svg
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="1.75"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <line x1="6" y1="3" x2="6" y2="15"></line>
          <circle cx="18" cy="6" r="3"></circle>
          <circle cx="6" cy="18" r="3"></circle>
          <path d="M18 9a9 9 0 0 1-9 9"></path>
        </svg>
        <span>Buat workspace</span>
      </button>
    </div>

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
