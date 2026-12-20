import { translate } from '@/i18n/i18n'
import type { LocalizedContextualTourStepCopy } from './contextual-tour-step-copy'

type StepCopyThunk = () => LocalizedContextualTourStepCopy

export const SETTINGS_CONTEXTUAL_TOUR_STEP_COPY = {
  'settings-intro-agents': () => ({
    title: translate(
      'components.contextualTours.settingsIntro.agents.title',
      'Set up your agents'
    ),
    body: translate(
      'components.contextualTours.settingsIntro.agents.body',
      'Pick which agents Pandora can launch, their default model, and whether they ask before running commands.'
    )
  }),
  'settings-intro-orchestration': () => ({
    title: translate(
      'components.contextualTours.settingsIntro.orchestration.title',
      'Let one chat lead'
    ),
    body: translate(
      'components.contextualTours.settingsIntro.orchestration.body',
      'Orchestrator mode lets a chat plan the work and start sub-agents in the same workspace.'
    )
  }),
  'settings-intro-chat': () => ({
    title: translate(
      'components.contextualTours.settingsIntro.chat.title',
      'Chat or terminal'
    ),
    body: translate(
      'components.contextualTours.settingsIntro.chat.body',
      'Choose which agents can run in the chat view. New agents still open in the terminal.'
    )
  }),
  'agents-setup-permissions': () => ({
    title: translate('components.contextualTours.agentsSetup.permissions.title', 'Permissions'),
    body: translate(
      'components.contextualTours.agentsSetup.permissions.body',
      'Agents ask before running commands. Full access skips the prompts; use it only for projects you trust.'
    )
  }),
  'agents-setup-installed': () => ({
    title: translate('components.contextualTours.agentsSetup.installed.title', 'Installed agents'),
    body: translate(
      'components.contextualTours.agentsSetup.installed.body',
      'Pandora runs the CLIs you already installed and signed in to. Sign in from the CLI itself.'
    )
  }),
  'orchestration-setup-mode': () => ({
    title: translate(
      'components.contextualTours.orchestrationSetup.mode.title',
      'Turn on orchestrator mode'
    ),
    body: translate(
      'components.contextualTours.orchestrationSetup.mode.body',
      'One chat per workspace can plan the work and hand tasks to sub-agents.'
    )
  }),
  'orchestration-setup-max-workers': () => ({
    title: translate(
      'components.contextualTours.orchestrationSetup.maxWorkers.title',
      'How many at once'
    ),
    body: translate(
      'components.contextualTours.orchestrationSetup.maxWorkers.body',
      'Sub-agents run on your own plans, so more at once uses your limits faster.'
    )
  }),
  'orchestration-setup-auto-allow': () => ({
    title: translate(
      'components.contextualTours.orchestrationSetup.autoAllow.title',
      'Sub-agent approvals'
    ),
    body: translate(
      'components.contextualTours.orchestrationSetup.autoAllow.body',
      'Off by default: each sub-agent waits for your Allow. Turn on only for projects you trust.'
    )
  })
} satisfies Record<string, StepCopyThunk>
