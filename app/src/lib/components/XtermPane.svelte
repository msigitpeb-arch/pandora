<script lang="ts">
  import { onMount } from 'svelte';
  import { Terminal } from '@xterm/xterm';
  import { FitAddon } from '@xterm/addon-fit';
  import '@xterm/xterm/css/xterm.css';
  import { coreCall, hasTauriRuntime, subscribeCoreEvents } from '$lib/ipc/client';
  import {
    attachRenderer,
    decodeBase64Bytes,
    resolveRenderer,
    type RendererPreference
  } from '$lib/terminal/renderer';

  interface Props {
    paneId: number;
    rendererPref?: RendererPreference;
    onFallback?: () => void;
    onExited?: (code: number | null) => void;
  }

  let { paneId, rendererPref = 'auto', onFallback, onExited }: Props = $props();
  let container: HTMLDivElement | undefined = $state();

  onMount(() => {
    if (!container) return;

    const term = new Terminal({
      fontFamily: "'Geist Mono', ui-monospace, monospace",
      fontSize: 13,
      lineHeight: 1.6,
      cursorBlink: true,
      theme: {
        background: '#0a0a09',
        foreground: '#d4d2cb',
        cursor: '#edebe5',
        selectionBackground: '#33322d'
      }
    });
    const fitAddon = new FitAddon();
    term.loadAddon(fitAddon);
    term.open(container);
    const disposeRenderer = attachRenderer(term, resolveRenderer(rendererPref), onFallback);
    fitAddon.fit();

    let disposed = false;
    let rafId: number | null = null;
    const queue: Uint8Array[] = [];

    const flush = () => {
      rafId = null;
      while (queue.length > 0) {
        const chunk = queue.shift();
        if (chunk && chunk.length > 0) term.write(chunk);
      }
    };

    const enqueue = (bytes: Uint8Array) => {
      if (bytes.length === 0) return;
      queue.push(bytes);
      if (rafId == null) rafId = requestAnimationFrame(flush);
    };

    let unlisten: (() => void) | null = null;
    if (hasTauriRuntime()) {
      void subscribeCoreEvents((ev) => {
        if (disposed) return;
        if (ev.topic === 'pane_output' && Number(ev.data.id) === paneId) {
          enqueue(decodeBase64Bytes(String(ev.data.data ?? '')));
        } else if (ev.topic === 'pane_exited' && Number(ev.data.id) === paneId) {
          const code = typeof ev.data.code === 'number' ? ev.data.code : null;
          onExited?.(code);
        }
      }).then((fn) => {
        if (disposed) fn();
        else unlisten = fn;
      });

      void coreCall<{ scrollback: string }>('pane.attach', { id: paneId })
        .then((res) => {
          if (!disposed && res.scrollback) enqueue(decodeBase64Bytes(res.scrollback));
          if (!disposed) {
            void coreCall('pane.resize', { id: paneId, cols: term.cols, rows: term.rows });
          }
        })
        .catch(() => {});
    }

    const dataSub = term.onData((data) => {
      if (hasTauriRuntime()) {
        void coreCall('pane.write', { id: paneId, data });
      }
    });

    const observer = new ResizeObserver(() => {
      fitAddon.fit();
      if (hasTauriRuntime()) {
        void coreCall('pane.resize', { id: paneId, cols: term.cols, rows: term.rows });
      }
    });
    observer.observe(container);

    return () => {
      disposed = true;
      if (rafId != null) cancelAnimationFrame(rafId);
      observer.disconnect();
      dataSub.dispose();
      unlisten?.();
      disposeRenderer();
      term.dispose();
      if (hasTauriRuntime()) {
        void coreCall('pane.detach', { id: paneId }).catch(() => {});
      }
    };
  });
</script>

<div class="xterm-host" bind:this={container}></div>

<style>
  .xterm-host {
    flex: 1;
    width: 100%;
    height: 100%;
    min-width: 0;
    min-height: 0;
    overflow: hidden;
    background: var(--bg);
    padding: 8px 12px;
  }
</style>
