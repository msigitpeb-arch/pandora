<script lang="ts">
  import type { AgentInfo, Orchestrator, ProjectInfo } from '$lib/stores/coreLogic';
  import {
    AGENT_DISPLAY_NAMES,
    nextOrchNumber,
    slugifyBranchPreview
  } from '$lib/stores/sidebarLogic';

  interface Props {
    open: boolean;
    project: ProjectInfo | null;
    orchestrators: Orchestrator[];
    agents: AgentInfo[];
    onClose: () => void;
    onCreate: (projectId: number, agent: string, title: string) => Promise<unknown>;
  }

  let { open, project, orchestrators, agents, onClose, onCreate }: Props = $props();
  let dialogEl: HTMLDialogElement | undefined = $state();
  let title = $state('');
  let selectedAgent = $state('claude');
  let busy = $state(false);
  let error = $state('');

  const agentOptions = $derived(
    agents.length > 0
      ? agents.map((a) => ({ id: a.id, label: a.name }))
      : Object.entries(AGENT_DISPLAY_NAMES).map(([id, label]) => ({ id, label }))
  );

  const branchPreview = $derived(
    project
      ? `${slugifyBranchPreview(title, nextOrchNumber(orchestrators, project.id))} dari ${project.branch}`
      : '-'
  );

  $effect(() => {
    if (!dialogEl) return;
    if (open && !dialogEl.open) {
      title = '';
      selectedAgent = 'claude';
      error = '';
      dialogEl.showModal();
    } else if (!open && dialogEl.open) {
      dialogEl.close();
    }
  });

  function onBackdrop(e: MouseEvent) {
    if (e.target !== dialogEl || !dialogEl) return;
    const r = dialogEl.getBoundingClientRect();
    if (e.clientY < r.top || e.clientY > r.bottom || e.clientX < r.left || e.clientX > r.right) {
      onClose();
    }
  }

  async function submit(e: SubmitEvent) {
    e.preventDefault();
    if (!project) return;
    const clean = title.trim();
    if (!clean) {
      error = 'Judul orchestrator wajib diisi.';
      return;
    }
    busy = true;
    error = '';
    try {
      await onCreate(project.id, selectedAgent, clean);
      onClose();
    } catch (err) {
      error = err instanceof Error ? err.message : String(err);
    } finally {
      busy = false;
    }
  }
</script>

<dialog
  bind:this={dialogEl}
  class="pandora-modal"
  closedby="any"
  aria-labelledby="pandora-new-orch-title"
  onclose={onClose}
  onclick={onBackdrop}
>
  <form class="pandora-form" onsubmit={submit}>
    <div class="pandora-modal-head">
      <h2 id="pandora-new-orch-title">Orchestrator baru di {project?.name ?? 'Project'}</h2>
      <button type="button" class="pandora-modal-close" aria-label="Tutup dialog" onclick={onClose}>
        ×
      </button>
    </div>
    <p class="pandora-modal-desc">
      Tiap orchestrator dapat worktree dan branch sendiri, jadi tidak saling menimpa file.
      Worker-nya ikut bekerja di worktree itu. Merge ke main tetap keputusanmu.
    </p>

    <div class="pandora-field">
      <label for="new-orch-title">Judul fitur</label>
      <input
        id="new-orch-title"
        bind:value={title}
        placeholder="Mis. Fitur scraping"
        autocomplete="off"
      />
    </div>

    <div class="pandora-field">
      <span class="pandora-label">Agent</span>
      <div class="pills" role="group" aria-label="Pilih agent">
        {#each agentOptions as opt (opt.id)}
          <button
            type="button"
            class="pill"
            class:selected={selectedAgent === opt.id}
            aria-pressed={selectedAgent === opt.id}
            onclick={() => (selectedAgent = opt.id)}
          >
            {opt.label}
          </button>
        {/each}
      </div>
    </div>

    <div class="meta-row border-top">
      <span class="meta-key">Worktree</span>
      <span class="meta-mono">{branchPreview}</span>
    </div>
    <div class="meta-row">
      <span class="meta-key">Login</span>
      <span>Dikelola CLI</span>
    </div>

    {#if error}
      <p class="pandora-err" role="alert">{error}</p>
    {/if}

    <div class="pandora-modal-actions">
      <button type="button" class="pandora-btn-sec" onclick={onClose}>Batal</button>
      <button type="submit" class="pandora-btn-pri" disabled={busy || !project}>
        {busy ? 'Membuat...' : 'Buat orchestrator'}
      </button>
    </div>
  </form>
</dialog>

<style>
  .pills {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  .pill {
    height: 30px;
    padding: 0 12px;
    border: 1px solid var(--line-strong);
    border-radius: var(--radius-pill);
    background: transparent;
    color: var(--muted);
    font-size: 12.5px;
    font-family: inherit;
  }
  .pill.selected {
    background: var(--accent);
    color: var(--accent-ink);
    border-color: var(--accent);
  }
  .meta-row {
    display: flex;
    justify-content: space-between;
    gap: 12px;
    font-size: 13px;
  }
  .meta-row.border-top {
    border-top: 1px solid var(--line);
    padding-top: 12px;
  }
  .meta-key {
    color: var(--muted);
  }
  .meta-mono {
    font-family: var(--font-mono);
    font-size: 12.5px;
  }
</style>
