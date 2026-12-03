# PRD — RisTI Definitive Edition

> **Dokumen ini adalah sumber kebenaran tentang tujuan (goals) website dan
> backend RisTI.** Setiap pekerjaan — frontend, backend, desain, atau apa pun —
> harus dicek terhadap dokumen ini dulu: kalau yang dikerjakan tidak ada di
> sini atau bertentangan dengan yang tertulis di sini, jangan dikerjakan
> sebelum user menyetujuinya. Kalau isi dokumen ini bertentangan dengan kode
> yang sudah ada, yang berlaku adalah dokumen ini + keputusan terbaru user,
> dan kode harus diperbaiki mengikuti dokumen ini.
>
> Status dokumen: dibuat 2026-12-03 dari keadaan proyek yang sudah ada
> (bukan dari nol). Bagian "Status saat ini" mencatat apa yang sudah jadi
> dan apa yang masih terbuka pada tanggal itu.

## 1. Ringkasan produk

**RisTI Definitive Edition** adalah website dan sistem internal untuk
**RisTI — Fine Arts, Architecture & Systems Institute**. Produk ini punya
dua sisi yang saling melengkapi:

1. **Website publik** — etalase institusi: beranda, program studi, acara,
   berita, dan formulir inquiry (minat). Arsitektur dan struktur informasinya
   direkonstruksi dari `https://www.saic.edu/` (via MCP REA), lalu dibangun
   ulang sebagai kode sendiri.
2. **Sistem internal (admin)** — alat kerja pengurus, di dalam satu backend
   yang sama:
   - **Sekum (Sekretaris Umum / Administrasi):** surat, absen, jadwal &
     proker, inventaris, pedoman.
   - **Bendum (Bendahara / Perbendaharaan):** kas umum, RAB, arsip, OFA
     (One For All), SPJ, laporan keuangan, dashboard.

Satu repo, dua aplikasi: `frontend/` (Next.js) dan `backend/` (Rust Axum).
Repo ini **privat** dan harus tetap privat — file env production sengaja
ikut masuk git (lihat `.gitignore`).

## 2. Goals — tujuan website dan backend

| # | Goal | Ukuran keberhasilan |
|---|---|---|
| G1 | Website publik menampilkan profil institusi secara lengkap dan rapi: beranda 14 blok, program, acara, berita, pencarian | Semua halaman bisa dibuka, data selalu live dari backend, tanpa error |
| G2 | Calon mahasiswa/pengunjung bisa mengirim inquiry dan inquiry itu tersimpan | `POST /api/inquiries` mengembalikan `201`, tersimpan di SQLite, bisa dilihat admin |
| G3 | Sekum bisa menjalankan administrasi surat, absen, inventaris, dan pedoman dari sistem | Semua modul Sekum bisa dipakai end-to-end lewat API (dan nantinya lewat UI admin) |
| G4 | Bendum bisa mengelola uang secara tertib dan bisa dipertanggungjawabkan | Kas tercatat dalam rupiah bulat, RAB berstatus jelas, SPJ bisa diunduh (JSON/CSV/PDF), laporan keuangan tersedia |
| G5 | Dana OFA (One For All) tercatat masuk dan terbagi secara transparan | Pemasukan dan pembagian tercatat, rekap menunjukkan sisa, aturan bagi bisa disimpan sebagai preset |
| G6 | Pimpinan (ketua) bisa menyetujui RAB dan SPJ, dan melihat dashboard | Approval hanya bisa dilakukan ketua/admin; dashboard menunjukkan saldo kas, kalender, dan peringatan over-budget |
| G7 | Keamanan dan jejak: hanya peran yang berhak yang bisa membaca/mengubah data sensitif, semua perubahan tercatat | Role matrix dipatuhi (401/403 pada akses yang tidak berhak), audit log mencatat siapa melakukan apa |
| G8 | Sistem mudah dijalankan ulang dari nol oleh siapa pun yang diberi akses repo | Ikuti `README.md` (setup from scratch) → backend jalan di port 8080, frontend di port 3005, login pertama berhasil |

