// @vitest-environment happy-dom

import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { Command, CommandList } from '@/components/ui/command'
import type { AgentPickerEntry } from '../../../../shared/agent-launch/picker/agent-launch-picker'
import { AgentPickerModelSections } from './AgentPickerModelSections'
import { agentLaunchSetupModelRows } from './agent-launch-setup-option-rows'

afterEach(cleanup)

const ENTRY: AgentPickerEntry = {
  agent: 'claude',
  label: 'Claude',
  rows: [],
  surfaces: ['chat'],
  defaultSurface: 'chat',
  terminal: {},
  structured: {},
  catalog: {
    origin: 'probe',
    fetchedAt: 1,
    models: []
  },
  catalogRead: 'settled'
}

it('renders family headings and disables unavailable models with their reason', () => {
  const onPickModel = vi.fn()
  const modelRows = agentLaunchSetupModelRows(
    [
      { id: 'opus-5', label: 'Opus 5', isDefault: true, efforts: [] },
      {
        id: 'opus-5-5',
        label: 'Opus 5.5',
        isDefault: false,
        unavailableReason: 'Update to 2.1.280+ to use Opus 5.5',
        efforts: []
      },
      { id: 'sonnet-5', label: 'Sonnet 5', isDefault: false, efforts: [] }
    ],
    'opus-5',
    '',
    false,
    false
  )

  render(
    <Command>
      <CommandList>
        <AgentPickerModelSections
          entry={ENTRY}
          modelRows={modelRows}
          currentModel="opus-5"
          modelInArguments={false}
          modelQuery=""
          browsing={false}
          modelDisabled={false}
          showAgentDefault={false}
          legacyExpanded={false}
          onToggleLegacy={vi.fn()}
          onPickModel={onPickModel}
        />
      </CommandList>
    </Command>
  )

  expect(screen.getByText('Opus')).toBeTruthy()
  expect(screen.getByText('Update to 2.1.280+ to use Opus 5.5')).toBeTruthy()

  const unavailableItem = document.querySelector<HTMLElement>('[cmdk-item][data-value="opus-5-5"]')
  expect(unavailableItem).not.toBeNull()
  expect(unavailableItem?.getAttribute('data-disabled')).toBe('true')
  expect(unavailableItem?.getAttribute('aria-disabled')).toBe('true')

  fireEvent.click(unavailableItem!)
  expect(onPickModel).not.toHaveBeenCalled()
})
