<script lang="ts">
  import { onMount } from 'svelte';
  import { coreCall, hasTauriRuntime } from '$lib/ipc/client';
  import { coreStore } from '$lib/stores/core.svelte';
  import {
    SETTING_KEYS,
    formatDefaultSkillsDir,
    missingSkillAgents,
    type SkillConflict,
    type SkillInfo,
    type SkillReport,
    type SkillState
  } from '$lib/stores/settingsLogic';
  import SkillCard from './SkillCard.svelte';
  import SkillsEmptyState from './SkillsEmptyState.svelte';
  import SkillsSourceForm from './SkillsSourceForm.svelte';

  let skills = $state<SkillInfo[]>([]);
  let sourceDir = $state('');
  let loading = $state(false);
  let busyKey = $state('');
  let errorMsg = $state('');
  let conflicts = $state<{ skill: string; items: SkillConflict[] } | null>(null);

  const defaultSourceDir = $derived(formatDefaultSkillsDir(coreStore.model.status?.data_dir));
  const activeSourceDir = $derived(sourceDir.trim() || defaultSourceDir);

  async function loadSkills() {
    if (!hasTauriRuntime() || coreStore.model.connection !== 'connected') return;
    loading = true;
    errorMsg = '';
    try {
      const [list, dirSetting] = await Promise.all([
        coreCall<SkillInfo[]>('skill.list'),
        coreCall<{ value: string | null }>('setting.get', { key: SETTING_KEYS.skillsSourceDir })
      ]);
      skills = list;
      if (typeof dirSetting.value === 'string') sourceDir = dirSetting.value;
    } catch (err) {
      errorMsg = err instanceof Error ? err.message : String(err);
    } finally {
      loading = false;
    }
  }

  onMount(() => {
    void loadSkills();
  });

  async function saveSourceDir(e: SubmitEvent) {
    e.preventDefault();
    if (!hasTauriRuntime()) return;
    busyKey = 'dir';
    errorMsg = '';
    try {
      await coreCall('setting.set', { key: SETTING_KEYS.skillsSourceDir, value: sourceDir.trim() });
      await loadSkills();
    } catch (err) {
      errorMsg = err instanceof Error ? err.message : String(err);
    } finally {
      busyKey = '';
    }
  }

  async function toggleAgent(skill: SkillInfo, agent: string, state: SkillState) {
    if (!hasTauriRuntime() || busyKey) return;
    busyKey = `${skill.name}:${agent}`;
    errorMsg = '';
    conflicts = null;
    try {
      const method = state === 'installed' ? 'skill.uninstall' : 'skill.install';
      const rep = await coreCall<SkillReport>(method, {
        skill: skill.name,
        agents: [agent],
        force: false
      });
      if (rep.conflicts.length > 0) conflicts = { skill: skill.name, items: rep.conflicts };
      await loadSkills();
    } catch (err) {
      errorMsg = err instanceof Error ? err.message : String(err);
    } finally {
      busyKey = '';
    }
  }

  async function installAll(skill: SkillInfo, force = false) {
    const targets = force ? Object.keys(skill.agents) : missingSkillAgents(skill);
    if (!hasTauriRuntime() || targets.length === 0 || busyKey) return;
    busyKey = `all:${skill.name}`;
    errorMsg = '';
    conflicts = null;
    try {
      const rep = await coreCall<SkillReport>('skill.install', {
        skill: skill.name,
        agents: targets,
        force
      });
      if (rep.conflicts.length > 0) conflicts = { skill: skill.name, items: rep.conflicts };
      await loadSkills();
    } catch (err) {
      errorMsg = err instanceof Error ? err.message : String(err);
    } finally {
      busyKey = '';
    }
  }
</script>

<div class="skills">
  <header class="head">
    <div>
      <h1>Skills</h1>
      <p class="sub">Sinkronisasi skill lokal dari folder sumber ke masing-masing agent.</p>
    </div>
    <SkillsSourceForm
      bind:sourceDir
      busy={busyKey === 'dir'}
      {loading}
      tauriRuntime={hasTauriRuntime()}
      onSave={saveSourceDir}
      onReload={() => void loadSkills()}
    />
  </header>

  {#if errorMsg}
    <p class="err" role="status">{errorMsg}</p>
  {/if}

  {#if conflicts}
    <div class="conflict" role="alert">
      <span>
        Konflik pada <strong>{conflicts.skill}</strong>:
        {conflicts.items.map((c) => `${c.agent} (${c.state})`).join(', ')}.
      </span>
      <button
        type="button"
        onclick={() => {
          const target = skills.find((s) => s.name === conflicts?.skill);
          if (target) void installAll(target, true);
        }}
      >
        Timpa paksa
      </button>
    </div>
  {/if}

  {#if skills.length === 0}
    <SkillsEmptyState tauriRuntime={hasTauriRuntime()} {activeSourceDir} />
  {:else}
    <ul class="list">
      {#each skills as skill (skill.name)}
        <SkillCard
          {skill}
          busy={Boolean(busyKey)}
          onToggleAgent={(s, agent, state) => void toggleAgent(s, agent, state)}
          onInstallAll={(s) => void installAll(s)}
        />
      {/each}
    </ul>
  {/if}
</div>

<style>
  .skills {
    width: 100%;
    max-width: 920px;
    margin: 0 auto;
    padding: 32px 24px;
    height: 100%;
    overflow: auto;
  }
  .head {
    display: flex;
    flex-direction: column;
    gap: 14px;
    margin-bottom: 22px;
  }
  h1 {
    margin: 0;
    font-size: 28px;
    font-weight: 600;
    letter-spacing: -0.025em;
  }
  .sub {
    margin: 6px 0 0;
    color: var(--muted);
    font-size: 13.5px;
  }
  .err {
    color: var(--red);
    font-size: 13px;
  }
  .conflict {
    margin-bottom: 14px;
    padding: 12px 14px;
    border-radius: 12px;
    background: var(--amber-bg);
    border: 1px solid var(--amber-line);
    color: var(--amber);
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 12px;
    font-size: 13px;
  }
  .conflict button {
    padding: 5px 10px;
    border-radius: 7px;
    background: var(--amber);
    color: var(--accent-ink);
    font-size: 12px;
    font-weight: 500;
  }
  .list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
</style>
