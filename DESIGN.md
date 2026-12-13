# DESIGN.md: Pandora

Gaya visual Pandora. Diturunkan dari tampilan MIRA v2 ("switch v2"): hangat, hampir hitam, editorial, monokrom, banyak ruang. Yang diambil hanya tampilannya, bukan kodenya.

## 1. Prinsip

- **Monokrom hangat.** Hampir semua UI memakai abu-abu hangat. Aksen adalah off-white yang sama dengan teks.
- **Oranye hanya di logo dan seni** (titik latar di keadaan kosong). Tidak pernah di tombol, badge, atau teks.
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

  --brand-orange: #ff6b2c; /* logo dan seni saja */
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
- **Composer:** lebar `min(760px, 100% - 32px)`, radius 20px, latar `--raised`. Tombol alat 32px. Tombol kirim lingkaran 34px off-white dengan panah gelap. Di bawahnya baris meta mono: agent, worktree, repo.
- **Thread chat:** kolom 720px, jarak antarpesan 22–28px. Jawaban agent teks polos tanpa gelembung. Kartu tool: mono 12px, border `--line`, radius 8px. Aksi pesan (salin, ulang) 32px, muncul saat hover.
- **Bar izin:** latar `--amber-bg`, border `--amber-line`, teks `--amber`. Tombol Izinkan: isi amber, teks `--accent-ink`. Tolak: sekunder.
- **Kartu workspace (sidebar):** radius 12px, padding 10px. Baris 1: judul, badge status, umur (mono). Baris 2: tanda agent dan nama agent (mono 11.5px).
- **Kanban:** kolom latar `--side`, border `--line`, radius 16px. Kartu latar `--raised`, radius 14px, padding 12px. Baris terakhir output dalam mono `--faint`.
- **Tab segmen:** pill. Yang terpilih dibalik: latar `--text`, teks `--bg`.
- **Terminal:** latar `--side`, border `--line`, radius 10px, teks `--text-body`.
- **Keadaan kosong:** seni dithering, judul pendek, satu kalimat, lalu 2–4 chip saran tinggi 44px.
- **Popover:** 280px, radius 14px, latar `--raised`, bayangan popover.

## 6a. Seni dithering

Satu-satunya tempat warna oranye. Dipakai hanya di dua tempat: hero Beranda (cakrawala/planet terbit di kanan) dan keadaan kosong orchestrator (bola). Tidak di halaman kerja lain.

- Digambar di `<canvas>` dengan `image-rendering: pixelated`, bukan gambar.
- Bentuk dasar: bola dengan cahaya dari kiri atas plus halo yang memudar.
- Kuantisasi 4 tingkat dengan matriks Bayer 4×4 (ordered dithering).
- Piksel 3px dengan celah 1px, jadi terlihat sebagai grid titik.
- Palet bertingkat dari gelap ke terang: `rgba(255,77,94,.45)`, `rgba(255,107,44,.85)`, `#ffa94d`, `#ffd166`. Latar tetap `--bg`.
- Beberapa titik acak di halo sebagai "bintang".
- Statis. Kalau dianimasikan, hanya pelan dan berhenti saat `prefers-reduced-motion`.
- Teks tidak pernah ditaruh di atas bagian terang seni.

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
