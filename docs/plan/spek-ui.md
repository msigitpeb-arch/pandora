# Spek UI dan alur mengikuti UI upstream

Keputusan user 14 Des 2026: tampilan, alur, dan animasi Pandora mengikuti UI upstream. Sumber: dua rekaman layar user (`.oc-reports/rekaman/`, tidak di-commit): `Recording 2026-12-14 173053.mp4` (add project, create worktree) dan `chat & clu.mp4` (chat, respon, ganti model dan agent, CLI). Ukuran diambil dari frame 1920×1032 dan dibulatkan ke kelipatan 2. Source tidak dibuka (AGENTS.md bagian 2). Token warna ada di `DESIGN.md`.

Teks UI ditulis dalam bahasa Indonesia. Teks Inggris di kurung adalah teks asli UI upstream sebagai acuan.

Yang sengaja tidak ditiru: nama dan logo pihak ketiga, pemilih akun ("Google account"), host remote/SSH ("Run on", "Add remote host"), integrasi GitHub/GitLab/Jira, usage meter, dan izin "Full access" sebagai default.

## 1. Beranda (belum ada project)

- Area tengah latar `--bg`. Di tengah: logo Pandora dalam kotak 76px radius 14px, nama app 32px 700, kalimat "Tambahkan project untuk mulai." (`--muted`).
- Dua tombol sekunder berdampingan: "Tambah project" (ikon folder+) dan "Buat workspace" (ikon cabang).
- Di bawahnya daftar pintasan: label kiri `--muted`, `kbd` kanan ("Ctrl + N" untuk Buat workspace, "Ctrl + Shift + ↑/↓" untuk pindah workspace).
- Sidebar: kotak Cari di atas, judul "Project" dengan tombol `+`, teks "Belum ada workspace" di tengah.
- Panel kanan: "Pilih workspace untuk melihat file".

## 2. Tambah project

1. Klik "Tambah project" atau `+` di sidebar → dialog "Tambah project" (512px, scrim, animasi masuk 2.4).
   - Judul "Tambah project", subjudul "Tambahkan project untuk mulai bekerja."
   - Kartu besar "Pilih folder" (ikon folder, judul 14px 600, sub "Project lokal, repo Git, atau folder berisi banyak repo").
   - Label grup "CARA LAIN", lalu satu kartu berisi dua baris dipisah garis: "Clone dari URL" (ikon globe, sub "Clone repo Git remote") dan "Project baru" (ikon +, sub "Mulai dari folder kosong").
2. Klik "Pilih folder" → dialog folder native Windows (plugin dialog Tauri). Batal = kembali ke dialog tanpa perubahan.
3. Setelah folder dipilih: kartu-kartu meredup (opacity .45, tidak bisa diklik) dan bar bawah muncul (tinggi 40px, latar `--field`, radius 8px) berisi spinner 14px + "Memindai repository…".
4. Selesai: dialog tertutup (animasi keluar), project muncul di sidebar, toast kanan bawah "Project ditambahkan" + nama folder (ikon centang, tutup otomatis 4 dtk, tombol X).
5. Clone dari URL / Project baru: memakai alur Pandora yang ada, tampil di dalam dialog yang sama (panel diganti, tombol kembali `‹`).

### Worktree yang ditemukan

- Setelah project ditambahkan, core menjalankan `git worktree list --porcelain` (read-only) di repo itu dan di repo bawaan folder. Worktree selain main yang belum dikenal Pandora = "ditemukan".
- Kalau ada, di bawah baris project muncul banner yang bisa dibuka-tutup: "Menyembunyikan N worktree yang ditemukan ▾" dengan tombol X di kanan. Isinya dikelompokkan per path induk (mono 12px `--muted`, badge jumlah), tiap worktree berupa bullet branch (13px).
- Di bawahnya petunjuk "Bisa diubah nanti dari menu project." (latar `--field`, radius 6px, 12px) dan dua tombol sekunder kecil: "Tetap sembunyikan" dan "Tampilkan worktree".
- Pilihan disimpan per project (setting `project.<id>.show_discovered`). Worktree yang ditampilkan muncul sebagai baris worktree biasa (tanpa orchestrator) dan bisa dipakai di dialog Buat workspace.

### Baris sidebar

- Baris project 32px: avatar 18px (inisial di kotak berwarna, radius 4px), nama 14px 600. Hover menampilkan `▾` (lipat), `…` (menu project), `+` (buat workspace di project ini).
- Baris worktree/workspace 36px, radius 8px: judul 14px, ikon rumah untuk `main`, umur relatif di kanan ("baru", "5m", "2j") 12px `--faint`. Saat agent bekerja: spinner kuning 12px di depan judul. Terpilih: latar `--hover`.

