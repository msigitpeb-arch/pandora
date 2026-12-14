<script lang="ts">
  import { Hourglass, Loader2 } from '@lucide/svelte';

  interface Props {
    size?: number;
    strokeWidth?: number;
    color?: string;
    delayed?: boolean;
  }

  let { size = 14, strokeWidth = 1.75, color = 'currentColor', delayed = false }: Props = $props();
</script>

<span class="pandora-spinner" class:pandora-delayed-show={delayed} style:color aria-hidden="true">
  <span class="spin-icon">
    <Loader2 {size} {strokeWidth} />
  </span>
  <span class="reduced-icon">
    <Hourglass {size} {strokeWidth} />
  </span>
</span>

<style>
  .pandora-spinner {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }

  .spin-icon {
    display: inline-flex;
    animation: pandora-spin 1s steps(12) infinite;
  }

  .reduced-icon {
    display: none;
  }

  @keyframes pandora-spin {
    to {
      transform: rotate(360deg);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .spin-icon {
      display: none;
    }

    .reduced-icon {
      display: inline-flex;
    }
  }
</style>
