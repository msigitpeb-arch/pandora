# DESIGN.md: Pandora

Gaya visual Pandora. Diturunkan dari tampilan MIRA v2 ("switch v2"): hangat, hampir hitam, editorial, monokrom, banyak ruang. Yang diambil hanya tampilannya, bukan kodenya.

## 1. Prinsip

Sejak 14 Des 2026 tampilan dan alur Pandora mengikuti UI upstream (keputusan user), diukur dari rekaman layar dan pengamatan app yang berjalan, tanpa membaca source-nya. Detail per alur dan animasi ada di `docs/plan/spek-ui.md`.

- **Abu-abu netral, aksen biru.** UI memakai abu-abu netral gelap. Biru hanya untuk tombol utama, ring fokus, toggle aktif, dan slider.
- **Jawaban agent sebagai teks biasa**, pertanyaan user sebagai gelembung di kanan.
- **Warna status selalu bersama label teks.**
- **Tanpa gradien dan blur.** Bayangan hanya untuk popover, dialog, dan toast.
- **Gerak cepat dan halus:** 100–200 ms, dimatikan saat `prefers-reduced-motion`.
- Nama dan logo UI upstream tidak dipakai. Logo Pandora tetap.

## 2. Token warna

```css
:root {
  --side: #181818;        /* icon rail, sidebar, panel kanan, bar tab, status bar */
  --bg: #1f1f1f;          /* beranda, terminal */
  --pane: #272727;        /* area tengah workspace: thread chat */
  --raised: #2e2e2e;      /* composer, blok output tool, popover, input di thread */
  --popover: #242424;     /* popover picker agent/model, toast */
  --field: #272727;       /* input dan select di dialog */
  --hover: #333333;       /* hover, baris terpilih, gelembung user, tab aktif */
  --hover-accent: #404040;/* aksen hover netral, tombol kirim composer */
  --line: rgba(255, 255, 255, 0.07);        /* garis pemisah (putih 7%) */
  --line-strong: rgba(255, 255, 255, 0.15); /* border kontrol, input (putih 15%) */
  --line-focus: #4a4a4a;                    /* border composer saat fokus */
  --surface-float: rgba(0, 0, 0, 0.72);     /* permukaan melayang */
  --surface-dialog: rgba(23, 23, 23, 0.96); /* latar dialog */

  --text: #f0f0f0;        /* teks utama, judul */
  --text-body: #d9d9d9;   /* isi jawaban agent */
  --muted: #acacac;       /* "Worked for", teks redup/pendukung */
  --faint: #767676;       /* meta, waktu, placeholder, label grup */

  --accent: #0b7dcd;      /* tombol utama dialog, toggle aktif, slider */
  --accent-hover: #1a8ad9;
  --accent-ink: #ffffff;
  --focus: #737373;       /* ring fokus umum */
  --focus-dialog: #2b8be0;/* ring fokus input dialog */

  --scrim: rgba(0, 0, 0, 0.62);
  --amber: #e2c98f;       /* Needs you, izin */
  --amber-bg: #2c2618;
  --amber-line: #4a4128;
  --red: #ff6568;         /* destruktif, gagal */
  --green: #8fcf8a;       /* exit 0, Done, toast sukses */
  --diff-add: #a7d3a1;
  --diff-del: #ff6568;
  --status-ongoing: #eab308; /* bekerja */
  --status-asking: #f97316;  /* bertanya */
  --brand-orange: #ff6b2c;   /* logo Pandora saja */

  --radius: 10px;
  --radius-sm: 6px;
  --radius-md: 8px;
  --radius-xl: 14px;
  --header-h: 36px;
  --tabbar-h: 32px;
  --tab-pill-h: 26px;
  --pane-header-h: 24px;
  --gap-shell: 6px;
  --col-read-max: 46rem;
  --text-2xs: 11px;
  --text-3xs: 10px;
  --text-chat-code: 12px;
  --shadow-dialog: 0 24px 72px rgba(0, 0, 0, 0.55);

  --dur-fast: 150ms;
  --dur-dialog: 200ms;
  --dur-collapse-in: 200ms;
  --dur-collapse-out: 180ms;
  --dur-row: 180ms;
  --ease-standard: cubic-bezier(0.4, 0, 0.2, 1);
  --ease-out-expo: cubic-bezier(0.16, 1, 0.3, 1);
}
```

### Token dan perilaku motion

