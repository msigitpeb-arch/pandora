export type AddProjectMode = 'local' | 'clone' | 'create';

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
