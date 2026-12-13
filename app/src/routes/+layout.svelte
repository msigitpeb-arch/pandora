<script lang="ts">
  import '@fontsource/geist/400.css';
  import '@fontsource/geist/500.css';
  import '@fontsource/geist/600.css';
  import '@fontsource/geist/700.css';
  import '@fontsource/geist-mono/400.css';
  import '@fontsource/geist-mono/500.css';
  import '$lib/styles/tokens.css';
  import '$lib/styles/base.css';
  import '$lib/styles/dialog.css';

  let { children } = $props();
</script>

{@render children()}
