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
  type TaskItem
} from './coreLogic';

class CoreStore {
  model = $state<CoreModel>(createInitialCoreModel());
  page = $state<PageId>('home');
  private unlisten: (() => void) | null = null;
  private initialized = false;

  get summary() {
    return computeWorkerSummary(this.model);
  }

  get hasAlert() {
    return hasUnreadAlerts(this.model);
  }

  setPage(next: PageId) {
    this.page = next;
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
      await this.refreshSnapshot();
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
    const taskGroups = await Promise.all(
      orchestrators.map((o) => coreCall<TaskItem[]>('task.list', { orchestrator_id: o.id }))
    );
    this.model = {
      ...this.model,
      projects,
      orchestrators,
      tasks: taskGroups.flat(),
      panes,
      notifications,
      agents
    };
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
    if (ev.topic === 'task_changed' || ev.topic === 'core_started') {
      void this.refreshSnapshot();
    }
  }
}

export const coreStore = new CoreStore();
