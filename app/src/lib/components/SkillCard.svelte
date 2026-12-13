<script lang="ts">
  import {
    missingSkillAgents,
    skillChipPrefix,
    type SkillInfo,
    type SkillState
  } from '$lib/stores/settingsLogic';

  let {
    skill,
    busy,
    onToggleAgent,
    onInstallAll
  }: {
    skill: SkillInfo;
    busy: boolean;
    onToggleAgent: (skill: SkillInfo, agent: string, state: SkillState) => void;
    onInstallAll: (skill: SkillInfo) => void;
  } = $props();

  const missing = $derived(missingSkillAgents(skill));
</script>

<li class="card">
  <div class="meta">
    <span class="name">{skill.name}</span>
    <span class="hash">{skill.hash.slice(0, 10)}</span>
  </div>
  <div class="chips">
    {#each Object.entries(skill.agents) as [agent, state] (agent)}
      <button
        type="button"
        class="chip"
        class:on={state === 'installed'}
        class:warn={state === 'modified' || state === 'foreign' || state === 'outdated'}
        disabled={busy}
        onclick={() => onToggleAgent(skill, agent, state)}
      >
        {skillChipPrefix(state)}
        {agent}
      </button>
    {/each}
  </div>
  <button
    type="button"
    class="primary"
    disabled={missing.length === 0 || busy}
    onclick={() => onInstallAll(skill)}
  >
    Pasang ke semua
  </button>
</li>

<style>
  .card {
    display: flex;
    align-items: center;
    gap: 14px;
    flex-wrap: wrap;
    padding: 14px 16px;
    border-radius: 14px;
    background: var(--side);
    border: 1px solid var(--line);
  }
  .meta {
    min-width: 170px;
  }
  .name {
    display: block;
    font-family: var(--font-mono);
    font-size: 13.5px;
    font-weight: 500;
  }
  .hash {
    color: var(--faint);
    font-family: var(--font-mono);
    font-size: 11px;
  }
  .chips {
    flex: 1;
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  .chip {
    padding: 4px 10px;
    border-radius: 999px;
    border: 1px dashed var(--line-strong);
    color: var(--faint);
    font-family: var(--font-mono);
    font-size: 11.5px;
  }
  .chip.on {
    border-style: solid;
    background: var(--hover);
    color: var(--text);
  }
  .chip.warn {
    border-style: solid;
    border-color: var(--amber-line);
    color: var(--amber);
  }
  .primary {
    height: 34px;
    padding: 0 12px;
    border-radius: 9px;
    background: var(--accent);
    color: var(--accent-ink);
    font-size: 12.5px;
    font-weight: 500;
  }
  .primary:disabled {
    opacity: 0.4;
  }
</style>
