<script lang="ts">
  import { Bell, BookOpen, Bot, Home, Kanban, MessageSquare, Settings } from '@lucide/svelte';
  import type { PageId } from '$lib/stores/coreLogic';

  type RailId = Exclude<PageId, 'worker' | 'shell'>;

  interface Props {
    activePage: PageId;
    hasAlert: boolean;
    onSelect: (page: PageId) => void;
  }

  let { activePage, hasAlert, onSelect }: Props = $props();

  const topItems: { id: RailId; label: string }[] = [
    { id: 'home', label: 'Beranda' },
    { id: 'chat', label: 'Workspace' },
    { id: 'flow', label: 'Workflow' },
    { id: 'notif', label: 'Notifikasi' },
    { id: 'skills', label: 'Skills' },
    { id: 'agents', label: 'Agent' }
  ];
  const normalizedPage = $derived(activePage === 'worker' ? 'chat' : activePage);
</script>

{#snippet navIcon(id: RailId)}
  {#if id === 'home'}
    <Home size={18} strokeWidth={1.7} aria-hidden="true" />
  {:else if id === 'chat'}
    <MessageSquare size={18} strokeWidth={1.7} aria-hidden="true" />
  {:else if id === 'flow'}
    <Kanban size={18} strokeWidth={1.7} aria-hidden="true" />
  {:else if id === 'notif'}
    <Bell size={18} strokeWidth={1.7} aria-hidden="true" />
  {:else if id === 'skills'}
    <BookOpen size={18} strokeWidth={1.7} aria-hidden="true" />
  {:else if id === 'agents'}
    <Bot size={18} strokeWidth={1.7} aria-hidden="true" />
  {:else}
    <Settings size={18} strokeWidth={1.7} aria-hidden="true" />
  {/if}
{/snippet}

<nav class="rail" aria-label="Navigasi utama">
  <div class="brand" aria-label="Pandora">P</div>

  {#each topItems as item (item.id)}
    <button
      type="button"
      class="nav-btn"
      class:active={normalizedPage === item.id}
      aria-label={item.id === 'notif' && hasAlert
        ? 'Notifikasi (ada item butuh perhatian)'
        : item.label}
      aria-current={normalizedPage === item.id ? 'page' : undefined}
      title={item.label}
      onclick={() => onSelect(item.id)}
    >
      {@render navIcon(item.id)}
      {#if item.id === 'notif' && hasAlert}
        <span class="alert-dot" aria-hidden="true"></span>
      {/if}
    </button>
  {/each}

  <div class="spacer"></div>

  <button
    type="button"
    class="nav-btn"
    class:active={activePage === 'settings'}
    aria-label="Pengaturan"
    aria-current={activePage === 'settings' ? 'page' : undefined}
    title="Pengaturan"
    onclick={() => onSelect('settings')}
  >
    {@render navIcon('settings')}
  </button>
</nav>

<style>
  .rail {
    width: var(--rail-w);
    flex: none;
    background: var(--side);
    border-right: 1px solid var(--line);
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 6px;
    padding: 12px 0;
  }

  .brand {
    width: 24px;
    height: 24px;
    border-radius: 7px;
    background: var(--brand-orange);
    color: var(--accent-ink);
    display: flex;
    align-items: center;
    justify-content: center;
    font-weight: 600;
    font-size: 12px;
    margin-bottom: 10px;
    user-select: none;
  }

  .nav-btn {
    position: relative;
    width: 36px;
    height: 36px;
    border: none;
    border-radius: 9px;
    background: transparent;
    color: var(--faint);
    display: flex;
    align-items: center;
    justify-content: center;
    transition:
      background-color var(--motion-fast),
      color var(--motion-fast);
  }

  .nav-btn:hover,
  .nav-btn.active {
    background: var(--hover);
    color: var(--text);
  }

  .nav-btn.active::before {
    content: '';
    position: absolute;
    left: -6px;
    top: 7px;
    bottom: 7px;
    width: 3px;
    border-radius: 0 2px 2px 0;
    background: var(--accent);
  }

  .alert-dot {
    position: absolute;
    top: 6px;
    right: 6px;
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: var(--amber);
  }

  .spacer {
    flex: 1;
  }
</style>
