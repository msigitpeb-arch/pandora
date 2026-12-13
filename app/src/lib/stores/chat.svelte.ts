import { coreCall, hasTauriRuntime, subscribeCoreEvents, type CoreEvent } from '$lib/ipc/client';
import { extractPermissionPrompt, mergeChatMessages, type RawChatMessage } from './chatLogic';
import { toAttachedChip, type AttachedChip, type AttachmentInfo } from './composerLogic';
import type { Orchestrator } from './coreLogic';

export interface ArchivedSession {
  id: number;
  orchestrator_id: number;
  agent: string;
  messages: RawChatMessage[];
  created_at: number;
}

export interface SwitchPending {
  orchId: number;
  fromAgent: string;
  toAgent: string;
  inProgress: boolean;
  error: string;
}

class ChatStore {
  messagesByPane = $state<Record<number, RawChatMessage[]>>({});
  modeByPane = $state<Record<number, 'transcript' | 'terminal'>>({});
  archivesByOrch = $state<Record<number, ArchivedSession[]>>({});
  permPromptByPane = $state<Record<number, string | null>>({});
  filesByOrch = $state<Record<number, string[]>>({});
  attachments = $state<AttachedChip[]>([]);
  switchPending = $state<SwitchPending | null>(null);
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
      const [archives, files] = await Promise.all([
        coreCall<ArchivedSession[]>('orch.history', { orchestrator_id: orch.id }),
        coreCall<string[]>('worktree.files', { orchestrator_id: orch.id })
      ]);
      this.archivesByOrch = { ...this.archivesByOrch, [orch.id]: archives };
      this.filesByOrch = { ...this.filesByOrch, [orch.id]: files };
    } catch {
      // Ignore load error
    }
  }

  async addAttachment(orchId: number, path: string, allowSensitive: boolean) {
    const info = await coreCall<AttachmentInfo>('attachment.add', {
      orchestrator_id: orchId,
      path,
      allow_sensitive: allowSensitive
    });
    this.attachments = [...this.attachments, toAttachedChip(info)];
    return info;
  }

  removeAttachment(id: string) {
    this.attachments = this.attachments.filter((a) => a.id !== id);
  }

  requestSwitch(orch: Orchestrator, toAgent: string, hasHistory: boolean) {
    if (!hasHistory) {
      void this.executeSwitch(orch.id, orch.agent, toAgent);
      return;
    }
    this.switchPending = {
      orchId: orch.id,
      fromAgent: orch.agent,
      toAgent,
      inProgress: false,
      error: ''
    };
  }

  async executeSwitch(orchId: number, fromAgent: string, toAgent: string) {
    this.switchPending = { orchId, fromAgent, toAgent, inProgress: true, error: '' };
    try {
      await coreCall('orch.switch_agent', { orchestrator_id: orchId, agent: toAgent });
    } catch (err) {
      this.switchPending = {
        orchId,
        fromAgent,
        toAgent,
        inProgress: false,
        error: err instanceof Error ? err.message : String(err)
      };
    }
  }

  async cancelSwitch() {
    if (!this.switchPending) return;
    if (this.switchPending.inProgress && hasTauriRuntime()) {
      try {
        await coreCall('orch.switch_cancel', { orchestrator_id: this.switchPending.orchId });
      } catch {
        // Ignore cancel race
      }
    }
    this.switchPending = null;
  }

  async refreshPermission(paneId: number) {
    if (!hasTauriRuntime()) return;
    try {
      const scr = await coreCall<{ lines: string[] }>('pane.screen', { id: paneId });
      this.permPromptByPane = {
        ...this.permPromptByPane,
        [paneId]: extractPermissionPrompt(scr.lines)
      };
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
    this.attachments = [];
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
      if (!Number.isFinite(paneId)) return;
      if (ev.data.state === 'blocked') void this.refreshPermission(paneId);
      else if (this.permPromptByPane[paneId]) {
        this.permPromptByPane = { ...this.permPromptByPane, [paneId]: null };
      }
    } else if (ev.topic === 'handoff_done') {
      this.switchPending = null;
    } else if (ev.topic === 'handoff_failed' && this.switchPending) {
      this.switchPending = {
        ...this.switchPending,
        inProgress: false,
        error: String(ev.data.reason ?? 'Handoff gagal')
      };
    }
  }
}

export const chatStore = new ChatStore();
