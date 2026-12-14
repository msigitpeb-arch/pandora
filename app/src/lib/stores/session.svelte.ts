import { coreCall, hasTauriRuntime, subscribeCoreEvents, type CoreEvent } from '$lib/ipc/client';
import type {
  ModelOption,
  SessionHistoryResponse,
  SessionItem,
  SessionSendResponse,
  SessionState,
  SwitchSessionAgentResponse
} from '$lib/ipc/types';
import type { PendingAgentSwitch } from './agentPickerLogic';
import { upsertItem } from './sessionLogic';

export interface SessionMeta {
  models: ModelOption[];
  current_model: string | null;
  effort_values: ModelOption[];
  current_effort: string | null;
}

class SessionStore {
  itemsByOrch = $state<Record<number, SessionItem[]>>({});
  stateByOrch = $state<Record<number, SessionState>>({});
  metaByOrch = $state<Record<number, SessionMeta>>({});
  pendingSwitchByOrch = $state<Record<number, PendingAgentSwitch | null>>({});
  stoppingByOrch = $state<Record<number, boolean>>({});
  userStartMsByItemId = $state<Record<string, number>>({});
  private queuedTextByOrch: Record<number, string> = {};
  private unlisten: (() => void) | null = null;

  init() {
    if (this.unlisten || !hasTauriRuntime()) return;
    void subscribeCoreEvents((ev) => this.handleEvent(ev)).then((fn) => {
      this.unlisten = fn;
    });
  }

  destroy() {
    this.unlisten?.();
    this.unlisten = null;
  }

  async load(orchId: number) {
    if (!hasTauriRuntime()) return;
    const hist = await coreCall<SessionHistoryResponse>('session.history', {
      orchestrator_id: orchId
    });
    this.itemsByOrch = { ...this.itemsByOrch, [orchId]: hist.items };
    this.stateByOrch = { ...this.stateByOrch, [orchId]: hist.state };
    this.metaByOrch = {
      ...this.metaByOrch,
      [orchId]: {
        models: hist.models,
        current_model: hist.current_model,
        effort_values: hist.effort_values,
        current_effort: hist.current_effort
      }
    };
  }

  setPendingSwitch(orchId: number, pending: PendingAgentSwitch | null) {
    this.pendingSwitchByOrch = { ...this.pendingSwitchByOrch, [orchId]: pending };
  }

  async switchAgent(orchId: number, agent: string, model?: string, effort?: string) {
    if (!hasTauriRuntime()) return;
    await coreCall<SwitchSessionAgentResponse>('session.switch_agent', {
      orchestrator_id: orchId,
      agent,
      model: model ?? null,
      effort: effort || null
    });
    this.setPendingSwitch(orchId, null);
    await this.load(orchId);
  }

  async send(orchId: number, text: string) {
    if (!hasTauriRuntime()) return;
    if (this.stoppingByOrch[orchId]) {
      this.queuedTextByOrch[orchId] = text;
      return;
    }
    const pending = this.pendingSwitchByOrch[orchId];
    if (pending) {
      await this.switchAgent(orchId, pending.agent, pending.model, pending.effort);
    }
    const res = await coreCall<SessionSendResponse>('session.send', {
      orchestrator_id: orchId,
      text
    });
    this.userStartMsByItemId = {
      ...this.userStartMsByItemId,
      [res.item_id]: Date.now()
    };
  }

  async cancel(orchId: number) {
    if (!hasTauriRuntime()) return;
    this.stoppingByOrch = { ...this.stoppingByOrch, [orchId]: true };
    try {
      await coreCall('session.cancel', { orchestrator_id: orchId });
    } catch (err) {
      this.stoppingByOrch = { ...this.stoppingByOrch, [orchId]: false };
      throw err;
    }
  }

  async answerPermission(orchId: number, requestId: string, optionId?: string) {
    if (!hasTauriRuntime()) return;
    await coreCall('session.permission', {
      orchestrator_id: orchId,
      request_id: requestId,
      option_id: optionId ?? null
    });
  }

  async setModel(orchId: number, model?: string, effort?: string) {
    if (!hasTauriRuntime()) return;
    await coreCall('session.set_model', {
      orchestrator_id: orchId,
      model: model ?? null,
      effort: effort || null
    });
    const cur = this.metaByOrch[orchId];
    if (cur) {
      this.metaByOrch = {
        ...this.metaByOrch,
        [orchId]: {
          ...cur,
          current_model: model !== undefined ? model : cur.current_model,
          current_effort: effort !== undefined ? effort || null : cur.current_effort
        }
      };
    }
  }

  private handleEvent(ev: CoreEvent) {
    if (ev.topic === 'session_item') {
      const orchId = Number(ev.data.orchestrator_id);
      const item = ev.data.item as SessionItem | undefined;
      if (!Number.isFinite(orchId) || !item) return;
      const cur = this.itemsByOrch[orchId] ?? [];
      this.itemsByOrch = { ...this.itemsByOrch, [orchId]: upsertItem(cur, item) };
      if (item.kind === 'user' && !(item.item_id in this.userStartMsByItemId)) {
        this.userStartMsByItemId = {
          ...this.userStartMsByItemId,
          [item.item_id]: Date.now()
        };
      }
    } else if (ev.topic === 'session_state') {
      const orchId = Number(ev.data.orchestrator_id);
      const state = ev.data.state as SessionState | undefined;
      if (!Number.isFinite(orchId) || !state) return;
      this.stateByOrch = { ...this.stateByOrch, [orchId]: state };
      if (state === 'idle' || state === 'exited') {
        if (this.stoppingByOrch[orchId]) {
          this.stoppingByOrch = { ...this.stoppingByOrch, [orchId]: false };
        }
        const queued = this.queuedTextByOrch[orchId];
        if (queued) {
          delete this.queuedTextByOrch[orchId];
          void this.send(orchId, queued);
        }
      }
    }
  }
}

export const sessionStore = new SessionStore();
