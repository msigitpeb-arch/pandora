import { coreCall, hasTauriRuntime, subscribeCoreEvents, type CoreEvent } from '$lib/ipc/client';
import { extractPermissionPrompt, mergeChatMessages, type RawChatMessage } from './chatLogic';
import type { Orchestrator } from './coreLogic';

export interface ArchivedSession {
  id: number;
  orchestrator_id: number;
  agent: string;
  messages: RawChatMessage[];
  created_at: number;
}

class ChatStore {
  messagesByPane = $state<Record<number, RawChatMessage[]>>({});
  modeByPane = $state<Record<number, 'transcript' | 'terminal'>>({});
  archivesByOrch = $state<Record<number, ArchivedSession[]>>({});
  permPromptByPane = $state<Record<number, string | null>>({});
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

  async loadOrchestrator(orch: Orchestrator) {
    if (!hasTauriRuntime()) return;
    if (orch.pane_id != null) {
      try {
        const res = await coreCall<{ mode: 'transcript' | 'terminal'; messages: RawChatMessage[] }>(
          'chat.history',
          { pane_id: orch.pane_id }
        );
        this.modeByPane = { ...this.modeByPane, [orch.pane_id]: res.mode };
        this.messagesByPane = { ...this.messagesByPane, [orch.pane_id]: res.messages };
      } catch {
        // Ignore if pane no longer tracked
      }
    }
    try {
      const archives = await coreCall<ArchivedSession[]>('orch.history', {
        orchestrator_id: orch.id
      });
      this.archivesByOrch = { ...this.archivesByOrch, [orch.id]: archives };
    } catch {
      // Ignore archive load error
    }
  }

  async refreshPermission(paneId: number) {
    if (!hasTauriRuntime()) return;
    try {
      const scr = await coreCall<{ lines: string[] }>('pane.screen', { id: paneId });
      const summary = extractPermissionPrompt(scr.lines);
      this.permPromptByPane = { ...this.permPromptByPane, [paneId]: summary };
    } catch {
      this.permPromptByPane = {
        ...this.permPromptByPane,
        [paneId]: 'minta izin untuk melanjutkan'
      };
    }
  }

  async answerPermission(paneId: number, allow: boolean) {
    if (!hasTauriRuntime()) return;
    await coreCall('pane.write', { id: paneId, data: allow ? '1' : '\x1b' });
    this.permPromptByPane = { ...this.permPromptByPane, [paneId]: null };
  }

  async sendMessage(paneId: number, text: string) {
    if (!hasTauriRuntime()) return;
    await coreCall('pane.write', { id: paneId, data: `${text}\r` });
  }

  private handleEvent(ev: CoreEvent) {
    if (ev.topic === 'chat_appended') {
      const paneId = Number(ev.data.pane_id);
      const msgs = Array.isArray(ev.data.messages) ? (ev.data.messages as RawChatMessage[]) : [];
      if (!Number.isFinite(paneId) || msgs.length === 0) return;
      const cur = this.messagesByPane[paneId] ?? [];
      this.messagesByPane = { ...this.messagesByPane, [paneId]: mergeChatMessages(cur, msgs) };
    } else if (ev.topic === 'status_changed') {
      const paneId = Number(ev.data.pane_id);
      const state = ev.data.state;
      if (!Number.isFinite(paneId)) return;
      if (state === 'blocked') {
        void this.refreshPermission(paneId);
      } else if (this.permPromptByPane[paneId]) {
        this.permPromptByPane = { ...this.permPromptByPane, [paneId]: null };
      }
    }
  }
}

export const chatStore = new ChatStore();
