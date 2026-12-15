import type { ProjectGroupsApi } from '../../../../preload/api/projects/repository-api'
import type {
  ProjectGroup,
  ProjectGroupMutation,
  ProjectGroupUpdate
} from '../../../../shared/project/groups/project-group-types'
import type { Repo } from '../../../../shared/repository/repo-types'
import { isTauriRuntime } from '../core/core-client'
import { META_KEYS, readMetaBlob, updateMetaBlob } from '../core/meta-store'

const DEFAULT_GROUPS: ProjectGroup[] = []

function generateGroupId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `pg-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
}

function applyGroupUpdate(group: ProjectGroup, updates: ProjectGroupUpdate): ProjectGroup {
  const next: ProjectGroup = {
    ...group,
    ...updates,
    rootProjectOrder:
      updates.rootProjectOrder === null
        ? undefined
        : (updates.rootProjectOrder ?? group.rootProjectOrder),
    updatedAt: Date.now()
  }
  return next
}

async function listGroups(): Promise<ProjectGroup[]> {
  if (!isTauriRuntime()) return []
  return readMetaBlob<ProjectGroup[]>(META_KEYS.PROJECT_GROUPS, DEFAULT_GROUPS)
}

async function createGroup(
  args: Parameters<ProjectGroupsApi['create']>[0]
): Promise<ProjectGroup> {
  const now = Date.now()
  const group: ProjectGroup = {
    id: generateGroupId(),
    name: args.name,
    parentPath: args.parentPath ?? null,
    connectionId: args.connectionId ?? null,
    executionHostId: 'local',
    parentGroupId: args.parentGroupId ?? null,
    createdFrom: args.createdFrom ?? 'manual',
    tabOrder: 0,
    isCollapsed: false,
    color: null,
    createdAt: now,
    updatedAt: now
  }
  if (!isTauriRuntime()) return group
  await updateMetaBlob<ProjectGroup[]>(META_KEYS.PROJECT_GROUPS, DEFAULT_GROUPS, (cur) => {
    const nextOrder = cur.reduce((max, g) => Math.max(max, g.tabOrder), -1) + 1
    group.tabOrder = nextOrder
    return [...cur, group]
  })
  return group
}

async function updateGroup(args: {
  groupId: string
  updates: ProjectGroupUpdate
}): Promise<ProjectGroup | null> {
  if (!isTauriRuntime()) return null
  let updated: ProjectGroup | null = null
  await updateMetaBlob<ProjectGroup[]>(META_KEYS.PROJECT_GROUPS, DEFAULT_GROUPS, (cur) =>
    cur.map((g) => {
      if (g.id !== args.groupId) return g
      updated = applyGroupUpdate(g, args.updates)
      return updated
    })
  )
  return updated
}

async function updateManyGroups(args: {
  mutations: readonly ProjectGroupMutation[]
}): Promise<ProjectGroup[] | null> {
  if (!isTauriRuntime()) return null
  const byId = new Map(args.mutations.map((m) => [m.groupId, m.updates]))
  const next = await updateMetaBlob<ProjectGroup[]>(
    META_KEYS.PROJECT_GROUPS,
    DEFAULT_GROUPS,
    (cur) =>
      cur.map((g) => {
        const upd = byId.get(g.id)
        return upd ? applyGroupUpdate(g, upd) : g
      })
  )
  return next
}

async function deleteGroup(args: { groupId: string }): Promise<boolean> {
  if (!isTauriRuntime()) return false
  let removed = false
  await updateMetaBlob<ProjectGroup[]>(META_KEYS.PROJECT_GROUPS, DEFAULT_GROUPS, (cur) => {
    const next = cur.filter((g) => g.id !== args.groupId)
    removed = next.length !== cur.length
    return next
  })
  return removed
}

const UNSUPPORTED_GROUP_METHODS: Pick<
  ProjectGroupsApi,
  | 'checkHooks'
  | 'upgradeToMultiRepoProject'
  | 'scanNested'
  | 'cancelNestedScan'
  | 'onNestedScanProgress'
  | 'importNested'
> = {
  checkHooks: async () => ({
    status: 'ok',
    hasHooks: false,
    hooks: null,
    mayNeedUpdate: false,
    setupRunPolicy: 'skip-by-default',
    setupConfig: null
  }),
  upgradeToMultiRepoProject: async () => ({ upgraded: false }),
  scanNested: async ({ path }) => ({
    selectedPath: path,
    selectedPathKind: 'non_git_folder',
    repos: [],
    truncated: false,
    timedOut: false,
    stopped: false,
    durationMs: 0,
    maxDepth: 3,
    maxRepos: 50,
    timeoutMs: null
  }),
  cancelNestedScan: async () => false,
  onNestedScanProgress: () => () => {},
  importNested: async () => ({
    projects: [],
    importedCount: 0,
    alreadyKnownCount: 0,
    failedCount: 0
  })
}

export function createTauriProjectGroupsApi(
  updateRepo: (args: {
    repoId: string
    updates: { projectGroupId?: string | null; projectGroupOrder?: number | null }
  }) => Promise<Repo>
): ProjectGroupsApi {
  return {
    ...UNSUPPORTED_GROUP_METHODS,
    list: listGroups,
    create: createGroup,
    update: updateGroup,
    updateMany: updateManyGroups,
    delete: deleteGroup,
    moveProject: async ({ projectId, groupId, order }) => {
      if (!isTauriRuntime()) return null
      return updateRepo({
        repoId: projectId,
        updates: {
          projectGroupId: groupId,
          projectGroupOrder: order ?? null
        }
      })
    }
  }
}
