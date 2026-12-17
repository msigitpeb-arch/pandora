import { coreCall } from '../core/core-client'

export type CoreBranchesResult = {
  branches: string[]
  current: string | null
}

const FOLDER_NOT_GIT_ERROR = 'project is a folder, not a git repository'

function isFolderProjectError(err: unknown): boolean {
  const message = err instanceof Error ? err.message : String(err)
  return message.includes(FOLDER_NOT_GIT_ERROR)
}

export async function fetchBranchesOrNullForFolder(
  repoId: string
): Promise<CoreBranchesResult | null> {
  try {
    return await coreCall<CoreBranchesResult>('project.branches', {
      project_id: Number(repoId)
    })
  } catch (err: unknown) {
    if (isFolderProjectError(err)) return null
    throw err
  }
}
