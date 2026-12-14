import { coreCall } from '$lib/ipc/client';
import type { AgentInfo } from './coreLogic';
import { canUseChat, resolveDefaultOpenIn } from './nameLogic';
import type { RendererPreference } from '$lib/terminal/renderer';

export type SkillState = 'not_installed' | 'installed' | 'outdated' | 'modified' | 'foreign';

export interface SkillInfo {
  name: string;
  hash: string;
  agents: Record<string, SkillState>;
}

export interface SkillConflict {
  agent: string;
  state: SkillState;
  target: string;
}

export interface SkillReport {
  installed?: string[];
  uninstalled?: string[];
  conflicts: SkillConflict[];
}

export type QuitBehavior = 'tanya' | 'ya' | 'tidak';

export interface AppSettings {
  renderer: RendererPreference;
  frameBatch: boolean;
  linuxWorkaround: boolean;
  convertOffice: boolean;
  warnSensitive: boolean;
  quitBehavior: QuitBehavior;
  telemetry: boolean;
}

export const DEFAULT_APP_SETTINGS: AppSettings = {
  renderer: 'auto',
  frameBatch: true,
  linuxWorkaround: false,
  convertOffice: true,
  warnSensitive: true,
  quitBehavior: 'tanya',
  telemetry: false
};

export const SETTING_KEYS = {
  renderer: 'terminal.renderer',
  frameBatch: 'terminal.frame_batch',
  linuxWorkaround: 'terminal.linux_workaround',
  convertOffice: 'attach.convert_office',
  warnSensitive: 'attach.warn_sensitive',
  quitBehavior: 'app.quit_behavior',
  telemetry: 'privacy.telemetry',
  skillsSourceDir: 'skills.source_dir'
} as const;

export const DEFAULT_AGENTS: AgentInfo[] = [
  {
    id: 'claude',
    name: 'Claude Code',
    verified: true,
    docs_url: 'https://docs.anthropic.com/en/docs/claude-code/overview',
    installed: false,
    version: null,
    matches: true
  },
  {
    id: 'agy',
    name: 'Antigravity CLI',
    verified: true,
    docs_url: 'https://antigravity.google/docs',
    installed: false,
    version: null,
    matches: true
  },
  {
    id: 'opencode',
    name: 'OpenCode',
    verified: false,
    docs_url: 'https://opencode.ai/docs',
    installed: false,
    version: null,
    matches: true
  },
  {
    id: 'codex',
    name: 'Codex CLI',
    verified: false,
    docs_url: 'https://github.com/openai/codex',
    installed: false,
    version: null,
    matches: true
  },
  {
    id: 'gemini',
    name: 'Gemini CLI',
    verified: false,
    docs_url: 'https://github.com/google-gemini/gemini-cli',
    installed: false,
    version: null,
    matches: true
  }
];

const MONOGRAMS: Record<string, string> = {
  claude: 'C',
  agy: 'A',
  opencode: 'O',
  codex: 'X',
  gemini: 'G'
};

export function agentMonogram(id: string): string {
  return MONOGRAMS[id] ?? id.slice(0, 1).toUpperCase();
}

export function bypassSettingKey(agentId: string): string {
  return `agent.bypass.${agentId}`;
}

export function openInSettingKey(agentId: string): string {
  return `agent.open_in.${agentId}`;
}

export function chatAckSettingKey(agentId: string): string {
  return `agent.structured_ack.${agentId}`;
}

export const DEFAULT_AGENT_SETTING_KEY = 'ui.default_agent';

export function validateOpenInSetting(
  agent: AgentInfo | undefined,
  next: 'chat' | 'terminal'
): { ok: boolean; value: 'chat' | 'terminal'; reason?: string } {
  if (next === 'terminal') return { ok: true, value: 'terminal' };
  const check = canUseChat(agent);
  if (!check.allowed) {
    return { ok: false, value: 'terminal', reason: check.reason };
  }
  return { ok: true, value: 'chat' };
}

export function applyChatAckChange(
  ack: boolean,
  currentOpenIn: 'chat' | 'terminal' | undefined
): { ack: boolean; openIn: 'chat' | 'terminal' } {
  if (!ack && currentOpenIn === 'chat') {
    return { ack: false, openIn: 'terminal' };
  }
  return { ack, openIn: currentOpenIn ?? 'terminal' };
}

