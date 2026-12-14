export type AddProjectMode = 'local' | 'clone' | 'create';
export type AddProjectView = 'cards' | AddProjectMode;
export type AddProjectStage = 'idle' | 'picking' | 'scanning' | 'opening';

export function addProjectTitle(view: AddProjectView): string {
  if (view === 'clone') return 'Clone dari URL';
  if (view === 'create') return 'Buat project baru';
  if (view === 'local') return 'Folder lokal';
  return 'Tambah project';
}

export function addProjectStatusLabel(stage: AddProjectStage): string {
  if (stage === 'picking') return 'Memilih folder…';
  if (stage === 'scanning') return 'Memindai repositori…';
  if (stage === 'opening') return 'Membuka project…';
  return '';
}

export function formatAddProjectError(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  if (/not a git repository|bukan repo git/i.test(msg)) {
    return 'Folder ini bukan repo Git.';
  }
  return msg;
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
  if (mode === 'clone') return busy ? 'Meng-clone…' : 'Clone';
  if (mode === 'create') return busy ? 'Membuat…' : 'Buat project';
  return busy ? 'Menambahkan…' : 'Tambah project';
}
