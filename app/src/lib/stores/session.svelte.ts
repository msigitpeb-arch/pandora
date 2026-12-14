import { coreCall, hasTauriRuntime, subscribeCoreEvents, type CoreEvent } from '$lib/ipc/client';
import type {
  ModelOption,
  SessionHistoryResponse,
  SessionItem,
  SessionSendResponse,
  SessionState
} from '$lib/ipc/types';
import { upsertItem } from './sessionLogic';

export interface SessionMeta {
  models: ModelOption[];
  current_model: string | null;
  effort_values: string[];
  current_effort: string | null;
}

class SessionStore {
  itemsByOrch = $state<Record<number, SessionItem[]>>({});
  stateByOrch = $state<Record<number, SessionState>>({});
  metaByOrch = $state<Record<number, SessionMeta>>({});
  userStartMsByItemId = $state<Record<string, number>>({});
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
        effort_values: hist.effort_values.map((e) => e.id),
        current_effort: hist.current_effort
      }
    };
  }

  async send(orchId: number, text: string) {
    if (!hasTauriRuntime()) return;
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
    await coreCall('session.cancel', { orchestrator_id: orchId });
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
      effort: effort ?? null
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
    }
  }
}

export const sessionStore = new SessionStore();
