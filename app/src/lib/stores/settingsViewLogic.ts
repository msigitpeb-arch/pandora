export type SettingsSectionId = 'umum' | 'agent' | 'chat' | 'terminal' | 'privasi' | 'lanjutan';

export interface SettingsSectionMeta {
  id: SettingsSectionId;
  title: string;
  description: string;
  labels: string[];
  actionOnly?: boolean;
}

export const SETTINGS_SECTIONS: SettingsSectionMeta[] = [
  {
    id: 'umum',
    title: 'Umum',
    description: 'Tampilan aplikasi dan perilaku saat menutup Pandora.',
    labels: ['Tema', 'Saat keluar dari app']
  },
  {
    id: 'agent',
    title: 'Agent',
    description: 'Buka halaman konfigurasi CLI agent terpasang dan default.',
    labels: ['Agent default', 'Bypass izin', 'Chat terstruktur'],
    actionOnly: true
  },
  {
    id: 'chat',
    title: 'Chat',
    description: 'Penanganan lampiran dan peringatan file sensitif di chat.',
    labels: ['Konversi docx dan xlsx', 'Peringatan file sensitif']
  },
  {
    id: 'terminal',
    title: 'Terminal',
    description: 'Renderer terminal xterm, batching frame, dan kompatibilitas Linux.',
    labels: ['Renderer', 'Kirim output per frame (16 ms)', 'Workaround NVIDIA dan Wayland']
  },
  {
    id: 'privasi',
    title: 'Privasi & Keamanan',
    description: 'Kontrol telemetri lokal. Kredensial selalu dikelola CLI resmi.',
    labels: ['Telemetri']
  },
  {
    id: 'lanjutan',
    title: 'Lanjutan',
    description: 'Status proses pandora-core dan kontrol restart.',
    labels: ['Proses pandora-core', 'Restart core']
  }
];

export function matchesSettingsQuery(sec: SettingsSectionMeta, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  if (sec.title.toLowerCase().includes(q)) return true;
  return sec.labels.some((label) => label.toLowerCase().includes(q));
}

export function matchesSettingLabel(label: string, sectionTitle: string, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return label.toLowerCase().includes(q) || sectionTitle.toLowerCase().includes(q);
}
