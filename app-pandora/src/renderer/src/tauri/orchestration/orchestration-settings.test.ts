import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { coreCallMock, isTauriRuntimeMock } = vi.hoisted(() => ({
  coreCallMock: vi.fn(),
  isTauriRuntimeMock: vi.fn(() => true)
}))

vi.mock('../core/core-client', () => ({
  coreCall: coreCallMock,
  isTauriRuntime: isTauriRuntimeMock
}))

import {
  clampOrchestrationMaxWorkers,
  DEFAULT_ORCHESTRATION_AUTO_ALLOW_SUBAGENTS,
  DEFAULT_ORCHESTRATION_ENABLED,
  DEFAULT_ORCHESTRATION_MAX_WORKERS,
  getOrchestrationSettingsSnapshot,
  loadOrchestrationSettings,
  ORCHESTRATION_AUTO_ALLOW_SUBAGENTS_KEY,
  ORCHESTRATION_ENABLED_KEY,
  ORCHESTRATION_MAX_WORKERS_KEY,
  resetOrchestrationSettingsCacheForTest,
  setOrchestrationAutoAllowSubagents,
  setOrchestrationEnabled,
  setOrchestrationMaxWorkers
} from './orchestration-settings'

describe('orchestration-settings', () => {
  beforeEach(() => {
    resetOrchestrationSettingsCacheForTest()
    coreCallMock.mockReset()
    isTauriRuntimeMock.mockReturnValue(true)
  })

  afterEach(() => {
    resetOrchestrationSettingsCacheForTest()
  })

  it('defaults to enabled=false, maxWorkers=3, autoAllowSubagents=false', async () => {
    expect(DEFAULT_ORCHESTRATION_ENABLED).toBe(false)
    expect(DEFAULT_ORCHESTRATION_MAX_WORKERS).toBe(3)
    expect(DEFAULT_ORCHESTRATION_AUTO_ALLOW_SUBAGENTS).toBe(false)
    coreCallMock.mockResolvedValue({ value: null })

    const loaded = await loadOrchestrationSettings()
    expect(loaded).toEqual({ enabled: false, maxWorkers: 3, autoAllowSubagents: false })
    expect(coreCallMock).toHaveBeenCalledWith('setting.get', { key: ORCHESTRATION_ENABLED_KEY })
    expect(coreCallMock).toHaveBeenCalledWith('setting.get', {
      key: ORCHESTRATION_MAX_WORKERS_KEY
    })
    expect(coreCallMock).toHaveBeenCalledWith('setting.get', {
      key: ORCHESTRATION_AUTO_ALLOW_SUBAGENTS_KEY
    })
  })

  it('loads and clamps persisted values from core', async () => {
    coreCallMock.mockImplementation(async (_method: string, params: { key: string }) => {
      if (params.key === ORCHESTRATION_ENABLED_KEY) return { value: true }
      if (params.key === ORCHESTRATION_MAX_WORKERS_KEY) return { value: 9 }
      if (params.key === ORCHESTRATION_AUTO_ALLOW_SUBAGENTS_KEY) return { value: true }
      return { value: null }
    })

    const loaded = await loadOrchestrationSettings()
    expect(loaded).toEqual({ enabled: true, maxWorkers: 5, autoAllowSubagents: true })
    expect(getOrchestrationSettingsSnapshot()).toEqual({
      enabled: true,
      maxWorkers: 5,
      autoAllowSubagents: true
    })
  })

  it('persists enabled, clamped maxWorkers, and autoAllowSubagents via setting.set', async () => {
    coreCallMock.mockResolvedValue({ ok: true })

    await setOrchestrationEnabled(true)
    expect(coreCallMock).toHaveBeenCalledWith('setting.set', {
      key: ORCHESTRATION_ENABLED_KEY,
      value: true
    })

    await setOrchestrationMaxWorkers(0)
    expect(coreCallMock).toHaveBeenCalledWith('setting.set', {
      key: ORCHESTRATION_MAX_WORKERS_KEY,
      value: 1
    })

    await setOrchestrationAutoAllowSubagents(true)
    expect(coreCallMock).toHaveBeenCalledWith('setting.set', {
      key: ORCHESTRATION_AUTO_ALLOW_SUBAGENTS_KEY,
      value: true
    })
    expect(getOrchestrationSettingsSnapshot()).toEqual({
      enabled: true,
      maxWorkers: 1,
      autoAllowSubagents: true
    })
  })

  it('does not call core when not in Tauri runtime', async () => {
    isTauriRuntimeMock.mockReturnValue(false)
    expect(await loadOrchestrationSettings()).toEqual({
      enabled: false,
      maxWorkers: 3,
      autoAllowSubagents: false
    })
    await setOrchestrationEnabled(true)
    await setOrchestrationMaxWorkers(4)
    await setOrchestrationAutoAllowSubagents(true)
    expect(coreCallMock).not.toHaveBeenCalled()
    expect(clampOrchestrationMaxWorkers(10)).toBe(5)
    expect(clampOrchestrationMaxWorkers(-2)).toBe(1)
  })
})
