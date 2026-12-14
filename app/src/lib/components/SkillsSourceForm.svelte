<script lang="ts">
  let {
    sourceDir = $bindable(),
    busy,
    loading,
    tauriRuntime,
    onSave,
    onReload
  }: {
    sourceDir: string;
    busy: boolean;
    loading: boolean;
    tauriRuntime: boolean;
    onSave: (e: SubmitEvent) => void;
    onReload: () => void;
  } = $props();
</script>

<form class="dir-form" onsubmit={onSave}>
  <label for="skills-source-dir" class="dir-label">Folder sumber skill</label>
  <div class="dir-row">
    <input
      id="skills-source-dir"
      bind:value={sourceDir}
      placeholder="Kosongkan untuk pakai folder default"
    />
    <button type="submit" disabled={busy || !tauriRuntime}>Simpan</button>
    <button type="button" disabled={loading || !tauriRuntime} onclick={onReload}>Muat ulang</button>
  </div>
</form>

<style>
  .dir-form {
    display: flex;
    flex-direction: column;
    gap: 6px;
    max-width: 580px;
  }
  .dir-label {
    font-size: 12px;
    color: var(--muted);
    font-family: var(--font-mono);
  }
  .dir-row {
    display: flex;
    gap: 8px;
    flex-wrap: wrap;
  }
  .dir-row input {
    flex: 1;
    min-width: 280px;
    height: 34px;
    padding: 0 10px;
    border-radius: 9px;
    border: 1px solid var(--line);
    background: var(--side);
    color: var(--text);
    font-family: var(--font-mono);
    font-size: 12px;
  }
  .dir-row button {
    height: 34px;
    padding: 0 12px;
    border-radius: 9px;
    border: 1px solid var(--line);
    color: var(--text);
    font-size: 12.5px;
  }
</style>
