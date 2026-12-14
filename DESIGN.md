# DESIGN.md: Pandora

Gaya visual Pandora. Diturunkan dari tampilan MIRA v2 ("switch v2"): hangat, hampir hitam, editorial, monokrom, banyak ruang. Yang diambil hanya tampilannya, bukan kodenya.

## 1. Prinsip

- **Monokrom hangat.** Hampir semua UI memakai abu-abu hangat. Aksen adalah off-white yang sama dengan teks.
- **Oranye hanya di logo.** Tidak pernah di tombol, badge, teks, atau latar.
- **Warna status redup dan pastel**, selalu bersama label teks. Warna tidak boleh jadi satu-satunya penanda.
- **Jawaban agent sebagai teks biasa**, pertanyaan user sebagai gelembung.
- **Tanpa kaca dan blur**, tanpa gradien di UI, bayangan hanya untuk popover dan toast.
- **Tenang.** Transisi 150–200 ms, dimatikan saat `prefers-reduced-motion`.
- Desktop app, mode gelap dulu. Mode terang belum didefinisikan.

## 2. Token warna

```css
:root {
  --bg: #0a0a09;          /* kanvas utama, area chat */
  --side: #0e0e0d;        /* icon rail, sidebar, panel kanan, status bar, terminal */
  --raised: #171716;      /* kartu, composer, input, popover */
  --hover: #1f1f1d;       /* hover, item aktif, gelembung user */
  --line: #262521;        /* garis pemisah */
  --line-strong: #33322d; /* border kontrol, border hover */

  --text: #edebe5;        /* teks utama */
  --text-body: #d4d2cb;   /* isi jawaban agent, output terminal */
  --muted: #a3a199;       /* teks pendukung */
  --faint: #858379;       /* meta, waktu, placeholder */

  --accent: #edebe5;      /* tombol utama: isi off-white */
  --accent-hover: #ffffff;
  --accent-ink: #121211;  /* teks di atas aksen */

  --amber: #e2c98f;       /* Needs you, izin, peringatan */
  --amber-bg: #2a2519;
  --amber-line: #4a4128;
  --red: #e8a898;         /* error, gagal, hapus */
  --diff-add: #a7d3a1;
  --diff-del: #e8a898;

  --brand-orange: #ff6b2c; /* logo saja */
}
```

### Status task dan worker

| Status | Titik | Label |
|---|---|---|
| Ready | `#858379` | Ready |
| On going | `#a8c0e0` | On going (titik berkedip pelan saat live) |
| Needs you | `#e2c98f` | Badge amber: latar `--amber-bg`, teks `--amber` |
| Review | `#c3b4e6` | Badge: latar `#24212e`, teks `#c3b4e6` |
| Done | `#a7d3a1` | Done, judul jadi `--faint` |
| Gagal | `#e8a898` | Gagal |

Badge memakai tint gelap dari warnanya sendiri, tidak pernah isi penuh.

## 3. Tipografi

- **Sans:** Geist 400/500/600. **Mono:** Geist Mono 400/500 (Google Fonts, dibundel lokal di app, tanpa CDN).
- Body 14px / 1.5. Isi jawaban agent dan composer 15px / 1.7, warna `--text-body`.
- Judul halaman 20–28px, 600, `letter-spacing: -0.025em`. Judul panel 15px 600.
- Meta (waktu, nama model, ID task, path, diff, bahasa kode) memakai mono 11–12px.
- Terminal: Geist Mono 12.5–13px / 1.6.

## 4. Bentuk dan jarak

- Radius: kecil 8px (input kecil, chip kotak), sedang 14px (popover, kartu kanban), besar 20px (composer). Kartu panel 16px. Tombol dan pill 999px.
- Gelembung user: `18px 18px 6px 18px`, latar `--hover`, maks 560px.
- Jarak memakai kelipatan 4: 4, 8, 12, 16, 22, 28.
- Bayangan: popover `0 18px 40px rgba(0,0,0,.45)`, toast `0 10px 28px rgba(0,0,0,.45)`. Fokus: `0 0 0 3px rgba(237,235,229,.1)`.
- Garis 1px `--line`. Kontrol memakai `--line-strong`.

## 5. Layout app

| Area | Ukuran | Latar |
|---|---|---|
| Icon rail | 48px | `--side` |
| Sidebar project | 280px | `--side` |
| Bar tab | 44px | `--bg` dengan garis bawah |
| Area tengah | fleksibel, kolom baca 720px | `--bg` |
| Panel kanan | 300px | `--side` |
| Status bar | 26px | `--side` |