## 3. Pengguna dan peran

| Pengguna | Yang bisa dilakukan |
|---|---|
| Pengunjung (tanpa login) | Membaca website publik; mengirim inquiry; mengisi absen lewat link QR (tanpa login, hanya di dalam jendela waktu kegiatan) |
| `anggota` | Membaca data umum internal (surat, jadwal, dashboard non-keuangan) |
| `sekum` | Semua administrasi Sekum (surat, template, absen, inventaris, pedoman, proker/kegiatan) |
| `bendum` | Semua perbendaharaan (kas, RAB, arsip, OFA, SPJ, laporan) |
| `ketua` | Membaca keuangan + menyetujui RAB dan SPJ |
| `admin` | Semua hal di atas + mengelola user |

Aturan peran ada di `backend/IMPLEMENTATION.md` (role matrix). **Jangan
melonggarkan peran tanpa persetujuan user.**

## 4. Ruang lingkup

### Termasuk

- Website publik (beranda, programs, events, news, search, inquiry).
- Sistem Sekum: surat masuk/keluar + disposisi, template surat, absensi
  (+ QR self-service), jadwal & proker, inventaris (+ pinjam/kembali),
  pedoman berversi.
- Sistem Bendum: kas umum, RAB per proker, arsip, OFA, SPJ (JSON/CSV/PDF),
  laporan per proker & laporan bendahara, dashboard kalender + kas.
- Auth (bcrypt, Bearer <redacted> 30 hari), upload file (maks 10 MB),
  audit log.

### Tidak termasuk (non-goals — jangan dikerjakan tanpa persetujuan user)

- Foto berhak cipta SAIC dan script pelacak/iklan pihak ketiga (batas
  clean-room: visual memakai komponen SVG generatif `ArtworkFrame`).
- Aturan bagi OFA yang tetap/baku — pembagian OFA selalu dikonfigurasi
  per distribusi atau lewat preset yang dibuat user; **jangan mengarang
  angka bagi**.
- PDF untuk template surat (masih JSON draft saja) — sampai user meminta.
- Menyelaraskan dengan pekerjaan Refly yang lama — diputuskan user untuk
  dilewati; Bendum dibangun baru dari planning doc.
- Mengubah API publik tanpa persetujuan user.

## 5. Status saat ini (per 2026-12-03)

### Sudah jadi dan terverifikasi

- **Frontend publik:** beranda + 14 blok, `/programs`, `/events`,
  `/events/[slug]`, `/news`, `/news/[slug]`, pencarian, inquiry.
  Verifikasi: `tsc`, `lint`, `build` lolos.
- **Backend publik:** `GET /api/health|alerts|shell|homepage|programs|
  events|news|search`, `POST /api/inquiries` (tersimpan di SQLite,
  skema v2, maks 500 baris).
- **Backend Sekum + Bendum:** semua modul Fase 0–4 selesai, termasuk
  SPJ PDF, QR absen, preset aturan OFA, dan inquiry di SQLite.
  Verifikasi: `cargo clippy` bersih, `cargo test` 23 lolos, 72 + 38
  live curl checks 0 gagal. Backend production di port 8080 sudah
  menjalankan build terbaru (restart 2026-12-03 16:45 WITA).
- **Skill agent:** Ponytail terpasang di `ponytail/` + router
  `ponytail/AGENT.md`; semua agent wajib baca itu dulu (lihat §10).
- **Git:** commit lokal `f64d69e` (backend) belum di-push — butuh
  Personal Access Token GitHub atau push manual dari laptop.

### Masih terbuka (belum dikerjakan)

1. **UI admin (dashboard Sekum/Bendum) belum ada.** Backend admin
   sudah lengkap, tapi frontend hanya punya halaman publik — belum ada
   halaman `/admin` untuk login, surat, kas, RAB, SPJ, dan lain-lain.
   Ini pekerjaan frontend terbesar berikutnya.
