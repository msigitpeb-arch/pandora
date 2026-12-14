import * as ipc from '$lib/ipc/client';
import type * as logic from './coreLogic';
import * as prefs from './corePrefs';
import { applyChatAckChange, validateOpenInSetting } from './settingsLogic';

export interface AgentPrefsTarget {
  model: logic.CoreModel;
  bypassByAgent: Record<string, boolean>;
  openInByAgent: Record<string, 'chat' | 'terminal'>;
  defaultAgent: string | null;
  refreshSnapshot: () => Promise<void>;
}

export async function syncBypassSettings(target: AgentPrefsTarget): Promise<void> {
  const map = await prefs.loadBypassSettings(target.model.agents);
  if (map) target.bypassByAgent = map;
}

export async function syncAgentPrefs(target: AgentPrefsTarget): Promise<void> {
  const [bypassMap, openInMap, defAgent] = await Promise.all([
    prefs.loadBypassSettings(target.model.agents),
    prefs.loadOpenInSettings(target.model.agents),
    prefs.loadDefaultAgentSetting()
  ]);
  if (bypassMap) target.bypassByAgent = bypassMap;
  if (openInMap) target.openInByAgent = openInMap;
  target.defaultAgent = defAgent;
}

export async function updateAgentOpenIn(
  target: AgentPrefsTarget,
  agentId: string,
  mode: 'chat' | 'terminal'
): Promise<void> {
  const agent = target.model.agents.find((a) => a.id === agentId);
  const check = validateOpenInSetting(agent, mode);
  if (!check.ok) throw new Error(check.reason ?? 'Mode chat tidak tersedia.');
  target.openInByAgent = { ...target.openInByAgent, [agentId]: check.value };
  await prefs.setAgentOpenIn(agentId, check.value);
}

export async function updateAgentChatAck(
  target: AgentPrefsTarget,
  agentId: string,
  enabled: boolean
): Promise<void> {
  const transition = applyChatAckChange(enabled, target.openInByAgent[agentId]);
  target.model = {
    ...target.model,
    agents: target.model.agents.map((a) =>
      a.id === agentId && a.chat ? { ...a, chat: { ...a.chat, ack: enabled } } : a
    )
  };
  await prefs.setAgentChatAck(agentId, enabled);
  if (!enabled && target.openInByAgent[agentId] === 'chat') {
    target.openInByAgent = { ...target.openInByAgent, [agentId]: transition.openIn };
    await prefs.setAgentOpenIn(agentId, transition.openIn);
  }
  if (ipc.hasTauriRuntime()) await target.refreshSnapshot();
}

export interface SidebarLayoutTarget {
  sideMini: boolean;
  folded: Record<number, boolean>;
  activeProjectId: number | null;
}

export async function syncSidebarLayout(target: SidebarLayoutTarget): Promise<void> {
  const data = await prefs.loadSidebarLayout();
  if (!data) return;
  if (typeof data.sideMini === 'boolean') target.sideMini = data.sideMini;
  if (data.folded && typeof data.folded === 'object') target.folded = data.folded;
  if (typeof data.activeProjectId === 'number') target.activeProjectId = data.activeProjectId;
}

export async function persistSidebarLayout(target: SidebarLayoutTarget): Promise<void> {
  await prefs.saveSidebarLayout({
    sideMini: target.sideMini,
    folded: target.folded,
    activeProjectId: target.activeProjectId
  });
}