## 3. Buat workspace (Ctrl N)

Dialog 520px, judul "Buat workspace", tombol X.

1. **Project** (select, avatar + nama, chevron). Hover memunculkan tooltip nama + remote origin.
2. **Buat dari [Opsional]**: di kanan label ada pill base branch mono ("origin/main ⌃⌄") yang membuka daftar branch. Di bawahnya tab ikon: ✦ Pintar, cabang (branch yang ada), Aa (nama). Tab aktif bergaris bawah 2px `--text`.
   - Pintar: input pencarian "Ketik nama, #1234, atau branch" dengan ikon cari kiri dan ikon emoji kanan. Mengetik memunculkan daftar saran di bawah input (branch yang cocok, "Buat branch baru <teks>").
   - Branch: daftar branch lokal/remote.
   - Aa: input "Nama workspace".
   - Input fokus: border `--focus` 2px.
3. **Agent [Opsional]** (ikon pengaturan di kanan label → halaman Agent): select "ikon Claude **Claude** · Opus 5.5 · Med" dengan ikon terminal (buka di Terminal vs Chat, toggle) dan chevron. Klik membuka picker 3 kolom (bagian 5).
4. **Lanjutan ▾** (collapsible): branch otomatis, catatan, mode checkout. Isinya mengikuti dialog Pandora yang ada.
5. Footer: toggle "Buat lagi" kiri, tombol utama "Buat" dengan `kbd` "Ctrl ↵" kanan. Tombol nonaktif bila project kosong.
6. Setelah Buat: dialog tertutup, tab baru terbuka. Mode chat: empty state "Mulai chat dengan <agent>". Mode terminal: tab terminal menjalankan CLI agent di worktree.

## 4. Chat: dari kirim sampai jawaban

Kolom thread `min(736px, 100% - 48px)`, tengah, latar `--pane`. Composer di bawah kolom yang sama.

Urutan yang terlihat (dari rekaman, 30 fps):

| Waktu | Tampilan |
|---|---|
| t0 (Enter) | Empty state hilang seketika. Gelembung user muncul di kanan tanpa animasi geser. Di bawahnya baris spinner 14px + "Mengirim ke Antigravity…" (`--muted`). Tombol kirim jadi tombol stop. |
| proses agent siap (≈3 dtk di rekaman) | Baris berganti: "Bekerja 0 dtk" (13px `--muted`), di bawahnya spinner + "Menunggu Antigravity…". Penghitung naik tiap detik. |
| token pertama | "Menunggu…" hilang. Teks jawaban mengalir per kata: kata baru masuk dengan opacity .35 lalu ke 1 dalam 200 ms. Di bawah teks berjalan ada spinner + "Bekerja…". |
| tool dipanggil | Blok tool muncul (bagian 4.2) di atas teks jawaban berikutnya. |
| selesai | "Bekerja N dtk" berganti "Selesai dalam N dtk" (Worked for). Spinner hilang. Baris aksi muncul di bawah jawaban: salin, balas, fork, naik ke pesan user, jam ("17.34"). Tombol stop kembali jadi kirim. |

- "Selesai dalam N dtk" bisa diklik: membuka/menutup daftar langkah (pemikiran dan tool). Default tertutup setelah selesai. Chevron muncul saat hover dan berputar 90° saat terbuka (150 ms).
- Gagal: "Gagal setelah N dtk" `--red` dan pesan error di bawahnya. Dihentikan: "Dihentikan setelah N dtk".
- Auto-scroll mengikuti teks yang mengalir selama user ada di bawah; kalau user menggulir ke atas, berhenti dan muncul tombol bulat "↓" di atas composer.

### 4.2 Blok tool

- Baris induk: ikon terminal 14px + "Menjalankan 1 perintah" lalu perintah singkat `--faint` (setelah selesai: "Menjalankan 1 perintah" → "1 perintah dijalankan"). Beberapa tool berturut digabung: "Menjalankan 3 perintah".
- Isi, menjorok 16px dengan garis kiri 1px `--line`: per perintah satu baris (ikon + perintah 13px, di kanan "exit 0" `--faint` atau "exit 1" `--red`, chevron). Output mono 12.5px dalam kotak `--raised` radius 8px, padding 8×12, maks 240px lalu scroll, terbuka saat berjalan, tertutup otomatis saat turn selesai.
- Tool baca/tulis file: "Membaca hitung.py", "Mengubah hitung.py" dengan path relatif, isi diff bila ada.

### 4.3 Baris aksi pesan

- Ikon 16px `--faint` (hover `--text`), jarak 12px: Salin (salin jawaban), Balas (kutip jawaban ke composer), Fork (buat workspace baru dari chat ini: belum diimplementasi → tombol tidak ditampilkan), Naik (scroll ke gelembung user turn ini), lalu jam 13px.
- Selalu terlihat untuk jawaban yang selesai.

