<script lang="ts">
  interface Props {
    path: string;
    name: string;
    canBrowse: boolean;
    busy: boolean;
    onChangePath: (val: string) => void;
    onChangeName: (val: string) => void;
    onBrowse: () => void;
  }

  let { path, name, canBrowse, busy, onChangePath, onChangeName, onBrowse }: Props = $props();
</script>

<div class="pandora-field">
  <label for="add-project-path">Path repo</label>
  <div class="path-row">
    <input
      id="add-project-path"
      value={path}
      oninput={(e) => onChangePath((e.currentTarget as HTMLInputElement).value)}
      placeholder="D:\WorkStation\repo-anda"
      autocomplete="off"
    />
    <button type="button" class="pandora-btn-sec" disabled={!canBrowse || busy} onclick={onBrowse}>
      Pilih folder
    </button>
  </div>
</div>
<div class="pandora-field">
  <label for="add-project-name">Nama tampilan (opsional)</label>
  <input
    id="add-project-name"
    value={name}
    oninput={(e) => onChangeName((e.currentTarget as HTMLInputElement).value)}
    placeholder="Kosongkan untuk pakai nama folder"
    autocomplete="off"
  />
</div>

<style>
  .path-row {
    display: flex;
    gap: 8px;
  }
  .path-row input {
    flex: 1;
    min-width: 0;
  }
  .path-row button {
    height: auto;
    white-space: nowrap;
  }
</style>