export async function loadOpenInMap(
  agents: AgentInfo[]
): Promise<Record<string, 'chat' | 'terminal'>> {
  const entries = await Promise.all(
    agents.map(async (agent) => {
      try {
        const res = await coreCall<{ value: unknown }>('setting.get', {
          key: openInSettingKey(agent.id)
        });
        const raw = typeof res.value === 'string' ? res.value : null;
        return [agent.id, resolveDefaultOpenIn(agent, raw)] as const;
      } catch {
        return [agent.id, 'terminal'] as const;
      }
    })
  );
  return Object.fromEntries(entries);
}

export function extractAgentVersion(raw: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const match = /\bv?(\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?)/.exec(trimmed);
  if (match) return match[1];
  const firstToken = trimmed.split(/\s+/)[0];
  return firstToken || null;
}

export function agentStatusInfo(agent: AgentInfo): { text: string; mismatch: boolean } {
  if (!agent.installed) return { text: 'tidak terdeteksi di PATH', mismatch: false };
  if (!agent.matches) return { text: 'versi tidak cocok / bukan CLI resmi', mismatch: true };
  return { text: 'terdeteksi di PATH', mismatch: false };
}

export function formatDefaultSkillsDir(dataDir?: string): string {
  if (!dataDir) return 'data_dir/skills';
  const sep = dataDir.includes('\\') ? '\\' : '/';
  return `${dataDir.replace(/[\\/]+$/, '')}${sep}skills`;
}

export async function loadBypassMap(agentIds: string[]): Promise<Record<string, boolean>> {
  const entries = await Promise.all(
    agentIds.map(async (id) => {
      try {
        const res = await coreCall<{ value: unknown }>('setting.get', {
          key: bypassSettingKey(id)
        });
        return [id, res.value === true] as const;
      } catch {
        return [id, false] as const;
      }
    })
  );
  return Object.fromEntries(entries);
}

export function mergeAgentList(detected: AgentInfo[]): AgentInfo[] {
  if (detected.length === 0) return DEFAULT_AGENTS;
  const byId = new Map(detected.map((a) => [a.id, a]));
  const ordered = DEFAULT_AGENTS.map((def) => byId.get(def.id) ?? def);
  const extra = detected.filter((a) => !DEFAULT_AGENTS.some((d) => d.id === a.id));
  return [...ordered, ...extra];
}

export function skillChipPrefix(state: SkillState): string {
  switch (state) {
    case 'installed':
      return '✓';
    case 'outdated':
      return '↻';
    case 'modified':
    case 'foreign':
      return '!';
    default:
      return '+';
  }
}

export function missingSkillAgents(skill: SkillInfo): string[] {
  return Object.entries(skill.agents)
    .filter(([, state]) => state !== 'installed')
    .map(([agent]) => agent);
}

export function parseRendererSetting(raw: unknown): RendererPreference {
  return raw === 'webgl' || raw === 'dom' || raw === 'auto' ? raw : 'auto';
}

export function parseQuitSetting(raw: unknown): QuitBehavior {
  return raw === 'ya' || raw === 'tidak' || raw === 'tanya' ? raw : 'tanya';
}

export async function loadAppSettings(): Promise<AppSettings> {
  const readKey = async (key: string) => {
    try {
      return (await coreCall<{ value: unknown }>('setting.get', { key })).value;
    } catch {
      return null;
    }
  };
  const [r, fb, lw, co, ws, qb, tel] = await Promise.all([
    readKey(SETTING_KEYS.renderer),
    readKey(SETTING_KEYS.frameBatch),
    readKey(SETTING_KEYS.linuxWorkaround),
    readKey(SETTING_KEYS.convertOffice),
    readKey(SETTING_KEYS.warnSensitive),
    readKey(SETTING_KEYS.quitBehavior),
    readKey(SETTING_KEYS.telemetry)
  ]);
  return {
    renderer: parseRendererSetting(r),
    frameBatch: typeof fb === 'boolean' ? fb : DEFAULT_APP_SETTINGS.frameBatch,
    linuxWorkaround: typeof lw === 'boolean' ? lw : DEFAULT_APP_SETTINGS.linuxWorkaround,
    convertOffice: typeof co === 'boolean' ? co : DEFAULT_APP_SETTINGS.convertOffice,
    warnSensitive: typeof ws === 'boolean' ? ws : DEFAULT_APP_SETTINGS.warnSensitive,
    quitBehavior: parseQuitSetting(qb),
    telemetry: tel === true
  };
}
