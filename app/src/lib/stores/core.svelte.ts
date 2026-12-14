import * as ipc from '$lib/ipc/client';
import type { DiscoveredWorktreeGroup } from '$lib/ipc/types';
import type { RendererPreference } from '$lib/terminal/renderer';
import * as logic from './coreLogic';
import { closeTabInList, openTabInList, type TabRef } from './tabLogic';
import { notifyOsIfBlurred } from './homeLogic';
import * as prefs from './corePrefs';
import * as actions from './coreActions';
import {
  persistSidebarLayout,
  syncAgentPrefs,
  syncBypassSettings,
  syncSidebarLayout,
  updateAgentChatAck,
  updateAgentOpenIn
} from './coreAgentActions';
import {
  handleProjectChangedEvent,
  loadDiscoveredForProject,
  runProjectAdd,
  runProjectRemove,
  updateShowDiscovered
} from './coreProjectActions';
import type { ShowDiscoveredSetting } from './discoveredWorktreesLogic';
import { sessionStore } from './session.svelte';

class CoreStore {
  model = $state<logic.CoreModel>(logic.createInitialCoreModel());
  page = $state<logic.PageId>('home');
  activeProjectId = $state<number | null>(null);
  activeOrchId = $state<number | null>(null);
  activeWorkerId = $state<number | null>(null);
  activeShellPaneId = $state<number | null>(null);
  onOpenPending: ((id: number) => void) | null = null;
  shellOrchByPane = $state<Record<number, number>>({});
  openTabs = $state<TabRef[]>([]);
  showOrchTerm = $state(false);
  rendererPref = $state<RendererPreference>('auto');
  sideMini = $state(false);
  folded = $state<Record<number, boolean>>({});
  bypassByAgent = $state<Record<string, boolean>>({});
  openInByAgent = $state<Record<string, 'chat' | 'terminal'>>({});
  defaultAgent = $state<string | null>(null);
  discoveredByProject = $state<Record<number, DiscoveredWorktreeGroup[]>>({});
  showDiscoveredByProject = $state<Record<number, ShowDiscoveredSetting>>({});
  private unlisten: (() => void) | null = null;
  private initialized = false;

  get summary() {
    return logic.computeWorkerSummary(this.model, sessionStore.stateByOrch);
  }

  get hasAlert() {
    return logic.hasUnreadAlerts(this.model);
  }

  get activeProject() {
    return (
      this.model.projects.find((p) => p.id === this.activeProjectId) ??
      this.model.projects[0] ??
      null
    );
  }

  get activeOrch() {
    return this.model.orchestrators.find((o) => o.id === this.activeOrchId) ?? null;
  }

  get activeWorker() {
    return this.model.workers.find((w) => w.id === this.activeWorkerId) ?? null;
  }

  get activeTab(): TabRef | null {
    if (this.page === 'shell' && this.activeShellPaneId != null) {
      return { kind: 'shell', id: this.activeShellPaneId };
    }
    if (this.page === 'worker' && this.activeWorkerId != null) {
      return { kind: 'worker', id: this.activeWorkerId };
    }
    if (this.page === 'chat' && this.activeOrchId != null) {
      return { kind: 'orch', id: this.activeOrchId };
    }
    return null;
  }

  setPage(next: logic.PageId) {
    this.page = next;
    if (next === 'chat' && this.activeOrchId != null) {
      this.openTabs = openTabInList(this.openTabs, { kind: 'orch', id: this.activeOrchId });
    }
  }

  selectProject(projectId: number) {
    this.activeProjectId = projectId;
    const firstOrch = this.model.orchestrators.find((o) => o.project_id === projectId);
    this.activeOrchId = firstOrch?.id ?? null;
    this.activeWorkerId = null;
    void this.saveSidebarLayout();
    void this.loadProjectDiscovered(projectId);
  }

  openOrchestrator(orchId: number) {
    const orch = this.model.orchestrators.find((o) => o.id === orchId);
    if (orch) this.activeProjectId = orch.project_id;
    this.activeOrchId = orchId;
    this.activeWorkerId = null;
    this.openTabs = openTabInList(this.openTabs, { kind: 'orch', id: orchId });
    this.page = 'chat';
  }