| Elemen | Masuk | Keluar |
|---|---|---|
| Popover, dropdown, menu, tooltip | 150ms (`--dur-fast`): opacity 0→1, scale .95→1, geser 8px dari sisi buka | 150ms kebalikannya |
| Dialog | 200ms (`--dur-dialog`): opacity + scale .95→1, bayangan `--shadow-dialog` | 200ms kebalikannya |
| Scrim dialog | fade 200ms (`--dur-dialog`) | fade |
| Collapse (blok tool, banner worktree) | tinggi `grid-template-rows` 0fr→1fr + opacity 200ms (`--dur-collapse-in`) | 180ms (`--dur-collapse-out`) |
| Chevron | rotasi 90° 150ms `--ease-standard` | sama |
| Baris sidebar masuk/lipat | 180ms (`--dur-row`) `--ease-out-expo` | sama |
| Toast | kanan bawah, 16px dari kanan, di atas status bar, lebar `min(26rem, 100vw - 2rem)`, geser dari bawah + fade 200ms | — |
| Spinner | ikon `Loader2` berputar 1 putaran/detik bertahap `steps(12)`; `prefers-reduced-motion`: ikon `Hourglass` diam | — |
| Isyarat memuat | tampil setelah jeda 250ms | — |

Semua animasi mati di `@media (prefers-reduced-motion: reduce)`.

### Status task dan worker

| Status | Titik | Label |
|---|---|---|
| Ready | `#767676` | Ready |
| On going | spinner kuning `#e0b341` 12px di tab dan sidebar | On going |
| Needs you | `#e2c98f` | Badge amber: latar `--amber-bg`, teks `--amber` |
| Review | `#c3b4e6` | Review |
| Done | `--green` | Done |
| Gagal | `--red` | Gagal |

## 3. Tipografi

- **Sans:** Geist 400/500/600 (dibundel lokal). **Mono:** Geist Mono 400/500.
- Body, jawaban agent, gelembung user, composer: 14px / 1.55. Jawaban `--text-body`.
- Judul dialog 18px 600. Subjudul dialog 14px `--muted`. Label field 13px `--muted`, tambahan "[Optional]" `--faint`.
- Label grup kapital ("OTHER WAYS TO ADD" → "CARA LAIN") 11px 600 `--faint`, tracking 0.04em.
- "Worked for 4s", "Working for 6s", waktu pesan, meta composer: 13px `--muted`/`--faint`.
- Mono: branch, path, perintah dan output tool, kode: 12.5–13px.

## 4. Bentuk dan jarak

- Radius: 6px (chip, kbd, tombol kecil), 8px (input, select, baris list, blok output), 10px (dialog, popover, toast), 14px (gelembung user, composer). Tombol bulat (kirim) 50%.
- Gelembung user: radius 14px semua sudut, latar `--hover`, padding 10×16, maks 70% lebar kolom.
- Jarak kelipatan 4. Antara gelembung user dan "Worked for": 28px. Antara jawaban dan baris aksi: 6px. Antar turn: 32px.
- Bayangan: popover/dialog `0 16px 40px rgba(0,0,0,.5)`, toast `0 8px 24px rgba(0,0,0,.45)`.
- Fokus: border `--focus` 1px + ring `0 0 0 1px var(--focus)` (total tampak 2px).

## 5. Layout app

| Area | Ukuran | Latar |
|---|---|---|
| Icon rail | 40px | `--side` |
| Sidebar project | 320px | `--side` |
| Bar tab | 36px | `--side`, tab aktif `--hover` radius 6px |
| Area tengah | fleksibel, kolom thread `min(736px, 100% - 48px)` | `--pane` (beranda `--bg`) |
| Panel kanan (file tree) | 340px | `--side` |
| Status bar | 24px | `--side` |

- Ikon: garis (Lucide), 16px di toolbar dan list, `stroke-width: 1.75`.
- Panel tengah punya sudut kiri atas 8px dan garis `--line` terhadap sidebar.

## 6. Komponen

