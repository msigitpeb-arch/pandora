import { coreCall, hasTauriRuntime } from '$lib/ipc/client';
import type { RendererPreference } from '$lib/terminal/renderer';
import type { AgentInfo } from './coreLogic';
import { bypassSettingKey, loadBypassMap, mergeAgentList } from './settingsLogic';

export interface SidebarLayout {
  sideMini?: boolean;
  folded?: Record<number, boolean>;
  activeProjectId?: number | null;
}

export async function loadRendererSetting(): Promise<RendererPreference | null> {
  if (!hasTauriRuntime()) return null;
  try {
    const res = await coreCall<{ value: unknown }>('setting.get', { key: 'terminal.renderer' });
    if (res.value === 'webgl' || res.value === 'dom' || res.value === 'auto') {
      return res.value;
    }
  } catch {
    // Keep default renderer preference
  }
  return null;
}

export async function loadBypassSettings(
  agents: AgentInfo[]
): Promise<Record<string, boolean> | null> {
  if (!hasTauriRuntime()) return null;
  const ids = mergeAgentList(agents).map((a) => a.id);
  return loadBypassMap(ids);
}

export async function setAgentBypass(agentId: string, enabled: boolean): Promise<void> {
  if (!hasTauriRuntime()) return;
  await coreCall('setting.set', { key: bypassSettingKey(agentId), value: enabled });
}

export async function loadSidebarLayout(): Promise<SidebarLayout | null> {
  if (!hasTauriRuntime()) return null;
  try {
    const res = await coreCall<{ data: SidebarLayout | null }>('layout.get', { name: 'sidebar' });
    return res.data ?? null;
  } catch {
    return null;
  }
}

export async function saveSidebarLayout(layout: SidebarLayout): Promise<void> {
  if (!hasTauriRuntime()) return;
  try {
    await coreCall('layout.set', { name: 'sidebar', data: layout });
  } catch {
    // Best-effort persistence
  }
}

export async function loadLastAgentSetting(): Promise<string | null> {
  if (!hasTauriRuntime()) return null;
  try {
    const res = await coreCall<{ value: unknown }>('setting.get', { key: 'ui.last_agent' });
    return typeof res.value === 'string' && res.value.trim() ? res.value : null;
  } catch {
    return null;
  }
}

export async function saveLastAgentSetting(agentId: string): Promise<void> {
  if (!hasTauriRuntime()) return;
  try {
    await coreCall('setting.set', { key: 'ui.last_agent', value: agentId });
  } catch {
    // Best-effort persistence
  }
}

export async function loadAgentOpenInSetting(agentId: string): Promise<string | null> {
  if (!hasTauriRuntime()) return null;
  try {
    const res = await coreCall<{ value: unknown }>('setting.get', {
      key: `agent.open_in.${agentId}`
    });
    return typeof res.value === 'string' && res.value.trim() ? res.value : null;
  } catch {
    return null;
  }
}
