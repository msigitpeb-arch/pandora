<script lang="ts">
  let { tauriRuntime, activeSourceDir }: { tauriRuntime: boolean; activeSourceDir: string } =
    $props();
</script>

<div class="empty-box">
  <p class="empty">
    {tauriRuntime
      ? 'Belum ada skill di folder sumber.'
      : 'Sambungkan ke pandora-core untuk membaca daftar skill lokal.'}
  </p>
  <p class="empty-path">Folder sumber aktif: <code>{activeSourceDir}</code></p>
  <p class="empty-how">
    Cara menambah skill: buat subfolder berisi <code>SKILL.md</code> di folder sumber (mis.
    <code>nama-skill/SKILL.md</code>), lalu klik Muat ulang.
  </p>
</div>

<style>
  .empty-box {
    background: var(--side);
    border: 1px solid var(--line);
    border-radius: 14px;
    padding: 16px 18px;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .empty {
    margin: 0;
    color: var(--text);
    font-size: 13.5px;
    font-weight: 500;
  }
  .empty-path,
  .empty-how {
    margin: 0;
    color: var(--muted);
    font-size: 13px;
    line-height: 1.5;
  }
  code {
    font-family: var(--font-mono);
    font-size: 12px;
    color: var(--text-body);
    background: var(--raised);
    padding: 1px 5px;
    border-radius: 5px;
    word-break: break-all;
  }
</style>