- **Tombol:** tinggi 32px, radius 6px. Utama: isi `--accent`, teks putih 600, boleh membawa `kbd` "Ctrl ↵" (latar putih 20%, radius 4px). Sekunder: latar `--field`, border `--line-strong`. Ghost: tanpa border, hover `--hover`.
- **Input/select dialog:** tinggi 36px, latar `--field`, border `--line-strong`, radius 8px, padding 0 12px, ikon 16px di kiri. Select dengan chevron di kanan.
- **Toggle:** 28×16, off `#444`, on `--accent`, knob putih.
- **Composer:** lebar sama dengan kolom thread, radius 14px, latar `--raised`, border `--line-strong`, tinggi minimum 96px. Placeholder "Tanya apa saja, @ untuk file, / untuk perintah". Baris bawah: kiri `+` (lampiran) dan ikon perisai (izin), kanan pill agent+model ("ikon agent **Gemini 4 Hydrogen** Med ▾"), ring konteks 18px, mic, tombol kirim bulat 32px latar `#404040` ikon panah atas; saat agent bekerja berubah jadi kotak stop putih. Di bawah composer baris meta 13px `--faint`: worktree ("cek versi · Worktree"), branch mono. **Tanpa pemilih akun.**
- **Thread chat:** lihat spek. Gelembung user kanan; jawaban agent kiri teks polos; baris aksi di bawah jawaban selalu terlihat: salin, balas, fork, naik ke pesan user, jam.
- **Blok tool:** baris ringkas ikon terminal + "Running 1 command `cmd`" (`--muted`), di bawahnya menjorok 16px dengan garis kiri `--line`: judul perintah + `exit 0` di kanan + chevron; output mono dalam kotak `--raised` radius 8px, maks 240px lalu scroll.
- **Pemisah ganti agent:** garis tipis `--line` penuh, di tengahnya "ikon Antigravity → ikon Claude" 13px (agent lama `--muted`, agent baru `--text` 600).
- **Bar izin:** latar `--amber-bg`, border `--amber-line`, teks `--amber`. Izinkan = tombol amber, Tolak = sekunder.
- **Dialog:** lebar 512px (Add project) dan 520px (Create worktree), latar `--bg`/`#202020`, border `--line-strong`, radius 10px, padding 24px, scrim `--scrim`. Tombol tutup X 16px di kanan atas.
- **Popover picker agent/model:** lihat spek. Latar `#242424`, border `--line-strong`, radius 10px, bayangan popover.
- **Toast:** kanan bawah, 400px, latar `#242424`, border `--line-strong`, radius 10px, ikon centang lingkaran, judul 14px 600, isi 13px `--muted`, tombol X bulat di pojok kanan atas.
- **Baris sidebar:** project 32px (avatar 18px, nama 14px 600; saat hover muncul chevron, `…`, `+`). Worktree 36px, radius 8px, nama 14px, ikon rumah untuk `main`, umur ("now", "5m") 12px `--faint` di kanan; terpilih latar `--hover`.

## 6a. Latar titik dan judul dithering

Dihapus sejak tampilan mengikuti UI upstream. Area tengah memakai latar polos. Empty state chat: ikon chat 32px dalam kotak `--raised` radius 8px, "Mulai chat dengan <agent>" 14px 600, satu kalimat `--muted` di bawahnya.

## 6b. Sidebar bisa diperkecil

- Lebar penuh 280px, mode kecil 56px. Tombol ikon panel (`aria-label` "Perkecil sidebar" / "Lebarkan sidebar") di samping kotak cari dan di atas mode kecil.
- Mode kecil menampilkan tiap workspace sebagai tombol 38px berisi kode pendek (`O1`, `T1`, …) dengan titik status di pojok, nama lengkap di `title` dan `aria-label`.

## 6c. Panel "Lompat ke" (Ctrl K)

Perilakunya mengikuti search di UI upstream (dari pengamatan tampilan, bukan kode), gayanya mengikuti dokumen ini.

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
- **Orchestrator baru:** dialog "Buat workspace" (Ctrl N) sesuai `docs/plan/spek-ui.md` bagian 3.
- **Ganti agent (mode chat):** dari picker model di composer, berlaku untuk pesan berikutnya ("Pindah ke Claude untuk pesan berikutnya"). Thread tetap satu, diberi pemisah "Antigravity → Claude", dan riwayat chat dikirim ke agent baru sebagai konteks di pesan pertamanya. Mode terminal tetap memakai handoff `.pandora/handoff.md`. Semua lewat CLI resmi, tanpa token.
- **Workflow:** satu board per project. Kartu memberi label orchestrator (`O1`) di pojok kanan baris agent. Segmen filter "Semua / O1 · claude / O2 · agy" di samping tombol Task baru.
- Label pesan agent di chat memakai agent yang menulisnya, jadi riwayat sebelum dan sesudah ganti agent tetap jelas.

## 7. Aksesibilitas

- Kontras teks minimal 4.5:1. `--faint` di atas `--bg` dipakai hanya untuk meta, bukan isi.
- Semua kontrol adalah `<button>`, `<a>`, atau `<input>` dengan label. Tombol ikon wajib `aria-label`.
- Fokus terlihat (ring fokus di atas). Target klik minimal 32px di desktop.
- Status tidak hanya dibedakan warna: selalu ada label atau badge teks.

## 8. Yang dihindari

- Oranye di kontrol (oranye hanya logo Pandora).
- Gradien, kaca, blur, glow.
- Kartu dengan border kiri tebal berwarna, kecuali bar izin dan item nav aktif.
- Emoji di UI.
- Nama dan logo pihak ketiga (selain Pandora) atau herdr.
