import type { PreloadApi } from '../../../../preload/api-types'
import type {
  CommitMessageAgentCapability,
  CommitMessageModelCapability
} from '../../../../shared/source-control/ai/generation/commit-message-agent-spec'
import { mapCoreAgentModels, readCoreAgentCatalogItem } from './runtime-agent-launch-settings'
import { toOrcaAgentId, type CoreAgentId } from './tauri-agent-catalog'

type DiscoverModelsFn = PreloadApi['git']['discoverCommitMessageModels']
type DiscoverModelsRequest = Parameters<DiscoverModelsFn>[0]
type DiscoverModelsResult = Awaited<ReturnType<DiscoverModelsFn>>

function toCommitMessageModels(
  item: NonNullable<Awaited<ReturnType<typeof readCoreAgentCatalogItem>>>
): CommitMessageModelCapability[] {
  return mapCoreAgentModels(item).map((model) => ({
    id: model.id,
    label: model.label,
    isDefault: model.isDefault,
    ...(model.defaultEffort ? { defaultEffort: model.defaultEffort } : {}),
    efforts: model.efforts
  }))
}

export async function discoverTauriCommitMessageModels(
  request: DiscoverModelsRequest
): Promise<DiscoverModelsResult> {
  const agentId = request?.agentId
  if (!agentId) {
    return { success: false, error: 'structured_agent_session_unsupported' }
  }
  try {
    const item = await readCoreAgentCatalogItem(agentId)
    if (!item) {
      return { success: false, error: 'structured_agent_session_unsupported' }
    }
    const models = toCommitMessageModels(item)
    if (models.length === 0) {
      return { success: false, error: 'structured_agent_session_unsupported' }
    }
    const orcaAgentId = toOrcaAgentId(item.id as CoreAgentId)
    if (!orcaAgentId) {
      return { success: false, error: 'structured_agent_session_unsupported' }
    }
    const defaultModelId = models.find((m) => m.isDefault)?.id ?? models[0].id
    const capability: CommitMessageAgentCapability = {
      id: orcaAgentId,
      label: item.name || agentId,
      modelSource: 'dynamic',
      models,
      defaultModelId
    }
    return {
      success: true,
      capability,
      models,
      defaultModelId,
      catalogOrigin: 'probe'
    }
  } catch {
    return { success: false, error: 'structured_agent_session_unsupported' }
  }
}
