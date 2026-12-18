# Spek UI/UX dari source UI upstream (2.17–2.22)

Sumber: source UI upstream dibaca orchestrator (AGENTS.md bagian 2, keputusan user 14 Des 2026). Isi file ini hanya perilaku, angka, dan nama ikon. Tidak ada kode yang disalin. Melengkapi dan, bila bertentangan, menggantikan angka perkiraan video di [spek-ui.md](spek-ui.md).

## 0. Keputusan cakupan (user, 14 Des 2026)

- Ditiru: semua halaman yang fungsinya sudah ada di Pandora atau dibuat di tiket ini. Tema gelap saja.
- Ditunda ke tiket fitur: tab browser, editor Markdown/Monaco, mobile emulator, PR Checks, Ports, Bots, MCP/Plugins, remote SSH/WSL, dikte (mic), Fork dan Rewind chat, tema terang.
- Integrasi GitHub/GitLab/Linear/Jira: nanti, hanya lewat CLI resmi yang sudah login sendiri (mis. `gh`), tanpa layar login atau token di app. Bukan bagian 2.17–2.22.
- Judul tab dan nama branch tanpa LLM: judul = pesan pertama dipotong, branch = nama acak Pandora. Daftar nama makhluk laut tidak dipakai.
- Tidak pernah dibuat: pemilih akun, meter usage yang memanggil API provider, layar login atau OAuth provider, logo/nama pihak ketiga, aset gambar pihak ketiga. Ikon dari `lucide` (paket aslinya, versi Svelte).

## 1. Token dan dasar