  openWorker(workerId: number) {
    const w = this.model.workers.find((x) => x.id === workerId);
    if (w) {
      this.activeOrchId = w.orchestrator_id;
      const orch = this.model.orchestrators.find((o) => o.id === w.orchestrator_id);
      if (orch) this.activeProjectId = orch.project_id;
    }
    this.activeWorkerId = workerId;
    this.openTabs = openTabInList(this.openTabs, { kind: 'worker', id: workerId });
    this.page = 'worker';
  }

  openShell(paneId: number) {
    this.activeShellPaneId = paneId;
    this.activeWorkerId = null;
    this.openTabs = openTabInList(this.openTabs, { kind: 'shell', id: paneId });
    this.page = 'shell';
  }

  closeTab(ref: TabRef, activeOverride?: TabRef | null) {
    const active = activeOverride !== undefined ? activeOverride : this.activeTab;
    const res = closeTabInList(this.openTabs, ref, active);
    this.openTabs = res.tabs;
    if (ref.kind === 'shell') {
      const { [ref.id]: _, ...rest } = this.shellOrchByPane;
      this.shellOrchByPane = rest;
      void actions.killPane(ref.id).catch(() => {});
    }
    const next = res.nextActive;
    if (next?.kind === 'orch') this.openOrchestrator(next.id);
    else if (next?.kind === 'worker') this.openWorker(next.id);
    else if (next?.kind === 'pending') this.onOpenPending?.(next.id);
    else if (next) this.openShell(next.id);
    else if (this.activeOrchId != null) this.openOrchestrator(this.activeOrchId);
    else this.page = 'home';
  }

  toggleOrchTerm() {
    this.showOrchTerm = !this.showOrchTerm;
  }

  setRendererPref(pref: RendererPreference) {
    this.rendererPref = pref;
  }

  toggleSidebar() {
    this.sideMini = !this.sideMini;
    void this.saveSidebarLayout();
  }

  toggleFoldOrch(orchId: number) {
    this.folded = { ...this.folded, [orchId]: !this.folded[orchId] };
    void this.saveSidebarLayout();
  }

  async init() {
    if (this.initialized) return;
    this.initialized = true;
    if (!ipc.hasTauriRuntime()) {
      this.model = { ...this.model, connection: 'disconnected', error: 'Mode pratinjau browser' };
      return;
    }
    this.unlisten = await ipc.subscribeCoreEvents((ev) => this.handleEvent(ev));
    await this.connectAndSync();
  }

  destroy() {
    this.unlisten?.();
    this.unlisten = null;
    this.initialized = false;
  }

  private async runConnection(fn: () => Promise<ipc.CoreStatus>, extra?: Partial<logic.CoreModel>) {
    try {
      const status = await fn();
      this.model = { ...this.model, connection: 'connected', status, error: '', ...extra };
      await this.refreshSnapshot();
    } catch (err) {
      this.model = {
        ...this.model,
        connection: 'disconnected',
        error: err instanceof Error ? err.message : String(err)
      };
    }
  }

  async connectAndSync() {
    this.model = { ...this.model, connection: 'connecting', error: '' };
    await this.runConnection(() => ipc.coreConnect());
    if (this.model.connection !== 'connected') return;
    await Promise.all([
      this.loadSidebarLayout(),
      this.loadRendererSetting(),
      this.loadAgentPrefs()
    ]);
  }

  async refreshSnapshot() {
    const snap = await actions.fetchSnapshot();
    this.model = { ...this.model, ...snap };
    if (this.activeProjectId == null && snap.projects.length > 0) {
      this.activeProjectId = snap.projects[0].id;
    }
    if (this.activeProjectId != null) {
      void this.loadProjectDiscovered(this.activeProjectId);
    }
    if (this.activeOrchId == null && snap.orchestrators.length > 0) {
      const match = snap.orchestrators.find((o) => o.project_id === this.activeProjectId);
      this.activeOrchId = (match ?? snap.orchestrators[0]).id;
      this.openTabs = openTabInList(this.openTabs, { kind: 'orch', id: this.activeOrchId });
    }
  }

  async loadRendererSetting() {
    const pref = await prefs.loadRendererSetting();
    if (pref) this.rendererPref = pref;
  }

  loadBypassSettings = () => syncBypassSettings(this);

