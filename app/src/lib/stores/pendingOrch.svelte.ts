import { coreStore } from './core.svelte';
import {
  advancePendingStep,
  createPendingSteps,
  failPendingStep,
  type ChecklistStepId,
  type PendingOrchEntry,
  type PendingOrchInput
} from './pendingOrchLogic';
import { sessionStore } from './session.svelte';
import { openTabInList, replaceTabInList, type PendingTabMeta } from './tabLogic';

class PendingOrchStore {
  entries = $state<PendingOrchEntry[]>([]);
  activePendingId = $state<number | null>(null);
  private nextId = 1;

  constructor() {
    coreStore.onOpenPending = (id) => this.openPending(id);
  }

  get tabMetaById(): Record<number, PendingTabMeta> {
    const out: Record<number, PendingTabMeta> = {};
    for (const entry of this.entries) {
      out[entry.id] = {
        label: entry.input.title || 'Workspace baru',
        agent: entry.input.agent,
        working: !entry.error
      };
    }
    return out;
  }

  byId(id: number | null): PendingOrchEntry | null {
    if (id == null) return null;
    return this.entries.find((e) => e.id === id) ?? null;
  }

  openPending(id: number) {
    this.activePendingId = id;
    coreStore.activeWorkerId = null;
    coreStore.openTabs = openTabInList(coreStore.openTabs, { kind: 'pending', id });
    coreStore.page = 'pending';
  }

  replacePendingTab(pendingId: number, orchId: number) {
    coreStore.openTabs = replaceTabInList(
      coreStore.openTabs,
      { kind: 'pending', id: pendingId },
      { kind: 'orch', id: orchId }
    );
    if (coreStore.page === 'pending' && this.activePendingId === pendingId) {
      this.activePendingId = null;
      coreStore.openOrchestrator(orchId);
    }
  }

  startPending(input: PendingOrchInput): number {
    const id = this.nextId++;
    const openIn = input.opts.openIn ?? 'terminal';
    const entry: PendingOrchEntry = {
      id,
      input,
      steps: createPendingSteps(openIn, Date.now()),
      error: null,
      orchId: null
    };
    this.entries = [...this.entries, entry];
    this.openPending(id);
    void this.executePending(id);
    return id;
  }

  retryPending(id: number) {
    const entry = this.byId(id);
    if (!entry) return;
    const openIn = entry.input.opts.openIn ?? 'terminal';
    this.updateEntry(id, (e) => ({
      ...e,
      steps: createPendingSteps(openIn, Date.now()),
      error: null
    }));
    void this.executePending(id);
  }

  closePending(id: number) {
    const wasActive = coreStore.page === 'pending' && this.activePendingId === id;
    if (this.activePendingId === id) this.activePendingId = null;
    this.entries = this.entries.filter((e) => e.id !== id);
    coreStore.closeTab({ kind: 'pending', id }, wasActive ? { kind: 'pending', id } : undefined);
  }

  private updateEntry(id: number, fn: (e: PendingOrchEntry) => PendingOrchEntry) {
    this.entries = this.entries.map((e) => (e.id === id ? fn(e) : e));
  }

  private advance(id: number, completedId: ChecklistStepId) {
    this.updateEntry(id, (e) => ({
      ...e,
      steps: advancePendingStep(e.steps, completedId, Date.now())
    }));
  }

  private fail(id: number, message: string) {
    this.updateEntry(id, (e) => ({
      ...e,
      steps: failPendingStep(e.steps, Date.now()),
      error: message
    }));
  }

  private async executePending(id: number) {
    const entry = this.byId(id);
    if (!entry) return;
    const { projectId, agent, title, opts } = entry.input;
    try {
      const orch = await coreStore.createOrchestrator(projectId, agent, title, opts, {
        skipOpen: true,
        onSent: () => this.advance(id, 'prepare'),
        onCreated: () => this.advance(id, 'worktree')
      });
      if ((opts.openIn ?? 'terminal') === 'chat') {
        await sessionStore.load(orch.id).catch(() => {});
      }
      this.advance(id, 'open');
      this.entries = this.entries.filter((e) => e.id !== id);
      this.replacePendingTab(id, orch.id);
    } catch (err) {
      this.fail(id, err instanceof Error ? err.message : String(err));
    }
  }
}

export const pendingOrchStore = new PendingOrchStore();