2. **Password admin sementara belum diganti.** Akun seed
   `admin@risti.local` masih memakai password sementara yang tertulis
   di `README.md`/`IMPLEMENTATION.md`. Harus diganti lewat
   `POST /api/admin/auth/change-password` segera.
3. PDF output untuk template surat.
4. Push git ke origin (butuh PAT).
5. Figma GlassyDashboard (Trends/Metrics/Operations) masih terblokir
   limit tool-call Figma MCP Starter.
6. Disk laptop 90% penuh (±15 GB bebas) — ada >25 GB kandidat bersih-bersih,
   belum dipilih user.

## 6. Frontend — apa yang perlu dikerjakan

### Yang sudah ada

- Stack: Next.js 16.5 (App Router, Turbopack), React 19, TypeScript 5,
  Tailwind CSS 4, `lucide-react`. Port **3005** (port 3000 sudah dipakai
  layanan lain). Alias `@/*` → `./src/*`.
- Halaman: `/` (beranda 14 blok), `/programs`, `/events`, `/events/[slug]`,
  `/news`, `/news/[slug]` — semuanya SSR `force-dynamic` + `cache:
  "no-store"` agar data selalu live dan `next build` tidak memanggil
  backend. Komponen: `SiteShell`, `HeroSection`, `CardCarousel`,
  `ProgramsExplorer`, `MediaExplorer`, `EventsAndNews`,
  `VideoTestimonials`, `ArtworkFrame`.
- Palet & tipografi: kanvas `#000000/#FFFFFF/#FAFAFA/#EDEDED/#DFDFDF/
  #5D6966`, aksen `#00A1CA/#F7DC05/#E1E327/#EC0B88/#FF7175/#00B0AB/
  #F99D1E/#EF4123`; font `Montserrat` + `Barlow Condensed`.
- Proxy: `next.config.ts` me-rewrite `/api/:path*` → backend
  (`API_INTERNAL_URL`, default `http://127.0.0.1:8080`).

### Aturan frontend (wajib)

- Jangan ubah struktur 14 blok beranda tanpa persetujuan user.
- Jangan masukkan foto berhak cipta atau tracker pihak ketiga.
- Jangan hapus script capture Figma di layout.
- Semua fetch ke backend lewat `src/lib/api.ts`; halaman dalam memakai
  `getShellData()` + satu fetch daftar, lalu saring kategori di memori
  (jangan fetch ganda).
- `params`/`searchParams` yang dinamis wajib di-`await`.

### Yang masih perlu dibuat (frontend)

1. **Halaman admin** (`/admin/...`): login (pakai token Bearer),
   lalu layar untuk Sekum (surat, absen + QR, inventaris, pedoman,
   jadwal) dan Bendum (kas, RAB, OFA, SPJ, laporan, dashboard).
   Ikuti role matrix §3 — sembunyikan menu/angka keuangan dari peran
   yang tidak berhak (sekum/anggota tidak melihat angka kas).
2. Perbaikan visual/konten hanya mengikuti desain Figma
   ("RisTI Definitive Edition — Website Design") dan PRD ini.

## 7. Backend — apa yang perlu dikerjakan

### Yang sudah ada

- Stack: Rust edition 2024, Axum 0.8, Tokio, Serde, rusqlite 0.32
  (bundled), bcrypt, printpdf (SPJ PDF), qrcode SVG. Port **8080**.
  Database `data/risti.db` (SQLite, WAL, migrasi berversi, skema v2).
  Upload `data/uploads/` (maks 10 MB; pdf/png/jpg/jpeg/docx/xlsx/csv).
- File: `src/main.rs`, `src/data.rs`, `src/routes.rs` (API publik),
  `src/db.rs`, `src/auth.rs`, `src/admin.rs`, `src/common.rs`,
  `src/sekum.rs`, `src/bendum.rs`, `src/spj_pdf.rs`.

### Modul dan aturan kunci

- **Auth:** bcrypt, token Bearer `rt_…` (30 hari), peran
  `admin/sekum/bendum/ketua/anggota`. Ganti password membatalkan semua
  sesi. Seed admin dibuat saat pertama jalan.
