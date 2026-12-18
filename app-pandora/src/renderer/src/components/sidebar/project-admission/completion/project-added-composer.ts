import type { ComposerModalData } from '@/components/new-workspace/composer/composer-modal-data'
import type { UISliceContextual } from '@/store/slices/ui/ui-slice-contract-contextual'
import { markOnboardingProjectAdded } from '@/components/onboarding/onboarding-project-checklist'
import {
  finalizeImportedRepoAfterSkip,
  type AddRepoSkipFinalizationState
} from './add-repo-skip-finalization'

export type ProjectAddedComposerState = AddRepoSkipFinalizationState &
  Pick<UISliceContextual, 'openModal'>

/** After a project is added, reveal it and ask which agent to start and whether in Chat or Terminal. */
export function openComposerForAddedProject(
  state: ProjectAddedComposerState,
  repoId: string
): void {
  finalizeImportedRepoAfterSkip(state, repoId)
  const data: ComposerModalData = { initialRepoId: repoId, telemetrySource: 'sidebar' }
  state.openModal('new-workspace-composer', data)
}

export async function finishProjectAddWithComposer({
  repoId,
  closeModal,
  getState
}: {
  repoId: string
  closeModal: () => void
  getState: () => ProjectAddedComposerState
}): Promise<void> {
  await markOnboardingProjectAdded('addedRepo')
  closeModal()
  openComposerForAddedProject(getState(), repoId)
}
