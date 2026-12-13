<script lang="ts">
  import { onMount } from 'svelte';
  import { paintDitherTitle } from '$lib/dither/dither';

  interface Props {
    lines: string[];
    width: number;
    height: number;
    center?: boolean;
  }

  let { lines, width, height, center = false }: Props = $props();
  let canvas: HTMLCanvasElement | undefined = $state();
  const fullText = $derived(lines.join(' '));

  onMount(() => {
    const draw = () => {
      if (canvas) paintDitherTitle(canvas, lines, center);
    };
    const fonts = typeof document !== 'undefined' && document.fonts ? document.fonts.ready : null;
    if (fonts) void fonts.then(draw);
    else draw();
  });
</script>

<h1 class="visually-hidden">{fullText}</h1>
<canvas
  bind:this={canvas}
  {width}
  {height}
  class="dither-title"
  style:width="{width}px"
  style:height="{height}px"
  aria-hidden="true"
></canvas>

<style>
  .dither-title {
    max-width: 100%;
    flex: none;
  }
</style>
