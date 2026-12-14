<script lang="ts">
  import {
    Bot,
    Brain,
    Eye,
    Folder,
    Globe,
    ListChecks,
    Pencil,
    Plug,
    Search,
    SquareTerminal,
    Wrench
  } from '@lucide/svelte';
  import type { ToolIconName } from '$lib/stores/toolLogic';

  interface Props {
    icon: ToolIconName;
    size?: number;
  }

  let { icon, size = 14 }: Props = $props();
</script>

{#if icon === 'eye'}
  <Eye {size} strokeWidth={1.75} aria-hidden="true" />
{:else if icon === 'search'}
  <Search {size} strokeWidth={1.75} aria-hidden="true" />
{:else if icon === 'folder'}
  <Folder {size} strokeWidth={1.75} aria-hidden="true" />
{:else if icon === 'terminal'}
  <SquareTerminal {size} strokeWidth={1.75} aria-hidden="true" />
{:else if icon === 'pencil'}
  <Pencil {size} strokeWidth={1.75} aria-hidden="true" />
{:else if icon === 'globe'}
  <Globe {size} strokeWidth={1.75} aria-hidden="true" />
{:else if icon === 'plug'}
  <Plug {size} strokeWidth={1.75} aria-hidden="true" />
{:else if icon === 'bot'}
  <Bot {size} strokeWidth={1.75} aria-hidden="true" />
{:else if icon === 'list-checks'}
  <ListChecks {size} strokeWidth={1.75} aria-hidden="true" />
{:else if icon === 'brain'}
  <Brain {size} strokeWidth={1.75} aria-hidden="true" />
{:else}
  <Wrench {size} strokeWidth={1.75} aria-hidden="true" />
{/if}
