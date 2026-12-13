<script lang="ts">
  import type { CoreStatus } from '$lib/ipc/client';
  import { formatClockTime, type ConnectionState } from '$lib/stores/coreLogic';

  interface Props {
    connection: ConnectionState;
    status: CoreStatus | null;
    envChanged: boolean;
    restarted: boolean;
    summaryText: string;
    onRestart: () => void;
    onReconnect: () => void;
  }

  let { connection, status, envChanged, restarted, summaryText, onRestart, onReconnect }: Props =
    $props();

  const dotColor = $derived(
    connection === 'connected'
      ? envChanged
        ? 'var(--amber)'
        : 'var(--status-done)'
      : connection === 'disconnected'
        ? 'var(--red)'
        : 'var(--amber)'
  );

  const statusText = $derived(
    connection === 'connected' && status
      ? `core jalan sejak ${formatClockTime(status.started_at)} (v${status.version})`
      : connection === 'restarting'
        ? 'core me-restart...'
        : connection === 'connecting'
          ? 'menyambung ke core...'
          : 'core terputus'
  );

  const actionLabel = $derived(
    connection === 'disconnected'
      ? 'sambung ulang'
      : envChanged
        ? 'env berubah · restart core'
        : restarted
          ? 'core di-restart, env segar'
          : 'restart core'
  );
</script>

<footer class="statusbar" aria-label="Status core">
  <span class="state">
    <span class="dot" style:background={dotColor} aria-hidden="true"></span>
    <span>{statusText}</span>
  </span>
  <button
    type="button"
    class="action"
    class:warn={envChanged}
    disabled={connection === 'connecting' || connection === 'restarting'}
    onclick={() => (connection === 'disconnected' ? onReconnect() : onRestart())}
  >
    {actionLabel}
  </button>
  <span class="spacer"></span>
  <span>{summaryText}</span>
  <span>lampiran: .pandora/lampiran</span>
</footer>

<style>
  .statusbar {
    height: var(--statusbar-h);
    flex: none;
    display: flex;
    align-items: center;
    gap: var(--space-4);
    padding: 0 14px;
    border-top: 1px solid var(--line);
    background: var(--side);
    font-size: 11.5px;
    color: var(--faint);
    font-family: var(--font-mono);
    white-space: nowrap;
    overflow: hidden;
  }

  .state {
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    flex: none;
  }

  .action {
    border: none;
    background: transparent;
    color: var(--muted);
    font-size: 11.5px;
    padding: 0;
    font-family: inherit;
  }

  .action:hover:not(:disabled) {
    color: var(--text);
  }

  .action.warn {
    color: var(--amber);
  }

  .spacer {
    flex: 1;
  }
</style>
