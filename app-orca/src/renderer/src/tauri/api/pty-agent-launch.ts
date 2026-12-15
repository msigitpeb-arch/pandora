import type { PtyApi } from '../../../../preload/api/terminal/pty-api'

export type PtySpawnOptions = Parameters<PtyApi['spawn']>[0]
export type PtySpawnResult = Awaited<ReturnType<PtyApi['spawn']>>

export function launchAgentPane(_opts: PtySpawnOptions): Promise<PtySpawnResult> {
  return Promise.reject(new Error('agent launch: T2'))
}
