import type { SessionItem } from '$lib/ipc/types';

export type ToolCategory =
  | 'read'
  | 'search'
  | 'list'
  | 'execute'
  | 'edit'
  | 'web'
  | 'mcp'
  | 'subagent'
  | 'plan'
  | 'thought'
  | 'other';

export type ToolIconName =
  | 'eye'
  | 'search'
  | 'folder'
  | 'terminal'
  | 'pencil'
  | 'globe'
  | 'plug'
  | 'bot'
  | 'list-checks'
  | 'brain'
  | 'wrench';

export interface ToolMeta {
  category: ToolCategory;
  icon: ToolIconName;
  activeLabel: string;
  failedLabel: string;
  doneLabel: (count: number) => string;
}

const TOOL_META: Record<ToolCategory, ToolMeta> = {
  read: {
    category: 'read',
    icon: 'eye',
    activeLabel: 'Membaca…',
    failedLabel: 'Gagal membaca…',
    doneLabel: (n) => `Membaca ${n} file`
  },
  search: {
    category: 'search',
    icon: 'search',
    activeLabel: 'Mencari…',
    failedLabel: 'Gagal mencari…',
    doneLabel: (n) => `Mencari ${n} kali`
  },
  list: {
    category: 'list',
    icon: 'folder',
    activeLabel: 'Mendaftar…',
    failedLabel: 'Gagal mendaftar…',
    doneLabel: (n) => `Mendaftar ${n} folder`
  },
  execute: {
    category: 'execute',
    icon: 'terminal',
    activeLabel: 'Menjalankan…',
    failedLabel: 'Gagal menjalankan…',
    doneLabel: (n) => `Menjalankan ${n} perintah`
  },
  edit: {
    category: 'edit',
    icon: 'pencil',
    activeLabel: 'Mengubah…',
    failedLabel: 'Gagal mengubah…',
    doneLabel: (n) => `Mengubah ${n} file`
  },
  web: {
    category: 'web',
    icon: 'globe',
    activeLabel: 'Mencari di web…',
    failedLabel: 'Gagal mencari di web…',
    doneLabel: (n) => `Mencari di web ${n} kali`
  },
  mcp: {
    category: 'mcp',
    icon: 'plug',
    activeLabel: 'Memanggil MCP…',
    failedLabel: 'Gagal memanggil MCP…',
    doneLabel: (n) => `${n} langkah`
  },
  subagent: {
    category: 'subagent',
    icon: 'bot',
    activeLabel: 'Menjalankan subagent…',
    failedLabel: 'Gagal menjalankan subagent…',
    doneLabel: (n) => `${n} langkah`
  },
  plan: {
    category: 'plan',
    icon: 'list-checks',
    activeLabel: 'Memperbarui rencana…',
    failedLabel: 'Gagal memperbarui rencana…',
    doneLabel: () => 'Memperbarui rencana'
  },
  thought: {
    category: 'thought',
    icon: 'brain',
    activeLabel: 'Berpikir…',
    failedLabel: 'Gagal berpikir…',
    doneLabel: () => 'Berpikir'
  },
  other: {
    category: 'other',
    icon: 'wrench',
    activeLabel: 'Bekerja…',
    failedLabel: 'Gagal menjalankan…',
    doneLabel: (n) => `${n} langkah`
  }
};

const KIND_ALIASES: Record<string, ToolCategory> = {
  read: 'read',
  view: 'read',
  cat: 'read',
  search: 'search',
  grep: 'search',
  find: 'search',
  glob: 'search',
  list: 'list',
  ls: 'list',
  dir: 'list',
  folder: 'list',
  execute: 'execute',
  command: 'execute',
  bash: 'execute',
  shell: 'execute',
  run: 'execute',
  terminal: 'execute',
  edit: 'edit',
  write: 'edit',
  patch: 'edit',
  create: 'edit',
  delete: 'edit',
  web: 'web',
  fetch: 'web',
  web_search: 'web',
  http: 'web',
  mcp: 'mcp',
  subagent: 'subagent',
  agent: 'subagent',
  task: 'subagent',
  plan: 'plan',
  todo: 'plan',
  thought: 'thought',
  thinking: 'thought',
  reasoning: 'thought'
};

export function classifyToolKind(toolKind: string): ToolCategory {
  const key = toolKind.trim().toLowerCase();
  return KIND_ALIASES[key] ?? 'other';
}

export function getToolMeta(toolKind: string): ToolMeta {
  return TOOL_META[classifyToolKind(toolKind)];
}

export interface ToolRunSummary {
  text: string;
  preview: string | null;
  icon: ToolIconName;
  active: boolean;
  failed: boolean;
}

type ToolItem = Extract<SessionItem, { kind: 'tool' }>;

function findActiveTool(tools: ToolItem[], turnRunning: boolean): ToolItem | null {
  for (let i = tools.length - 1; i >= 0; i -= 1) {
    const s = tools[i].status;
    if (s === 'in_progress' || s === 'pending') return tools[i];
  }
  if (turnRunning && tools.every((t) => t.status !== 'completed' && t.status !== 'failed')) {
    return tools[tools.length - 1];
  }
  return null;
}

function resolveDominantCategory(tools: ToolItem[]): {
  dominant: ToolCategory;
  isMixed: boolean;
} {
  const counts = new Map<ToolCategory, number>();
  for (const t of tools) {
    const cat = classifyToolKind(t.tool_kind);
    counts.set(cat, (counts.get(cat) ?? 0) + 1);
  }
  const categories = [...counts.entries()].sort((a, b) => b[1] - a[1]);
  return { dominant: categories[0][0], isMixed: categories.length > 1 };
}

export function summarizeToolRun(tools: ToolItem[], turnRunning: boolean): ToolRunSummary {
  if (tools.length === 0) {
    return { text: '0 langkah', preview: null, icon: 'wrench', active: false, failed: false };
  }
  const current = findActiveTool(tools, turnRunning);
  if (current) {
    const meta = getToolMeta(current.tool_kind);
    return {
      text: meta.activeLabel,
      preview: current.title ?? null,
      icon: meta.icon,
      active: true,
      failed: false
    };
  }
  const failedCount = tools.filter((t) => t.status === 'failed').length;
  if (failedCount === tools.length) {
    const failMeta = getToolMeta(tools[0].tool_kind);
    return {
      text: failMeta.failedLabel,
      preview: null,
      icon: failMeta.icon,
      active: false,
      failed: true
    };
  }
  const { dominant, isMixed } = resolveDominantCategory(tools);
  const meta = TOOL_META[dominant];
  return {
    text: isMixed ? `${tools.length} langkah` : meta.doneLabel(tools.length),
    preview: null,
    icon: isMixed ? 'wrench' : meta.icon,
    active: false,
    failed: failedCount > 0
  };
}
