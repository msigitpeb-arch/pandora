import {
  coreCall,
  coreConnect,
  coreRestart,
  hasTauriRuntime,
  subscribeCoreEvents,
  type CoreEvent
} from '$lib/ipc/client';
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
  sideMini = $state(false);
  folded = $state<Record<number, boolean>>({});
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

  setPage(next: PageId) {
    this.page = next;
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
    this.page = 'worker';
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
      await Promise.all([this.refreshSnapshot(), this.loadSidebarLayout()]);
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
    if (this.activeProjectId == null && projects.length > 0) {
      this.activeProjectId = projects[0].id;
    }
    if (this.activeOrchId == null && orchestrators.length > 0) {
      const match = orchestrators.find((o) => o.project_id === this.activeProjectId);
      this.activeOrchId = (match ?? orchestrators[0]).id;
    }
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
      // Layout defaults stay active if store has no saved sidebar state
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
    if (
      ev.topic === 'task_changed' ||
      ev.topic === 'core_started' ||
      ev.topic === 'inbox_message'
    ) {
      void this.refreshSnapshot();
    }
  }
}

export const coreStore = new CoreStore();
