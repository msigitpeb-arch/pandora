export const SETTINGS_CONTEXTUAL_TOURS = [
  {
    id: 'settings-intro',
    preserveFocus: true,
    steps: [
      {
        id: 'settings-intro-agents',
        title: 'Set up your agents',
        body: 'Pick which agents Pandora can launch, their default model, and whether they ask before running commands.',
        targetSelector: '[data-contextual-tour-target="settings-nav-agents"]',
        requiredForStart: true,
        preferredPlacement: 'right'
      },
      {
        id: 'settings-intro-orchestration',
        title: 'Let one chat lead',
        body: 'Orchestrator mode lets a chat plan the work and start sub-agents in the same workspace.',
        targetSelector: '[data-contextual-tour-target="settings-nav-orchestration"]',
        preferredPlacement: 'right'
      },
      {
        id: 'settings-intro-chat',
        title: 'Chat or terminal',
        body: 'Choose which agents can run in the chat view. New agents still open in the terminal.',
        targetSelector: '[data-contextual-tour-target="settings-nav-chat"]',
        preferredPlacement: 'right'
      }
    ]
  },
  {
    id: 'agents-setup',
    preserveFocus: true,
    steps: [
      {
        id: 'agents-setup-permissions',
        title: 'Permissions',
        body: 'Agents ask before running commands. Full access skips the prompts; use it only for projects you trust.',
        targetSelector: '[data-contextual-tour-target="agents-permissions"]',
        requiredForStart: true,
        preferredPlacement: 'bottom'
      },
      {
        id: 'agents-setup-installed',
        title: 'Installed agents',
        body: 'Pandora runs the CLIs you already installed and signed in to. Sign in from the CLI itself.',
        targetSelector: '[data-contextual-tour-target="agents-installed"]',
        preferredPlacement: 'top'
      }
    ]
  },
  {
    id: 'orchestration-setup',
    preserveFocus: true,
    steps: [
      {
        id: 'orchestration-setup-mode',
        title: 'Turn on orchestrator mode',
        body: 'One chat per workspace can plan the work and hand tasks to sub-agents.',
        targetSelector: '[data-contextual-tour-target="orchestration-mode"]',
        requiredForStart: true,
        preferredPlacement: 'bottom'
      },
      {
        id: 'orchestration-setup-max-workers',
        title: 'How many at once',
        body: 'Sub-agents run on your own plans, so more at once uses your limits faster.',
        targetSelector: '[data-contextual-tour-target="orchestration-max-workers"]',
        preferredPlacement: 'bottom'
      },
      {
        id: 'orchestration-setup-auto-allow',
        title: 'Sub-agent approvals',
        body: 'Off by default: each sub-agent waits for your Allow. Turn on only for projects you trust.',
        targetSelector: '[data-contextual-tour-target="orchestration-auto-allow"]',
        preferredPlacement: 'bottom'
      }
    ]
  }
] as const