  async setAgentBypass(agentId: string, enabled: boolean) {
    this.bypassByAgent = { ...this.bypassByAgent, [agentId]: enabled };
    await prefs.setAgentBypass(agentId, enabled);
  }

  loadAgentPrefs = () => syncAgentPrefs(this);

  setAgentOpenIn = (agentId: string, mode: 'chat' | 'terminal') =>
    updateAgentOpenIn(this, agentId, mode);

  setAgentChatAck = (agentId: string, enabled: boolean) =>
    updateAgentChatAck(this, agentId, enabled);

  async setDefaultAgent(agentId: string) {
    this.defaultAgent = agentId || null;
    await prefs.setDefaultAgent(agentId);
  }

  loadSidebarLayout = () => syncSidebarLayout(this);

  saveSidebarLayout = () => persistSidebarLayout(this);

  addProject = (path: string, name?: string) =>
    runProjectAdd(this, () => actions.addProject(path, name));

  cloneProject = (url: string, parentDir: string, name?: string) =>
    runProjectAdd(this, () => actions.cloneProject(url, parentDir, name));

  createProject = (parentDir: string, name: string) =>
    runProjectAdd(this, () => actions.createProject(parentDir, name));

  removeProject = (projectId: number) => runProjectRemove(this, projectId);

  loadProjectDiscovered = (projectId: number, force = false) =>
    loadDiscoveredForProject(this, projectId, force);

  setShowDiscovered = (projectId: number, value: 'hidden' | 'shown') =>
    updateShowDiscovered(this, projectId, value);

  async createOrchestrator(
    projectId: number,
    agent: string,
    title: string,
    opts: actions.CreateOrchOptions = {},
    hooks: { onSent?: () => void; onCreated?: () => void; skipOpen?: boolean } = {}
  ): Promise<logic.Orchestrator> {
    const installed = Boolean(this.model.agents.find((a) => a.id === agent)?.installed);
    const orch = await actions.createOrchestrator(projectId, agent, title, installed, opts, hooks);
    await this.refreshSnapshot();
    if (!hooks.skipOpen) this.openOrchestrator(orch.id);
    return orch;
  }

  startOrchPane = (orchId: number) =>
    actions.startOrchPane(orchId).then(() => this.refreshSnapshot());

  async spawnShellTab() {
    const orch = this.activeOrch;
    if (!orch) return;
    const paneId = await actions.spawnShellPane(orch.id);
    this.shellOrchByPane = { ...this.shellOrchByPane, [paneId]: orch.number };
    this.openShell(paneId);
    await this.refreshSnapshot();
  }

  async createTask(orchestratorId: number, title: string, spec: string, agent: string | null) {
    const task = await actions.createTask(orchestratorId, title, spec, agent);
    await this.refreshSnapshot();
    return task;
  }

  dispatchTask = (taskId: number, agent: string | null = null) =>
    actions.dispatchTask(taskId, agent).then(() => this.refreshSnapshot());

  setTaskStatus = (taskId: number, status: string) =>
    actions.setTaskStatus(taskId, status).then(() => this.refreshSnapshot());

  async markNotificationsRead(ids: number[]) {
    if (ids.length === 0) return;
    this.model = {
      ...this.model,
      notifications: this.model.notifications.map((n) =>
        ids.includes(n.id) ? { ...n, read: true } : n
      )
    };
    await actions.markNotificationsRead(ids);
  }

  async restartCore() {
    this.model = { ...this.model, connection: 'restarting', error: '' };
    await this.runConnection(() => ipc.coreRestart(), { restarted: true, envChanged: false });
  }

  private handleEvent(ev: ipc.CoreEvent) {
    this.model = logic.applyCoreEvent(this.model, ev);
    if (ev.topic === 'notification') {
      const item = ev.data as unknown as logic.NotificationItem;
      if (item && typeof item.title === 'string') void notifyOsIfBlurred(item);
    }
    const projectChanged = logic.parseProjectChangedEvent(ev);
    if (projectChanged) {
      void handleProjectChangedEvent(this, projectChanged);
      return;
    }
    const refreshTopics = ['task_changed', 'core_started', 'inbox_message', 'pane_exited'];
    if (refreshTopics.includes(ev.topic)) void this.refreshSnapshot();
  }
}

export const coreStore = new CoreStore();
