import * as ipc from '$lib/ipc/client';
import type { RendererPreference } from '$lib/terminal/renderer';
import * as logic from './coreLogic';
import { closeTabInList, openTabInList, type TabRef } from './tabLogic';
import { notifyOsIfBlurred } from './homeLogic';
import * as prefs from './corePrefs';
import * as actions from './coreActions';

class CoreStore {
  model = $state<logic.CoreModel>(logic.createInitialCoreModel());
  page = $state<logic.PageId>('home');
  activeProjectId = $state<number | null>(null);
  activeOrchId = $state<number | null>(null);
  activeWorkerId = $state<number | null>(null);
  openTabs = $state<TabRef[]>([]);
  showOrchTerm = $state(false);
  rendererPref = $state<RendererPreference>('auto');
  sideMini = $state(false);
  folded = $state<Record<number, boolean>>({});
  bypassByAgent = $state<Record<string, boolean>>({});
  private unlisten: (() => void) | null = null;
  private initialized = false;

  get summary() {
    return logic.computeWorkerSummary(this.model);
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

  closeTab(ref: TabRef) {
    const res = closeTabInList(this.openTabs, ref, this.activeTab);
    this.openTabs = res.tabs;
    if (res.nextActive) {
      if (res.nextActive.kind === 'orch') this.openOrchestrator(res.nextActive.id);
      else this.openWorker(res.nextActive.id);
    } else if (this.activeOrchId != null) {
      this.openOrchestrator(this.activeOrchId);
    } else {
      this.page = 'home';
    }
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

  async connectAndSync() {
    this.model = { ...this.model, connection: 'connecting', error: '' };
    try {
      const status = await ipc.coreConnect();
      this.model = { ...this.model, connection: 'connected', status, error: '' };
      await Promise.all([
        this.refreshSnapshot(),
        this.loadSidebarLayout(),
        this.loadRendererSetting()
      ]);
      await this.loadBypassSettings();
    } catch (err) {
      this.model = {
        ...this.model,
        connection: 'disconnected',
        error: err instanceof Error ? err.message : String(err)
      };
    }
  }

  async refreshSnapshot() {
    const snap = await actions.fetchSnapshot();
    this.model = { ...this.model, ...snap };
    if (this.activeProjectId == null && snap.projects.length > 0) {
      this.activeProjectId = snap.projects[0].id;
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

  async loadBypassSettings() {
    const map = await prefs.loadBypassSettings(this.model.agents);
    if (map) this.bypassByAgent = map;
  }

  async setAgentBypass(agentId: string, enabled: boolean) {
    this.bypassByAgent = { ...this.bypassByAgent, [agentId]: enabled };
    await prefs.setAgentBypass(agentId, enabled);
  }

  async loadSidebarLayout() {
    const data = await prefs.loadSidebarLayout();
    if (!data) return;
    if (typeof data.sideMini === 'boolean') this.sideMini = data.sideMini;
    if (data.folded && typeof data.folded === 'object') this.folded = data.folded;
    if (typeof data.activeProjectId === 'number') this.activeProjectId = data.activeProjectId;
  }

  async saveSidebarLayout() {
    await prefs.saveSidebarLayout({
      sideMini: this.sideMini,
      folded: this.folded,
      activeProjectId: this.activeProjectId
    });
  }

  async addProject(path: string, name?: string): Promise<logic.ProjectInfo> {
    const project = await actions.addProject(path, name);
    await this.refreshSnapshot();
    this.selectProject(project.id);
    return project;
  }

  async createOrchestrator(
    projectId: number,
    agent: string,
    title: string,
    base?: string
  ): Promise<logic.Orchestrator> {
    const installed = Boolean(this.model.agents.find((a) => a.id === agent)?.installed);
    const orch = await actions.createOrchestrator(projectId, agent, title, installed, base);
    await this.refreshSnapshot();
    this.openOrchestrator(orch.id);
    return orch;
  }

  async startOrchPane(orchId: number) {
    await actions.startOrchPane(orchId);
    await this.refreshSnapshot();
  }

  async createTask(orchestratorId: number, title: string, spec: string, agent: string | null) {
    const task = await actions.createTask(orchestratorId, title, spec, agent);
    await this.refreshSnapshot();
    return task;
  }

  async dispatchTask(taskId: number, agent: string | null = null) {
    await actions.dispatchTask(taskId, agent);
    await this.refreshSnapshot();
  }

  async setTaskStatus(taskId: number, status: string) {
    await actions.setTaskStatus(taskId, status);
    await this.refreshSnapshot();
  }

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
    try {
      const status = await ipc.coreRestart();
      this.model = {
        ...this.model,
        connection: 'connected',
        status,
        restarted: true,
        envChanged: false,
        error: ''
      };
      await this.refreshSnapshot();
    } catch (err) {
      this.model = {
        ...this.model,
        connection: 'disconnected',
        error: err instanceof Error ? err.message : String(err)
      };
    }
  }

  private handleEvent(ev: ipc.CoreEvent) {
    this.model = logic.applyCoreEvent(this.model, ev);
    if (ev.topic === 'notification') {
      const item = ev.data as unknown as logic.NotificationItem;
      if (item && typeof item.title === 'string') void notifyOsIfBlurred(item);
    }
    if (
      ev.topic === 'task_changed' ||
      ev.topic === 'core_started' ||
      ev.topic === 'inbox_message' ||
      ev.topic === 'pane_exited'
    ) {
      void this.refreshSnapshot();
    }
  }
}

export const coreStore = new CoreStore();