- Item nav aktif: latar `--hover` dan garis kiri 3px `--accent`.
- Ikon: garis (gaya Lucide), 18px, `stroke-width: 1.7`, ujung bulat, tanpa isi.

## 6. Komponen

- **Tombol:** tinggi 32–36px, pill. Utama: isi `--accent`, teks `--accent-ink`, hover putih. Sekunder: transparan dengan border `--line-strong`. Ghost: tanpa border, hover `--hover`. Bahaya: teks `--red`, border tint merah.
- **Input:** latar `--bg`, border `--line-strong`, radius 10px, padding 10×14.
- **Composer:** hanya di tampilan chat orchestrator. Lebar `min(760px, 100% - 32px)`, radius 20px, latar `--raised`. Tombol alat 32px, tombol agent (`Claude Code ▾`) untuk ganti agent orchestrator. Tombol kirim lingkaran 34px off-white dengan panah gelap. Di bawahnya baris meta mono: id orchestrator · agent, worktree.
- **Thread chat:** kolom 720px, jarak antarpesan 22–28px. Jawaban agent teks polos tanpa gelembung. Kartu tool: mono 12px, border `--line`, radius 8px. Aksi pesan (salin, ulang) 32px, muncul saat hover.
- **Bar izin:** latar `--amber-bg`, border `--amber-line`, teks `--amber`. Tombol Izinkan: isi amber, teks `--accent-ink`. Tolak: sekunder.
- **Kartu workspace (sidebar):** radius 12px, padding 10px. Baris 1: judul, badge status, umur (mono). Baris 2: tanda agent dan nama agent (mono 11.5px).
- **Kanban:** kolom latar `--side`, border `--line`, radius 16px. Kartu latar `--raised`, radius 14px, padding 12px. Baris terakhir output dalam mono `--faint`.
- **Tab segmen:** pill. Yang terpilih dibalik: latar `--text`, teks `--bg`.
- **Terminal:** polos seperti terminal asli. Mengisi seluruh area tengah tanpa kartu, border, atau radius, latar `--bg`, mono 13px, teks `--text-body`. Input langsung di baris prompt `>` di bawahnya (Enter kirim), tanpa composer. Di atasnya hanya strip 36px berisi nama, agent, status, dan pill Needs you bila perlu.
- **Keadaan kosong:** judul dithering di atas medan titik, satu kalimat, lalu 2–4 chip saran tinggi 44px.
- **Popover:** 280px, radius 14px, latar `--raised`, bayangan popover.

## 6a. Latar titik dan judul dithering

Diambil dari tampilan MIRA v2. Monokrom: titik off-white di atas `--bg`, tanpa oranye.

- **Medan titik:** hanya di empty state chat orchestrator (saat thread masih kosong). Begitu ada pesan/item, thread memakai latar polos `--bg`. Tidak pernah di terminal (worker atau tampilan terminal orchestrator) dan tidak di halaman lain. `<canvas>` di belakang area tengah, `pointer-events: none`. Konten di atasnya (`z-index` lebih tinggi). Bar tab memakai `rgba(10,10,9,.86)` supaya titik tidak mengganggu.
  - Grid 6px, titik 1.6px, warna `rgba(237,235,229,.2–.54)`.
  - Kepadatan dari value noise dua skala (≈210px dan ≈70px) plus sedikit acak, lalu matriks Bayer 4×4. Hasilnya gumpalan titik dengan area kosong di antaranya.
  - Digambar ulang saat ukuran berubah (`ResizeObserver`), statis selain itu.
- **Judul dithering:** hanya untuk judul besar di Beranda dan keadaan kosong orchestrator (Beranda tanpa medan titik). Teks Geist 700 dengan tracking rapat digambar ke canvas lalu disampel per 3px jadi titik 2.6px. Selalu ada `<h1>` asli yang tersembunyi secara visual untuk pembaca layar.
- Kartu, terminal, dan panel tetap punya latar padat, jadi teks isi tidak pernah di atas titik.

## 6b. Sidebar bisa diperkecil

- Lebar penuh 280px, mode kecil 56px. Tombol ikon panel (`aria-label` "Perkecil sidebar" / "Lebarkan sidebar") di samping kotak cari dan di atas mode kecil.
- Mode kecil menampilkan tiap workspace sebagai tombol 38px berisi kode pendek (`O1`, `T1`, …) dengan titik status di pojok, nama lengkap di `title` dan `aria-label`.

