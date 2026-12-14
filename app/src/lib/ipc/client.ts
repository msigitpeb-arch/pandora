import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';

export interface CoreEvent {
  v: number;
  topic: string;
  data: Record<string, unknown>;
}

export interface CoreStatus {
  version: string;
  pid: number;
  started_at: number;
  uptime_secs: number;
  data_dir?: string;
}

export function hasTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

export async function coreConnect(): Promise<CoreStatus> {
  return invoke<CoreStatus>('core_connect');
}

export async function coreCall<T = unknown>(
  method: string,
  params: Record<string, unknown> = {}
): Promise<T> {
  return invoke<T>('core_call', { method, params });
}

export async function coreRestart(): Promise<CoreStatus> {
  return invoke<CoreStatus>('core_restart');
}

export async function openExternalUrl(url: string): Promise<void> {
  if (!url) return;
  if (hasTauriRuntime()) {
    await invoke('open_external_url', { url });
    return;
  }
  window.open(url, '_blank', 'noopener,noreferrer');
}

export async function subscribeCoreEvents(
  handler: (event: CoreEvent) => void
): Promise<UnlistenFn> {
  if (!hasTauriRuntime()) {
    return () => {};
  }
  return listen<CoreEvent>('core-event', (ev) => {
    handler(ev.payload);
  });
}