## 5. Ganti model dan agent

### Pill composer

- "ikon agent **Nama model** Effort ▾" (mis. "**Gemini 4 Hydrogen** Med"). Nama model 600 `--text`, effort `--muted`.

### Picker (dari composer dan dari dialog Buat workspace)

Popover 520px (composer) muncul di atas pill, rata kanan dengan composer; di dialog muncul di bawah select.

- Atas: input "Cari semua agent dan model…" dengan ikon cari dan tombol muat ulang daftar di kanan.
- Kiri: rail ikon agent 36px (vertikal), agent aktif berlatar `--hover`. Di dialog Buat workspace, ikon pertama adalah "Terminal saja" (tanpa agent).
- Tengah: daftar model agent terpilih, baris 32px radius 6px, centang di model aktif, hover `--hover`.
- Kanan (dialog) atau bawah (composer): effort. Di dialog berupa kolom "Effort": Default, Low, Medium, High, Extra high, Max (sesuai `effort_values` agent), centang di yang aktif, lalu toggle "⚡ Fast" bila agent mendukung. Di composer berupa baris bawah: label effort singkat ("Med") + slider dengan titik per nilai (track `--accent`).
- Memilih model agent lain di composer: footer picker berubah "Pindah ke Claude untuk pesan berikutnya" + tombol "Batal". Pill langsung menampilkan agent/model baru.
- Animasi: fade + skala dari .98, 100 ms (3 frame di rekaman). Tutup: Esc, klik luar.

### Daftar model

- Agent ACP (agy, opencode): dari `configOptions` atau `models` hasil `session/new`. Core menyimpan daftar terakhir per agent (cache) supaya picker bisa diisi sebelum proses berjalan.
- Claude: daftar statis di `agents/claude.toml`.
- Agent tanpa mode chat (gemini, codex, copilot): tampil di rail dengan keterangan "Hanya terminal" dan tidak bisa dipilih di picker composer.

### Ganti agent di tengah chat

- Berlaku untuk pesan berikutnya. Saat pesan itu dikirim: proses agent lama dihentikan, agent baru dijalankan di worktree yang sama, dan thread mendapat pemisah: garis penuh `--line` dengan label tengah "ikon Antigravity → ikon **Claude**" (lama `--muted`, baru `--text` 600), jarak 28px atas-bawah.
- Konteks: pesan pertama ke agent baru diawali ringkasan riwayat thread (pesan user dan jawaban agent, terbaru dulu dipotong sampai 12.000 karakter) dengan pembuka "Lanjutan percakapan. Riwayat sebelumnya:". Gelembung user hanya menampilkan teks yang diketik user.
- Claude hanya bisa dipilih bila chat terstruktur Claude sudah diaktifkan di halaman Agent (opt-in dengan label risiko). Kalau belum: picker menampilkan "Aktifkan chat Claude di halaman Agent" dan model Claude tidak bisa dipilih.

## 6. Tab dan judul otomatis

- Bar tab 36px. Tab: ikon agent 14px + judul (maks 200px, elipsis) + X saat hover/aktif. Tab aktif latar `--hover` radius 6px. Saat agent bekerja, ikon agent diganti spinner kuning.
- Judul workspace chat: diambil dari pesan user pertama (huruf pertama kapital, maks 48 karakter, tanpa baris baru) bila workspace belum diberi nama oleh user. Pandora tidak memanggil API model untuk membuat judul.
- Tombol `+` di bar tab membuka menu 300px: input "Cari tab, file, agent…", baris ikon cepat (Terminal, Git, File baru, Pengaturan), daftar agent dengan submenu (Chat / Terminal, lalu model), "Pengaturan agent…".

## 7. Terminal (mode CLI)

- Tab terminal polos: prompt PowerShell di worktree, CLI agent dijalankan dengan flag model/effort dari picker. Latar `--bg`, mono 13px. Tidak ada composer.

## 8. Animasi

| Elemen | Masuk | Keluar |
|---|---|---|
| Dialog | scrim fade 150 ms; panel fade + skala .97→1, 160 ms ease-out | fade 120 ms |
| Popover / menu | fade + skala .98→1 dari titik jangkar, 100 ms | fade 80 ms |
| Toast | geser dari kanan 16px + fade, 200 ms | fade 150 ms |
| Kata streaming | opacity .35→1, 200 ms per kata | — |
| Spinner | putar 800 ms linear | — |
| Chevron | rotasi 150 ms | — |
| Hover baris | latar 100 ms | — |
| Gelembung user, blok tool | tanpa animasi | — |

Semua dimatikan saat `prefers-reduced-motion: reduce` (kecuali spinner melambat 2×).