## 6c. Panel "Lompat ke" (Ctrl K)

Perilakunya mengikuti search di Orca (dari pengamatan tampilan, bukan kode), gayanya mengikuti dokumen ini.

- Dibuka dari kotak Cari di sidebar, ikon cari di sidebar kecil, atau Ctrl K / Cmd K di mana saja.
- Modal di atas tengah, lebar `min(880px, 100% - 48px)`, latar `--raised`, radius 16px, bayangan popover, latar belakang digelapkan `rgba(5,5,4,.55)`. Klik di luar menutup.
- Kotak input 48px dengan tombol Filter di kanan (semua, chat, workspace).
- Dua bagian dengan judul mono kapital 11px: **Chat dan terminal terakhir** (orchestrator dan terminal worker, chip project · workspace, pintasan `Ctrl 1…`) dan **Workspace terakhir** (titik status, umur, label `primary`, branch mono, chip project).
- Baris terpilih: latar `#262521` dan border `#3f3d37`. Hover memindah pilihan.
- Keyboard: ↑↓ pindah, Enter buka, Esc tutup, Tab ganti filter. Petunjuknya tampil di footer modal dengan `kbd` mono.
- Hasil kosong: satu kalimat "Tidak ada chat atau workspace yang cocok dengan …".

## 6d. Beberapa orchestrator per project

- Satu project bisa punya beberapa orchestrator (`O1`, `O2`, …), masing-masing dengan agent sendiri (mis. O1 Claude Code untuk fitur scraping, O2 Antigravity untuk export PDF).
- Tiap orchestrator dapat git worktree dan branch sendiri (`pandora/or1-…`). Worker-nya bekerja di worktree itu. Merge ke main selalu keputusan user.
- **Sidebar:** dikelompokkan per orchestrator. Baris orchestrator (judul fitur, `O1 · claude · orchestrator`), lalu worker-nya menjorok 24px. Tombol dashed "+ Orchestrator baru" di atas daftar, tepat di bawah baris branch project; di sidebar kecil berupa tombol `+` 36px di bawah garis pemisah. Terminal worker hanya tampil di sidebar.
- **Buka/tutup per orchestrator:** chevron 24px di kiri baris orchestrator (`aria-expanded`, label "Tutup terminal O1" / "Buka terminal O1"), berputar -90° saat tertutup. Tertutup menyembunyikan semua worker orchestrator itu, juga di sidebar kecil, dan meta baris berubah jadi `O1 · claude · 2 terminal`. Judul orchestrator menjorok 32px, worker 44px.
- **Beranda, Workspace aktif:** hanya workspace (orchestrator dan project), bukan terminal worker. Meta baris: `O1 · claude · 2 terminal · 1j`.
- **Orchestrator baru:** dialog 540px (gaya sama dengan panel Lompat ke): pilihan agent sebagai pill, worktree yang akan dibuat, "Login: Dikelola CLI". Tombol `+` di bar tab juga membuka dialog ini.
- **Ganti agent:** tombol agent di composer membuka popover berisi agent lain. Kalau chat masih kosong, langsung ganti. Kalau sudah ada isi, tampil kartu konfirmasi (latar `--raised`, bukan amber): agent lama menulis `.pandora/handoff.md`, agent baru dimulai di terminal baru di worktree yang sama dan membacanya, chat lama disimpan sebagai riwayat, worker tidak dihentikan. Semua lewat CLI resmi, tanpa token.
- **Workflow:** satu board per project. Kartu memberi label orchestrator (`O1`) di pojok kanan baris agent. Segmen filter "Semua / O1 · claude / O2 · agy" di samping tombol Task baru.
- Label pesan agent di chat memakai agent yang menulisnya, jadi riwayat sebelum dan sesudah ganti agent tetap jelas.

## 7. Aksesibilitas

- Kontras teks minimal 4.5:1. `--faint` di atas `--bg` dipakai hanya untuk meta, bukan isi.
- Semua kontrol adalah `<button>`, `<a>`, atau `<input>` dengan label. Tombol ikon wajib `aria-label`.
- Fokus terlihat (ring fokus di atas). Target klik minimal 32px di desktop.
- Status tidak hanya dibedakan warna: selalu ada label atau badge teks.

## 8. Yang dihindari

- Oranye atau warna terang di kontrol.
- Gradien, kaca, blur, glow.
- Kartu dengan border kiri tebal berwarna, kecuali bar izin dan item nav aktif.
- Emoji di UI.
- Logo, ikon, atau warna khas Orca dan herdr.
