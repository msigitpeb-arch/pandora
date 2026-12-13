<script lang="ts">
  import { onMount } from 'svelte';
  import { paintDotField } from '$lib/dither/dither';

  let canvas: HTMLCanvasElement | undefined = $state();

  onMount(() => {
    if (!canvas) return;
    paintDotField(canvas);
    if (typeof ResizeObserver === 'undefined') return;
    const obs = new ResizeObserver(() => {
      if (canvas) paintDotField(canvas);
    });
    obs.observe(canvas);
    return () => obs.disconnect();
  });
</script>

<canvas bind:this={canvas} class="dot-field" aria-hidden="true"></canvas>

<style>
  .dot-field {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    pointer-events: none;
    z-index: 0;
  }
</style>
