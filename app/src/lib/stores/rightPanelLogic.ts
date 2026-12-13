import type { TaskItem, WorkerRecord } from './coreLogic';
import { taskDotColor } from './workflowLogic';

export interface DiffEntry {
  file: string;
  add: number;
  del: number;
  untracked: boolean;
}

export interface FileTreeRow {
  path: string;
  parentPath: string;
  name: string;
  depth: number;
  isDir: boolean;
}

export interface PanelTaskRow {
  id: number;
  title: string;
  status: string;
  statusLabel: string;
  dotColor: string;
  workerId: number | null;
}

interface TreeNode {
  name: string;
  path: string;
  isDir: boolean;
  children: Map<string, TreeNode>;
}

const STATUS_LABELS: Record<string, string> = {
  ready: 'Ready',
  on_going: 'On going',
  needs_you: 'Needs you',
  review: 'Review',
  done: 'Done',
  failed: 'Gagal'
};

export function buildFileTreeRows(files: string[]): FileTreeRow[] {
  const root = new Map<string, TreeNode>();
  for (const raw of files) {
    const clean = raw.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
    if (!clean) continue;
    const parts = clean.split('/').filter(Boolean);
    let current = root;
    let prefix = '';
    parts.forEach((part, idx) => {
      prefix = prefix ? `${prefix}/${part}` : part;
      const isDir = idx < parts.length - 1;
      let node = current.get(part);
      if (!node) {
        node = { name: part, path: prefix, isDir, children: new Map() };
        current.set(part, node);
      } else if (isDir) {
        node.isDir = true;
      }
      current = node.children;
    });
  }

  const out: FileTreeRow[] = [];
  const walk = (map: Map<string, TreeNode>, depth: number, parentPath: string) => {
    const entries = [...map.values()].sort((a, b) =>
      a.isDir !== b.isDir ? (a.isDir ? -1 : 1) : a.name.localeCompare(b.name)
    );
    for (const node of entries) {
      out.push({
        path: node.path,
        parentPath,
        name: node.name,
        depth,
        isDir: node.isDir
      });
      if (node.isDir) walk(node.children, depth + 1, node.path);
    }
  };
  walk(root, 0, '');
  return out;
}

export function visibleTreeRows(
  rows: FileTreeRow[],
  collapsed: Record<string, boolean>
): FileTreeRow[] {
  const hiddenPrefixes: string[] = [];
  const visible: FileTreeRow[] = [];
  for (const row of rows) {
    if (hiddenPrefixes.some((p) => row.path.startsWith(`${p}/`))) continue;
    visible.push(row);
    if (row.isDir && collapsed[row.path]) hiddenPrefixes.push(row.path);
  }
  return visible;
}

export function buildOrchTaskRows(
  tasks: TaskItem[],
  workers: WorkerRecord[],
  orchId: number | null
): PanelTaskRow[] {
  if (orchId == null) return [];
  const workerByTask = new Map<number, number>();
  for (const w of workers) {
    if (w.task_id != null) workerByTask.set(w.task_id, w.id);
  }
  return tasks
    .filter((t) => t.orchestrator_id === orchId)
    .map((t) => ({
      id: t.id,
      title: t.title,
      status: t.status,
      statusLabel: STATUS_LABELS[t.status] ?? t.status,
      dotColor: taskDotColor(t.status),
      workerId: workerByTask.get(t.id) ?? null
    }));
}
