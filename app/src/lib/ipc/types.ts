export type SessionState = 'idle' | 'starting' | 'working' | 'blocked' | 'exited';

export type ToolStatus = 'pending' | 'in_progress' | 'completed' | 'failed';

export type PermissionStatus = 'pending' | 'allowed' | 'denied' | 'cancelled';

export interface PermissionOption {
  id: string;
  name: string;
  kind: string;
}

export interface PlanEntry {
  content: string;
  status: string;
}

export type SessionItem =
  | { item_id: string; seq: number; kind: 'user'; text: string }
  | { item_id: string; seq: number; kind: 'agent'; text: string }
  | { item_id: string; seq: number; kind: 'thought'; text: string }
  | {
      item_id: string;
      seq: number;
      kind: 'tool';
      tool_id: string;
      title: string;
      tool_kind: string;
      status: ToolStatus;
      detail?: string;
    }
  | {
      item_id: string;
      seq: number;
      kind: 'permission';
      request_id: string;
      title: string;
      options: PermissionOption[];
      status: PermissionStatus;
      chosen?: string;
    }
  | { item_id: string; seq: number; kind: 'plan'; entries: PlanEntry[] }
  | { item_id: string; seq: number; kind: 'turn_end'; stop_reason: string; duration_ms: number }
  | { item_id: string; seq: number; kind: 'error'; message: string }
  | { item_id: string; seq: number; kind: 'exited'; code?: number }
  | { item_id: string; seq: number; kind: 'agent_switch'; from: string; to: string };

export interface ModelOption {
  id: string;
  name: string;
}

export interface SessionHistoryResponse {
  items: SessionItem[];
  state: SessionState;
  models: ModelOption[];
  current_model: string | null;
  effort_values: ModelOption[];
  current_effort: string | null;
}

export interface SessionSendResponse {
  item_id: string;
}

export interface SwitchSessionAgentParams {
  orchestrator_id: number;
  agent: string;
  model?: string;
  effort?: string;
}

export interface SwitchSessionAgentResponse {
  ok: boolean;
}

export interface DiscoveredWorktree {
  path: string;
  branch: string;
}

export interface DiscoveredWorktreeGroup {
  root: string;
  worktrees: DiscoveredWorktree[];
}

export interface DiscoveredWorktreesResponse {
  groups: DiscoveredWorktreeGroup[];
}

export type ProjectChangeKind = 'added' | 'removed';

export interface ProjectChangedEventData {
  project_id: number;
  change: ProjectChangeKind;
}
