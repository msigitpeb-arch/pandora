<script lang="ts">
  import { onMount } from 'svelte';
  import { coreCall, hasTauriRuntime } from '$lib/ipc/client';
  import { coreStore } from '$lib/stores/core.svelte';
  import { agentMonogram, bypassSettingKey, mergeAgentList } from '$lib/stores/settingsLogic';
  import SettingSwitch from './SettingSwitch.svelte';

  let bypass = $state<Record<string, boolean>>({});
  let statusNote = $state('');
  let busyId = $state('');

  const agents = $derived(mergeAgentList(coreStore.model.agents));

  onMount(async () => {
    if (!hasTauriRuntime() || coreStore.model.connection !== 'connected') return;
    const entries = await Promise.all(
      agents.map(async (a) => {
        try {
          const res = await coreCall<{ value: unknown }>('setting.get', {
            key: bypassSettingKey(a.id)
          });
          return [a.id, res.value === true] as const;
        } catch {
          return [a.id, false] as const;
        }
      })
    );
    bypass = Object.fromEntries(entries);
  });

  async function toggleBypass(agentId: string) {
    const next = !bypass[agentId];
    bypass = { ...bypass, [agentId]: next };
    if (!hasTauriRuntime()) return;
    try {
      await coreCall('setting.set', { key: bypassSettingKey(agentId), value: next });
    } catch (err) {
      statusNote = err instanceof Error ? err.message : String(err);
    }
  }

  async function launchTerminal(agentId: string) {
    if (!hasTauriRuntime()) {
      statusNote = 'Mode pratinjau: jalankan lewat app Tauri untuk membuka terminal CLI resmi.';
      return;
    }
    busyId = agentId;
    statusNote = '';
    try {
      await coreCall('agent.start', {
        agent: agentId,
        orchestrator_id: coreStore.activeOrchId,
        bypass: Boolean(bypass[agentId])
      });
      await coreStore.refreshSnapshot();
      statusNote = `Terminal ${agentId} dijalankan.`;
    } catch (err) {
      statusNote = err instanceof Error ? err.message : String(err);
    } finally {
      busyId = '';
    }
  }
</script>

<div class="agents">
  <header class="head">
    <h1>Agent</h1>
    <p class="sub">Hanya menjalankan CLI resmi milik user. Pandora tidak pernah menyimpan token.</p>
  </header>

  {#if statusNote}
    <p class="note" role="status">{statusNote}</p>
  {/if}

  <div class="grid">
    {#each agents as agent (agent.id)}
      <article class="card">
        <div class="top">
          <span class="mono-badge" aria-hidden="true">{agentMonogram(agent.id)}</span>
          <div>
            <h2>{agent.name}</h2>
            <p class="path">
              {agent.id} · {agent.installed ? 'terdeteksi di PATH' : 'tidak terdeteksi di PATH'}
              {agent.version ? ` (${agent.version})` : ''}
            </p>
          </div>
        </div>

        <dl class="facts">
          <div>
            <dt>Login</dt>
            <dd>Dikelola CLI</dd>
          </div>
          <div>
            <dt>Deteksi status</dt>
            <dd>
              {agent.id === 'claude' ? 'Pola vt100 + Hook opsional' : 'Pola terminal (vt100)'}
            </dd>
          </div>
        </dl>

        <SettingSwitch
          label="Bypass izin"
          checked={Boolean(bypass[agent.id])}
          amber={true}
          onToggle={() => void toggleBypass(agent.id)}
        />

        {#if bypass[agent.id]}
          <p class="warn" role="alert">
            Agent jalan tanpa minta izin. Risiko ke file dan akun. Hanya untuk folder sandbox.
          </p>
        {/if}

        <button
          type="button"
          class="open-btn"
          disabled={busyId === agent.id || (hasTauriRuntime() && !agent.installed)}
          onclick={() => void launchTerminal(agent.id)}
        >
          Buka terminal {agent.id}
        </button>
      </article>
    {/each}
  </div>
</div>

<style>
  .agents {
    width: 100%;
    max-width: 1100px;
    margin: 0 auto;
    padding: 32px 24px;
    height: 100%;
    overflow: auto;
  }
  .head {
    margin-bottom: 22px;
  }
  h1 {
    margin: 0;
    font-size: 28px;
    font-weight: 600;
    letter-spacing: -0.025em;
  }
  .sub,
  .note {
    margin: 6px 0 0;
    color: var(--muted);
    font-size: 13.5px;
  }
  .note {
    margin-bottom: 14px;
    font-family: var(--font-mono);
    font-size: 12px;
    color: var(--text);
  }
  .grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(290px, 1fr));
    gap: 14px;
  }
  .card {
    background: var(--side);
    border: 1px solid var(--line);
    border-radius: 16px;
    padding: 18px;
    display: flex;
    flex-direction: column;
    gap: 14px;
  }
  .top {
    display: flex;
    align-items: center;
    gap: 12px;
  }
  .mono-badge {
    width: 36px;
    height: 36px;
    border-radius: 10px;
    background: var(--raised);
    border: 1px solid var(--line);
    display: grid;
    place-items: center;
    font-family: var(--font-mono);
    font-weight: 600;
    flex-shrink: 0;
  }
  h2 {
    margin: 0;
    font-size: 15px;
    font-weight: 600;
  }
  .path {
    margin: 2px 0 0;
    color: var(--faint);
    font-family: var(--font-mono);
    font-size: 11.5px;
  }
  .facts {
    margin: 0;
    display: flex;
    flex-direction: column;
    gap: 6px;
    font-size: 12.5px;
  }
  .facts div {
    display: flex;
    justify-content: space-between;
    gap: 8px;
  }
  dt {
    color: var(--faint);
  }
  dd {
    margin: 0;
    color: var(--text-body);
  }
  .warn {
    margin: 0;
    padding: 10px 12px;
    border-radius: 10px;
    background: var(--amber-bg);
    border: 1px solid var(--amber-line);
    color: var(--amber);
    font-size: 12px;
  }
  .open-btn {
    margin-top: auto;
    height: 34px;
    border-radius: 9px;
    border: 1px solid var(--line);
    color: var(--text);
    font-size: 12.5px;
  }
  .open-btn:hover:not(:disabled) {
    background: var(--hover);
  }
  .open-btn:disabled {
    opacity: 0.45;
  }
</style>