- **Sekum:** surat masuk nomor agenda `AG-YYYY-NNNN` (otomatis, unik)
  + disposisi; surat keluar `NNN/RisTI/MM/YYYY`; template surat dengan
  `{{variable}}` (render jadi draft surat keluar, edit template tidak
  mengubah surat yang sudah dibuat); absensi (hadir/izin/sakit/alpa,
  upsert per nama) + rekap + CSV; QR absen (link token `abs_…`, jendela
  buka saat kegiatan mulai, tutup 2 jam setelah selesai secara default,
  nama ganda = 409); inventaris (kode unik, pinjam/kembali + riwayat);
  pedoman berversi (versi baru mengarsipkan yang lama).
- **Bendum:** kas umum **rupiah bulat (integer)** — saldo dihitung dari
  transaksi, pembatalan menyimpan baris (`status=batal` + alasan, tanpa
  hapus diam-diam); RAB per proker (draf → diajukan → disetujui/revisi,
  item terkunci setelah diajukan; hanya bendum/admin/ketua yang bisa
  baca; yang menyetujui ketua/admin); arsip; **OFA** — pemasukan +
  pembagian (nominal/persen; persen dibekukan jadi nominal saat
  ditandai `dibagikan`); preset aturan OFA (item persen harus total
  tepat 100; preset awal **kosong** — user yang menentukan); SPJ per
  proker (JSON + CSV + PDF, berversi, status draf/diajukan/disetujui);
  laporan per proker & laporan bendahara (JSON + CSV); dashboard
  (saldo kas, proker aktif, kegiatan mendatang, transaksi terbaru,
  peringatan over-budget, ringkasan OFA).
- **Bersama:** tabel `proker` & `kegiatan` dipakai kedua sistem;
  `GET /api/admin/jadwal`; audit log mencatat siapa melakukan apa;
  file bertanda `keuangan` hanya bisa diunduh bendum/admin/ketua.

### Aturan backend (wajib)

- **API publik tidak boleh berubah** tanpa persetujuan user.
- Semua route admin di bawah `/api/admin/...`, selalu butuh token.
- Uang selalu integer rupiah — jangan pernah pakai float untuk uang.
- Jangan pernah mematikan backend dengan `pkill` yang luas; matikan
  dengan PID yang tepat.
- Setiap perubahan yang menyentuh logika non-trivial (cabang, loop,
  parser, uang, keamanan) harus disertai satu test kecil atau
  self-check (aturan Ponytail).

## 8. Kontrak frontend ↔ backend

- Frontend memanggil backend lewat rewrite `/api/*` (browser) dan
  `API_INTERNAL_URL` (server-side). CORS default mengizinkan
  `localhost:3000`, `localhost:3005`, `127.0.0.1:3005`.
- Bentuk respons API publik tidak berubah: halaman publik membaca
  `GET /api/homepage`, `/api/shell`, `/api/programs`, `/api/events`,
  `/api/news`, `/api/search`, dan mengirim `POST /api/inquiries`.
- Admin UI (saat dibangun) memanggil `/api/admin/...` dengan header
  `Authorization: Bearer <token>` dan mengikuti role matrix §3.
- Validasi inquiry: `name` 2–100 karakter, `email` valid (≤254,
  ada `@` dan domain bertitik), `level` salah satu dari
  `undergraduate|graduate|continuing`, `program` ≤120, `message`
  ≤1000; `q` pada pencarian ≤120 karakter (lebih dari itu = 400).

## 9. Urutan pengerjaan (rangkaian)

Urutan yang sudah terjadi — dan yang menjadi pola untuk pekerjaan
berikutnya:

1. **Rencana dulu** (planning doc), lalu eksekusi per fase.
2. **Fase 0 — Fondasi:** database + migrasi, auth + peran, file
   storage, audit log, data bersama (proker/kegiatan).
