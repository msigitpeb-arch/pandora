<script lang="ts">
  interface Props {
    url: string;
    parentDir: string;
    name: string;
    canBrowse: boolean;
    busy: boolean;
    onChangeUrl: (val: string) => void;
    onChangeParent: (val: string) => void;
    onChangeName: (val: string) => void;
    onBrowse: () => void;
  }

  let {
    url,
    parentDir,
    name,
    canBrowse,
    busy,
    onChangeUrl,
    onChangeParent,
    onChangeName,
    onBrowse
  }: Props = $props();
</script>

<div class="pandora-field">
  <label for="clone-project-url">URL repositori</label>
  <input
    id="clone-project-url"
    value={url}
    oninput={(e) => onChangeUrl((e.currentTarget as HTMLInputElement).value)}
    placeholder="https://github.com/org/repo.git"
    autocomplete="off"
  />
</div>
<div class="pandora-field">
  <label for="clone-parent-dir">Folder tujuan</label>
  <div class="path-row">
    <input
      id="clone-parent-dir"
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
  <label for="clone-project-name">Nama folder (opsional)</label>
  <input
    id="clone-project-name"
    value={name}
    oninput={(e) => onChangeName((e.currentTarget as HTMLInputElement).value)}
    placeholder="Kosongkan untuk pakai nama dari URL"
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
