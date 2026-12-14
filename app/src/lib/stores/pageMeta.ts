import type { PageId } from '$lib/stores/coreLogic';

export const PAGE_META: Record<PageId, { title: string; subtitle: string }> = {
  home: { title: 'Beranda', subtitle: 'Ringkasan workspace dan perhatian akan hadir di sini.' },
  chat: { title: 'Workspace', subtitle: 'Pilih atau mulai orchestrator untuk memulai.' },
  worker: { title: 'Worker', subtitle: 'Terminal worker akan tampil di sini.' },
  shell: { title: 'Terminal shell', subtitle: 'Terminal shell di worktree aktif.' },
  pending: { title: 'Membuka workspace', subtitle: 'Menyiapkan worktree dan sesi agent.' },
  flow: { title: 'Workflow', subtitle: 'Board task per project akan hadir di sini.' },
  notif: { title: 'Notifikasi', subtitle: 'Peringatan dan permintaan izin akan hadir di sini.' },
  skills: { title: 'Skills', subtitle: 'Pengelolaan skill lokal tiap agent akan hadir di sini.' },
  agents: { title: 'Agent', subtitle: 'Status deteksi CLI resmi akan hadir di sini.' },
  settings: { title: 'Pengaturan', subtitle: 'Preferensi terminal, lampiran, dan core.' }
};
