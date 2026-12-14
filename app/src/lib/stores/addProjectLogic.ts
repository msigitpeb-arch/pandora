export type AddProjectMode = 'local' | 'clone' | 'create';
export type AddProjectView = 'cards' | AddProjectMode;

export function addProjectTitle(view: AddProjectView): string {
  if (view === 'clone') return 'Clone dari URL';
  if (view === 'create') return 'Project baru';
  if (view === 'local') return 'Folder lokal';
  return 'Tambah project';
}

export function folderBasename(p: string): string {
  return (
    p
      .replace(/[\\/]+$/, '')
      .split(/[\\/]/)
      .pop() || p
  );
}

export function validateAddProject(
  mode: AddProjectMode,
  path: string,
  url: string,
  parentDir: string,
  name: string
): string | null {
  if (mode === 'local' && !path.trim()) return 'Path folder repo git wajib diisi.';
  if (mode === 'clone' && (!url.trim() || !parentDir.trim())) {
    return 'URL repositori dan folder tujuan wajib diisi.';
  }
  if (mode === 'create' && (!parentDir.trim() || !name.trim())) {
    return 'Folder induk dan nama project wajib diisi.';
  }
  return null;
}

export function addProjectSubmitLabel(mode: AddProjectMode, busy: boolean): string {
  if (mode === 'clone') return busy ? 'Meng-clone…' : 'Clone & tambah';
  if (mode === 'create') return busy ? 'Membuat…' : 'Buat project';
  return busy ? 'Menambahkan…' : 'Tambah project';
}
