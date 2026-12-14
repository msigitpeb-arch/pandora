import * as ipc from '$lib/ipc/client';
import type { RendererPreference } from '$lib/terminal/renderer';
import * as logic from './coreLogic';
import { closeTabInList, openTabInList, type TabRef } from './tabLogic';
import { notifyOsIfBlurred } from './homeLogic';
import * as prefs from './corePrefs';
import * as actions from './coreActions';
import { sessionStore } from './session.svelte';
import { applyChatAckChange, validateOpenInSetting } from './settingsLogic';

class CoreStore {
  model = $state<logic.CoreModel>(logic.createInitialCoreModel());
  page = $state<logic.PageId>('home');
  activeProjectId = $state<number | null>(null);
  activeOrchId = $state<number | null>(null);
  activeWorkerId = $state<number | null>(null);
  activeShellPaneId = $state<number | null>(null);
  shellOrchByPane = $state<Record<number, number>>({});
  openTabs = $state<TabRef[]>([]);
  showOrchTerm = $state(false);
  rendererPref = $state<RendererPreference>('auto');
  sideMini = $state(false);
  folded = $state<Record<number, boolean>>({});
  bypassByAgent = $state<Record<string, boolean>>({});
  openInByAgent = $state<Record<string, 'chat' | 'terminal'>>({});
  defaultAgent = $state<string | null>(null);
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

  closeTab(ref: TabRef) {
    const res = closeTabInList(this.openTabs, ref, this.activeTab);
    this.openTabs = res.tabs;
    if (ref.kind === 'shell') {
      const next = { ...this.shellOrchByPane };
      delete next[ref.id];
      this.shellOrchByPane = next;
      void actions.killPane(ref.id).catch(() => {});
    }
    if (res.nextActive) {
      if (res.nextActive.kind === 'orch') this.openOrchestrator(res.nextActive.id);
      else if (res.nextActive.kind === 'worker') this.openWorker(res.nextActive.id);
      else this.openShell(res.nextActive.id);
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
    await Promise.all([this.loadSidebarLayout(), this.loadRendererSetting()]);
    await Promise.all([this.loadBypassSettings(), this.loadAgentPrefs()]);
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

  async loadAgentPrefs() {
    const [openInMap, defAgent] = await Promise.all([
      prefs.loadOpenInSettings(this.model.agents),
      prefs.loadDefaultAgentSetting()
    ]);
    if (openInMap) this.openInByAgent = openInMap;
    this.defaultAgent = defAgent;
  }

  async setAgentOpenIn(agentId: string, mode: 'chat' | 'terminal') {
    const agent = this.model.agents.find((a) => a.id === agentId);
    const check = validateOpenInSetting(agent, mode);
    if (!check.ok) throw new Error(check.reason ?? 'Mode chat tidak tersedia.');
    this.openInByAgent = { ...this.openInByAgent, [agentId]: check.value };
    await prefs.setAgentOpenIn(agentId, check.value);
  }

  async setAgentChatAck(agentId: string, enabled: boolean) {
    const transition = applyChatAckChange(enabled, this.openInByAgent[agentId]);
    this.model = {
      ...this.model,
      agents: this.model.agents.map((a) =>
        a.id === agentId && a.chat ? { ...a, chat: { ...a.chat, ack: enabled } } : a
      )
    };
    await prefs.setAgentChatAck(agentId, enabled);
    if (!enabled && this.openInByAgent[agentId] === 'chat') {
      this.openInByAgent = { ...this.openInByAgent, [agentId]: transition.openIn };
      await prefs.setAgentOpenIn(agentId, transition.openIn);
    }
    if (ipc.hasTauriRuntime()) await this.refreshSnapshot();
  }

  async setDefaultAgent(agentId: string) {
    this.defaultAgent = agentId || null;
    await prefs.setDefaultAgent(agentId);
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

  async cloneProject(url: string, parentDir: string, name?: string): Promise<logic.ProjectInfo> {
    const project = await actions.cloneProject(url, parentDir, name);
    await this.refreshSnapshot();
    this.selectProject(project.id);
    return project;
  }

  async createProject(parentDir: string, name: string): Promise<logic.ProjectInfo> {
    const project = await actions.createProject(parentDir, name);
    await this.refreshSnapshot();
    this.selectProject(project.id);
    return project;
  }

  async createOrchestrator(
    projectId: number,
    agent: string,
    title: string,
    opts: actions.CreateOrchOptions = {}
  ): Promise<logic.Orchestrator> {
    const installed = Boolean(this.model.agents.find((a) => a.id === agent)?.installed);
    const orch = await actions.createOrchestrator(projectId, agent, title, installed, opts);
    await this.refreshSnapshot();
    this.openOrchestrator(orch.id);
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
    const refreshTopics = ['task_changed', 'core_started', 'inbox_message', 'pane_exited'];
    if (refreshTopics.includes(ev.topic)) void this.refreshSnapshot();
  }
}

export const coreStore = new CoreStore();
