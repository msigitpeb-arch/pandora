import {
  coreCall,
  coreConnect,
  coreRestart,
  hasTauriRuntime,
  subscribeCoreEvents,
  type CoreEvent
} from '$lib/ipc/client';
import type { RendererPreference } from '$lib/terminal/renderer';
import {
  applyCoreEvent,
  computeWorkerSummary,
  createInitialCoreModel,
  hasUnreadAlerts,
  type AgentInfo,
  type CoreModel,
  type NotificationItem,
  type Orchestrator,
  type PageId,
  type PaneInfo,
  type ProjectInfo,
  type TaskItem,
  type WorkerRecord
} from './coreLogic';
import { closeTabInList, openTabInList, type TabRef } from './tabLogic';
import { notifyOsIfBlurred } from './homeLogic';
import { bypassSettingKey, loadBypassMap, mergeAgentList } from './settingsLogic';

interface SidebarLayout {
  sideMini?: boolean;
  folded?: Record<number, boolean>;
  activeProjectId?: number | null;
}

class CoreStore {
  model = $state<CoreModel>(createInitialCoreModel());
  page = $state<PageId>('home');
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
    return computeWorkerSummary(this.model);
  }

  get hasAlert() {
    return hasUnreadAlerts(this.model);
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

  setPage(next: PageId) {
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
    if (!hasTauriRuntime()) {
      this.model = { ...this.model, connection: 'disconnected', error: 'Mode pratinjau browser' };
      return;
    }
    this.unlisten = await subscribeCoreEvents((ev) => this.handleEvent(ev));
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
      const status = await coreConnect();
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
    const [projects, panes, agents, notifications] = await Promise.all([
      coreCall<ProjectInfo[]>('project.list'),
      coreCall<PaneInfo[]>('pane.list'),
      coreCall<AgentInfo[]>('agent.list'),
      coreCall<NotificationItem[]>('notification.list', { unread_only: false, limit: 100 })
    ]);
    const orchGroups = await Promise.all(
      projects.map((p) => coreCall<Orchestrator[]>('orch.list', { project_id: p.id }))
    );
    const orchestrators = orchGroups.flat();
    const [taskGroups, workerGroups] = await Promise.all([
      Promise.all(
        orchestrators.map((o) => coreCall<TaskItem[]>('task.list', { orchestrator_id: o.id }))
      ),
      Promise.all(
        orchestrators.map((o) => coreCall<WorkerRecord[]>('worker.list', { orchestrator_id: o.id }))
      )
    ]);
    this.model = {
      ...this.model,
      projects,
      orchestrators,
      tasks: taskGroups.flat(),
      workers: workerGroups.flat(),
      panes,
      notifications,
      agents
    };
    if (this.activeProjectId == null && projects.length > 0) this.activeProjectId = projects[0].id;
    if (this.activeOrchId == null && orchestrators.length > 0) {
      const match = orchestrators.find((o) => o.project_id === this.activeProjectId);
      this.activeOrchId = (match ?? orchestrators[0]).id;
      this.openTabs = openTabInList(this.openTabs, { kind: 'orch', id: this.activeOrchId });
    }
  }

  async loadRendererSetting() {
    if (!hasTauriRuntime()) return;
    try {
      const res = await coreCall<{ value: unknown }>('setting.get', { key: 'terminal.renderer' });
      if (res.value === 'webgl' || res.value === 'dom' || res.value === 'auto') {
        this.rendererPref = res.value;
      }
    } catch {
      // Keep default renderer preference
    }
  }

  async loadBypassSettings() {
    if (!hasTauriRuntime()) return;
    const ids = mergeAgentList(this.model.agents).map((a) => a.id);
    this.bypassByAgent = await loadBypassMap(ids);
  }

  async setAgentBypass(agentId: string, enabled: boolean) {
    this.bypassByAgent = { ...this.bypassByAgent, [agentId]: enabled };
    if (!hasTauriRuntime()) return;
    await coreCall('setting.set', { key: bypassSettingKey(agentId), value: enabled });
  }

  async loadSidebarLayout() {
    if (!hasTauriRuntime()) return;
    try {
      const res = await coreCall<{ data: SidebarLayout | null }>('layout.get', { name: 'sidebar' });
      if (!res.data) return;
      if (typeof res.data.sideMini === 'boolean') this.sideMini = res.data.sideMini;
      if (res.data.folded && typeof res.data.folded === 'object') this.folded = res.data.folded;
      if (typeof res.data.activeProjectId === 'number') {
        this.activeProjectId = res.data.activeProjectId;
      }
    } catch {
      // Layout defaults stay active
    }
  }

  async saveSidebarLayout() {
    if (!hasTauriRuntime()) return;
    try {
      await coreCall('layout.set', {
        name: 'sidebar',
        data: {
          sideMini: this.sideMini,
          folded: this.folded,
          activeProjectId: this.activeProjectId
        }
      });
    } catch {
      // Best-effort persistence
    }
  }

  async addProject(path: string, name?: string): Promise<ProjectInfo> {
    const project = await coreCall<ProjectInfo>('project.add', {
      path,
      name: name?.trim() ? name.trim() : null
    });
    await this.refreshSnapshot();
    this.selectProject(project.id);
    return project;
  }

  async createOrchestrator(projectId: number, agent: string, title: string): Promise<Orchestrator> {
    const orch = await coreCall<Orchestrator>('orch.create', {
      project_id: projectId,
      agent,
      title,
      start: false
    });
    const agentInfo = this.model.agents.find((a) => a.id === agent);
    if (agentInfo?.installed) {
      try {
        await coreCall('orch.start', { orchestrator_id: orch.id });
      } catch {
        // Keep created worktree even if agent fails to launch
      }
    }
    await this.refreshSnapshot();
    this.openOrchestrator(orch.id);
    return orch;
  }

  async startOrchPane(orchId: number) {
    await coreCall('orch.start', { orchestrator_id: orchId });
    await this.refreshSnapshot();
  }

  async createTask(orchestratorId: number, title: string, spec: string, agent: string | null) {
    const task = await coreCall<TaskItem>('task.create', {
      orchestrator_id: orchestratorId,
      title,
      spec,
      agent
    });
    await this.refreshSnapshot();
    return task;
  }

  async dispatchTask(taskId: number, agent: string | null = null) {
    await coreCall('task.dispatch', { task_id: taskId, agent });
    await this.refreshSnapshot();
  }

  async setTaskStatus(taskId: number, status: string) {
    await coreCall('task.set_status', { task_id: taskId, status });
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
    if (!hasTauriRuntime()) return;
    await coreCall('notification.mark_read', { ids });
  }

  async restartCore() {
    this.model = { ...this.model, connection: 'restarting', error: '' };
    try {
      const status = await coreRestart();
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

  private handleEvent(ev: CoreEvent) {
    this.model = applyCoreEvent(this.model, ev);
    if (ev.topic === 'notification') {
      const item = ev.data as unknown as NotificationItem;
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