| Hal | Nilai |
|---|---|
| Font UI | Geist variable, fallback -apple-system, Segoe UI, sans-serif |
| Ukuran teks tambahan | 2xs 11px, 3xs 10px, kode chat 12px, detail pengaturan 12.5px, judul pengaturan 15px |
| Radius dasar | 10px; sm 6px, md 8px, xl 14px |
| Tinggi | header app 36px, baris tab 32px, pill/tab 26px, header pane split 24px |
| Celah kartu dan inset shell | 6px |
| Lebar isi chat | 46rem (736px) |
| Permukaan | tetap nilai ukur rekaman di DESIGN.md (sidebar #181818, beranda/dialog #1f1f1f, panel chat #272727, composer #2e2e2e): rekaman = tampilan UI upstream yang user lihat, dan sebagian besar cocok dengan default source (#171717, #1e1e1e, #2a2a2a) |
| Kartu, popover | #1f1f1f |
| Muted/secondary | #262626, aksen hover #404040 |
| Teks | utama #f0f0f0, redup #acacac, tombol primer #e5e5e5 (teks gelap di atasnya) |
| Garis | putih 7%; input putih 15%; ring fokus #737373 |
| Permukaan melayang | rgba(0,0,0,.72); dialog rgba(23,23,23,.96) |
| Destruktif | #ff6568 |
| Status agent | bekerja kuning (#eab308), bertanya oranye (#f97316) |
| Bubble user | campuran teks 7% di atas permukaan chat |
| Border composer | campuran teks 9% |
| Teks hint chat | teks 67%; teks samar 83% |

Aksen biru #0b7dcd dari 2.16 tetap untuk tombol utama dialog (Buat) dan fokus input dialog, karena terlihat di rekaman; tombol primer lain abu terang seperti di atas.

## 2. Motion

| Elemen | Masuk | Keluar |
|---|---|---|
| Popover, dropdown, menu konteks, hover card | 150ms: opacity 0→1, scale .95→1, geser 8px dari sisi buka | 150ms: opacity →0, scale →.95 |
| Tooltip | sama seperti popover; latar teks terang, tulisan gelap | sama |
| Dialog | 200ms: opacity + scale .95→1, di tengah, radius 10px, padding 24px, bayangan 0 24px 72px rgba(0,0,0,.55) | 200ms kebalikan |
| Scrim dialog | fade 200ms | fade |
| Sheet samping | geser dari tepi 300ms, scrim hitam 55% | 200ms |
| Toast | kanan bawah, 16px dari kanan, di atas status bar, lebar min(26rem, layar − 2rem), geser + tumpuk | geser keluar |
| Collapse (blok tool, detail turn) | tinggi 0→auto + opacity 200ms ease-out | 180ms |
| Chevron | rotasi 90° 150ms cubic-bezier(.4,0,.2,1) | sama |
| Baris sidebar masuk/lipat | 180ms cubic-bezier(0.16,1,0.3,1) (View Transitions bila didukung); isi translateY(−2px)→0 | sama |
| Sorot "lompat ke item aktif" | glow 1.5s | |
| Spinner | ikon Loader2 berputar 1 putaran/detik, bertahap 12 langkah/detik; reduced motion: ikon Hourglass diam | |
| Kata streaming | tiap kata baru: warna dari transparan ke teks, 300ms ease-out; link, kode inline, blok: opacity 0→1 300ms. Hanya 1500 karakter terakhir dipecah per kata | |
| Laju streaming | teks ditampilkan bertahap tiap 60ms | |
| Turn senyap hilang | 580ms: opacity ke 0 sampai 52%, lalu baris menyusut cubic-bezier(0.2,0,0,1) | |
| Glow composer saat fokus dari pintasan | ring + bayangan 16px, 2s ease-out | |
| Isyarat memuat | muncul setelah jeda 250ms | |
| Header tool yang sedang jalan | berdenyut (pulse) | |
| Halaman Pengaturan | opacity 0→1, translateY(8px)→0, 180ms ease-out | |
| Shimmer teks | sapuan gradien 2s linear | |
| Skeleton | 1.45s | |

Semua animasi mati di `prefers-reduced-motion` (teks streaming langsung tampil).

## 3. Beranda

- Kolom tengah maks 512px: logo Pandora, teks "Tambahkan project untuk mulai." atau, bila sudah ada project, "Pilih workspace di sidebar untuk mulai."
- Tombol "Tambah project" (FolderPlus) dan "Buat workspace" (GitBranchPlus), lalu daftar pintasan.
- Kartu peringatan preflight (AlertTriangle, bisa ditutup) bila CLI agent default tidak ditemukan.
- Tanpa tombol "Star on GitHub".

## 4. Tambah project

- Pintu masuk: tombol FolderPlus dan Plus di header sidebar, menu "Tambah project" (Pilih folder… FolderOpen, Clone dari URL… Globe, Buat project baru… Plus), tombol beranda, opsi "Tambah project" di combobox project dialog workspace, dan seret folder ke sidebar (overlay saat menyeret).
- Dialog "Tambah project", subjudul "Tambahkan project untuk mulai bekerja."
  - Kartu utama "Pilih folder", deskripsi "Project lokal, repo Git, atau folder berisi banyak repo".
  - Label huruf besar xs "CARA LAIN", lalu daftar berbingkai, tiap baris min 52px: ikon 16px, judul 14px, deskripsi 12px. "Clone dari URL" (Clone repo Git remote), "Buat project baru" (Mulai dari folder kosong).
  - Panah atas/bawah pindah baris. Langkah lanjutan punya tombol Kembali (ArrowLeft).
  - Clone: "URL Git", "Folder induk", tombol "Clone" / "Meng-clone…". Buat: "Nama project", "Buat project" / "Membuat…".
- Urutan status label sibuk: "Memilih folder…" (dialog OS terbuka) → "Memindai repositori…" (kotak redup berbingkai, spinner 14px, tombol "Hentikan pindai") → hasil:
  - folder bukan git berisi beberapa repo: langkah tinjau "Ditemukan N repositori di <path>.", pilihan "Impor terpisah" / "Satu project multi-repo". **Ditunda** (butuh core); untuk sekarang tampilkan "Folder ini berisi beberapa repo. Pilih salah satu repo." tanpa impor.
  - folder bukan git tanpa repo: pesan "Folder ini bukan repo Git."
  - repo git: "Membuka project…" → project muncul, worktree utama aktif. Worktree yang ditemukan TIDAK ditampilkan otomatis.
- Toast sukses "Project ditambahkan" (deskripsi nama repo), clone "Repo di-clone"; error "Project gagal ditambahkan" + pesan.

## 5. Banner worktree ditemukan

- Tertutup: baris 11px redup "N worktree disembunyikan", chevron kanan 12px (berputar 90° saat dibuka), tombol X (tooltip "Tetap sembunyikan, bisa dibuka lagi dari menu project").
- Terbuka: daftar dengan garis kiri, dikelompokkan per folder induk, maks 5 grup, "Tampilkan N lagi" / "Tampilkan lebih sedikit". Catatan "Bisa diubah nanti dari menu project." Tombol tinggi 24px "Tetap sembunyikan" dan "Tampilkan worktree".
- Error inline warna destruktif: "Worktree gagal ditampilkan. Coba lagi."

## 6. Buat workspace

- Urutan: Project (combobox, opsi "Tambah project") → Nama workspace (placeholder "Ketik nama atau branch", tab sumber Smart dan Branch saja; GitHub dll. ditunda) → Buat dari (pemilih base ref) → Agent [Opsional] (ikon Settings2, tooltip "Atur agent"; opsi kosong "Terminal kosong") → Lanjutan.
- Lanjutan: tombol ghost dengan chevron bawah berputar. Isi: Nama / Branch (placeholder "Otomatis"), "Opsi lain" / "Lebih sedikit" berisi "Catatan". Setup script ditunda.
- Footer: saklar "Buat lagi" kiri; tombol "Buat" (spinner LoaderCircle saat proses) + petunjuk tombol Ctrl+Enter. Error di kotak destruktif 10%; alasan tombol mati sebagai teks redup.
- Setelah Buat: panel checklist langkah: Siapkan, Buat worktree, Jalankan <agent>. Tiap langkah pending/berjalan/selesai/gagal dengan timer. Tab chat menampilkan "Membuka chat…"; pesan yang diketik selama itu diantre. Gagal: "Worktree gagal dibuat" + tombol Coba lagi.

## 7. Chat

- Composer: radius 14px, border campuran 9%, padding 6px, bayangan xs. Placeholder "Tanya apa saja, @ untuk file, / untuk perintah". Saat menghentikan: "Antre pesan untuk dijalankan setelah berhenti".
  - Menu @ dan /: grup Bawaan / Pribadi / Project; kosong "Tidak ada perintah atau skill yang cocok".
  - Lampiran: ikon Plus "Lampirkan file". Kontrol yang tidak muat masuk popover Ellipsis "Kontrol chat lain".
  - Tombol utama bulat 32px: ArrowUp kirim; Square "Hentikan agent".
- Baris status turn: saat jalan "Bekerja N dtk" (angka tabular, tiap detik). Selesai: "Selesai dalam X" / "Dihentikan setelah X" / "Gagal setelah X" sebagai tombol dengan chevron kanan 14px yang berputar untuk membuka detail. Format durasi "12 dtk", "3 mnt 4 dtk", lalu jam.
- Baris ekor (spinner 16px + label), prioritas: "Menghentikan…" → retry ("Dibatasi · coba lagi dalam X (a/b)") → teks aktivitas dari agent → "Memadatkan konteks…" → "Berpikir" (chevron membuka penalaran) → "Mengirim ke <agent>…" / "Menunggu <agent>…" → "Bekerja…". Penalaran selesai: "Berpikir X".
- Blok tool: panggilan berurutan digabung jadi satu run dengan ringkasan ("Membaca 3 file", "Menjalankan 2 perintah", "Mengubah N file", "Mencari di web N kali", "Memperbarui rencana"). Saat jalan: bentuk sekarang ("Membaca…") berdenyut. Selesai: warna samar, jadi terang saat hover, Check 12px. Klik membuka (collapse 200ms). Ikon slot 14px, jarak 6px: Eye (baca), Search, Folder, SquareTerminal (perintah), Pencil (ubah), Globe (web), Plug (MCP), Bot (subagent), ListChecks (rencana), Wrench (lain), Brain (penalaran). Gagal: "Gagal membaca…" dst.
- Baris aksi pesan: tombol ikon 24px warna hint, hover latar aksen; tersembunyi (opacity 0) sampai hover atau fokus. Copy (berubah Check "Tersalin"), Balas (Reply), "Gulir pesan ini ke atas" (ArrowUp). Fork dan Rewind ditunda.
- Bubble user: maks 80% lebar, radius 14px, berbingkai, padding 10px 14px, text-sm.
- Kartu izin: judul "Izinkan <tool>?" (ShieldQuestion, X). Opsi "Izinkan sekali", "Izinkan untuk sesi ini", "Tolak". Teks bebas "Atau beri tahu <agent> apa yang harus dilakukan…" dengan "Tolak dan kirim".
- Notis: AlertCircle / AlertTriangle / Info dengan disclosure "Detail".

## 8. Picker agent, model, effort

- Rail agent kiri 46px (40px di picker composer), tab ikon, disembunyikan saat mencari.
- Baris model: Check untuk pilihan, label sekunder redup, toggle "Model lain (N)".
- Kolom effort kanan: lebar 176px, radius 8px, latar muted 55%. Baris radio "Effort", baris terpilih latar teks 8% + Check. Saklar "Mode cepat" (Zap) hanya bila agent mendukung.
- Cari: "Cari model <agent>…" atau "Cari semua agent dan model…", X untuk hapus.
- Footer 38px: "Mulai chat" / "Mulai terminal" (Enter), "Buka sebagai chat/terminal" (Ctrl+Enter).
- Ganti di tengah chat: picker sama, tombol "Ganti ke <agent>". Pemisah: garis 1px kiri-kanan, label tengah xs samar: ikon agent asal 12px + nama, ArrowRight opacity 60%, agent tujuan tebal medium. aria-label "Berpindah dari A ke B".
- Konteks yang dibawa (sudah ada di 2.16, disesuaikan): pembuka "[Konteks percakapan dari agent sebelumnya]" dan penutup "[Akhir konteks percakapan sebelumnya]"; pesan user pertama, serta pesan user dan agent terakhir selalu ada; maks 8000 karakter per pesan; bagian yang dipotong diberi penanda.

## 9. Tab

- Pill tinggi 26px, radius 8px, text-xs, padding 8px. Lebar min 88px maks 220px mengikuti isi.
- Aktif: latar tab aktif; tidak aktif: latar pill dengan teks redup; hover campuran teks 5%.
- Tombol tutup tersembunyi sampai hover/fokus tapi tetap memakan ruang. Rename inline melebar ke 220px.
- Ikon depan (opacity 70% saat tidak aktif): ikon agent 12px, lonceng amber bila perlu perhatian, titik status (bekerja/bertanya), atau ikon shell.
- Seret untuk menyusun ulang.
- Menu "+": kotak cari "Cari tab terbuka dan agent…"; baris ikon cepat (Terminal baru saja; yang lain ditunda), navigasi kiri/kanan; baris agent "Mulai chat dengan X" / "Jalankan X di terminal baru", label "Belum terpasang" bila CLI tidak ada; "Buka pengaturan agent" (Settings).

## 10. Terminal

- xterm, font 14, line height 1, kursor blok. Tema gelap ala Ghostty default (warna ANSI standar terang di latar #1e1e1e).
- Tab sama dengan pill di atas. Header pane split 24px.

## 11. Pengaturan dan halaman Agent

- Pengaturan: nav kiri dengan kotak cari. Bagian yang dibuat: Umum, Agent, Chat, Terminal, Pintasan, Notifikasi, Privasi & Keamanan, Lanjutan. Masuk 180ms (lihat motion).
- Halaman Agent: "Agent default"; daftar agent terpasang dan "Tersedia untuk dipasang" dengan tombol Docs (buka situs resmi) dan Segarkan, status "Mendeteksi agent terpasang…". Tombol Install yang menjalankan installer tidak dibuat (ditunda).
- Per agent: default model, effort, izin, argumen, environment. Login tetap "Dikelola CLI". Bypass tetap mati default dengan peringatan.
- Perilaku: saklar "Judul tab otomatis" tidak dibuat (tanpa LLM); "Jaga PC tetap menyala saat agent bekerja" boleh bila mudah.

## 12. Panel kanan

- Activity bar vertikal: File (Explorer), Perubahan (Source Control, GitBranch), Task (ListChecks). Item lain ditunda.
- Panel bisa diubah lebarnya dengan handle seret; item bisa disusun ulang tidak wajib.
