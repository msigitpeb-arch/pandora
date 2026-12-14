<script lang="ts">
  import { clampRightPanelWidth, saveRightPanelWidth } from '$lib/stores/rightPanelLogic';

  let { panelWidth = $bindable() }: { panelWidth: number } = $props();
  let dragging = $state(false);

  function startResize(e: PointerEvent) {
    if (e.button !== 0) return;
    e.preventDefault();
    const startX = e.clientX;
    const startWidth = panelWidth;
    dragging = true;

    const onMove = (ev: PointerEvent) => {
      panelWidth = clampRightPanelWidth(startWidth + (startX - ev.clientX));
    };
    const onUp = () => {
      dragging = false;
      saveRightPanelWidth(panelWidth);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  }
</script>

<div
  class="resize-handle"
  class:dragging
  role="separator"
  aria-orientation="vertical"
  aria-label="Ubah lebar panel kanan"
  onpointerdown={startResize}
></div>

<style>
  .resize-handle {
    position: absolute;
    left: 0;
    top: 0;
    bottom: 0;
    width: 5px;
    cursor: col-resize;
    z-index: 2;
  }
  .resize-handle::after {
    content: '';
    position: absolute;
    left: 0;
    top: 0;
    bottom: 0;
    width: 2px;
    background: transparent;
    transition: background var(--dur-fast) var(--ease-standard);
  }
  .resize-handle:hover::after,
  .resize-handle.dragging::after {
    background: var(--focus);
  }
</style>
