<script lang="ts">
  interface Props {
    agent: string;
    size?: number;
  }

  let { agent, size = 16 }: Props = $props();

  const META: Record<string, { color: string; letter: string }> = {
    claude: { color: '#d97757', letter: 'C' },
    agy: { color: '#4f8ff7', letter: 'A' },
    codex: { color: '#9a9a9a', letter: 'X' },
    opencode: { color: '#c9c9c9', letter: 'O' },
    gemini: { color: '#7aa2f7', letter: 'G' }
  };

  const info = $derived(
    META[agent] ?? { color: '#767676', letter: (agent[0] ?? '?').toUpperCase() }
  );
</script>

<svg width={size} height={size} viewBox="0 0 16 16" class="agent-icon" aria-hidden="true">
  <circle cx="8" cy="8" r="7" fill={info.color} />
  <text
    x="8"
    y="8"
    text-anchor="middle"
    dominant-baseline="central"
    fill="#181818"
    font-size="9.5"
    font-weight="700"
    font-family="var(--font-sans)"
  >
    {info.letter}
  </text>
</svg>

<style>
  .agent-icon {
    flex-shrink: 0;
    display: inline-block;
    vertical-align: middle;
  }
</style>
