<script lang="ts">
  interface Props {
    parentDir: string;
    name: string;
    canBrowse: boolean;
    busy: boolean;
    onChangeParent: (val: string) => void;
    onChangeName: (val: string) => void;
    onBrowse: () => void;
  }

  let { parentDir, name, canBrowse, busy, onChangeParent, onChangeName, onBrowse }: Props =
    $props();
</script>

<div class="pandora-field">
  <label for="create-parent-dir">Folder induk</label>
  <div class="path-row">
    <input
      id="create-parent-dir"
      value={parentDir}
      oninput={(e) => onChangeParent((e.currentTarget as HTMLInputElement).value)}
      placeholder="D:\WorkStation"
      autocomplete="off"
    />
    <button type="button" class="pandora-btn-sec" disabled={!canBrowse || busy} onclick={onBrowse}>
      Pilih folder
    </button>
  </div>
</div>
<div class="pandora-field">
  <label for="create-project-name">Nama project</label>
  <input
    id="create-project-name"
    value={name}
    oninput={(e) => onChangeName((e.currentTarget as HTMLInputElement).value)}
    placeholder="mis. proyek-baru"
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