3. **Fase 1 — Sekum:** surat, template, absen, inventaris, pedoman.
4. **Fase 2 — Bendum:** kas, RAB, arsip, OFA.
5. **Fase 3 — SPJ & laporan:** SPJ (JSON/CSV/PDF), laporan.
6. **Fase 4 — Dashboard:** saldo, kalender, peringatan.
7. **Item tertunda:** PDF SPJ, QR absen, preset OFA, inquiry ke SQLite.
8. **Berikutnya (sesuai prioritas):**
   a. Ganti password admin sementara (§5).
   b. **UI admin frontend** — pekerjaan terbesar berikutnya (§6).
   c. PDF template surat.
   d. Push git ke origin.
   e. Lanjutkan Figma GlassyDashboard saat limit MCP pulih.

Setiap fase selesai harus lolos verifikasi §11 sebelum lanjut ke fase
berikutnya.

## 10. Aturan kerja untuk worker/agent apa pun

1. **Baca dulu:** `ponytail/AGENT.md` (router skill — pilih skill
   sesuai tugas: coding, review, audit, dst.), lalu **PRD ini**,
   lalu `AGENTS.md` dan `README.md` proyek.
2. Kerjakan hanya yang diminta user dan yang ada di PRD ini. Kalau
   user meminta sesuatu yang bertentangan dengan PRD, tanyakan dulu —
   PRD hanya berubah atas persetujuan user.
3. Jangan ubah proyek lain di home directory (`server/`, `website/`,
   `monitor-ung-app/`).
4. Jangan menambah dependensi hanya untuk beberapa baris kode; pakai
   yang sudah ada atau standar library (aturan Ponytail).
5. Tandai shortcut yang disengaja dengan komentar
   `shortcut: <batasnya>, <kapan harus diperbaiki>`.
6. Akhiri jawaban dengan 1–2 baris: apa yang dilewati/tidak dicek dan
   risiko yang user harus tahu.

## 11. Definition of Done & verifikasi

Sebuah pekerjaan dianggap selesai hanya kalau:

- Backend: `cd backend && cargo clippy --all-targets -- -D warnings
  && cargo test` bersih (saat ini: 23 test lolos).
- Frontend: `cd frontend && npx tsc --noEmit && npm run lint &&
  npm run build` bersih.
- Perilaku dicek live (bukan cuma "kode terlihat benar"): endpoint
  mengembalikan status dan bentuk yang dijanjikan di PRD ini, termasuk
  kasus 401/403 untuk peran yang tidak berhak.
- Tidak ada regresi pada API publik dan halaman yang sudah jadi.
- Perubahan dicatat: perbarui `README.md`/`backend/IMPLEMENTATION.md`
  bila endpoint, peran, atau cara jalan berubah; perbarui PRD ini bila
  goal atau ruang lingkup berubah (atas persetujuan user).

## 12. Keputusan yang sudah dibuat (decision log)

- OFA = "One For All" (dikonfirmasi user 2026-12-03).
- Pekerjaan Refly yang lama tidak dicari/diselaraskan; Bendum dibangun
  baru (user: skip).
- Repo privat; `.env.production` boleh masuk git karena repo privat.
- Frontend port 3005, backend port 8080.
- Preset aturan OFA mulai kosong; tidak ada angka bagi yang dikarang.
- Inquiries lama yang masih di memori tidak bisa dipulihkan (hilang
  saat restart sebelum migrasi SQLite).
- Ponytail dipakai sebagai skill wajib semua agent di repo ini.

## 13. Dokumen terkait

- `README.md` — setup dari nol, daftar endpoint, cara jalan.
- `AGENTS.md` — memori proyek: kontrak API, stack, palet, aturan operasi.
- `backend/IMPLEMENTATION.md` — detail implementasi admin (endpoint
  lengkap, role matrix, model data, verifikasi).
- `ponytail/AGENT.md` — router skill wajib untuk semua agent.
- Planning awal: `risTI-backend-planning-sekum-bendum.md` (di mesin
  Muse, bukan di repo).
