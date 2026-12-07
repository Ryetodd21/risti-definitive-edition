# PRD — RisTI Definitive Edition

> **Dokumen ini adalah sumber kebenaran tentang tujuan (goals) website dan
> backend RisTI.** Setiap pekerjaan — frontend, backend, desain, atau apa pun —
> harus dicek terhadap dokumen ini dulu: kalau yang dikerjakan tidak ada di
> sini atau bertentangan dengan yang tertulis di sini, jangan dikerjakan
> sebelum user menyetujuinya. Kalau isi dokumen ini bertentangan dengan kode
> yang sudah ada, yang berlaku adalah dokumen ini + keputusan terbaru user,
> dan kode harus diperbaiki mengikuti dokumen ini.
>
> Status dokumen: dibuat 2026-12-03 dari keadaan proyek yang sudah ada,
> diperbarui **2026-12-07** mengikuti implementasi Schema v3 (Organisasi
> & Open Recruitment) dan Schema v4 + Frontend (E-Learning Interaktif).

## 1. Ringkasan produk

**RisTI Definitive Edition** adalah website dan sistem internal untuk
**RisTI — Fine Arts, Architecture & Systems Institute**. Produk ini punya
empat modul dalam satu arsitektur terpadu:

1. **Website publik** — etalase institusi: beranda 14 blok, program studi,
   acara, berita statis, pencarian, dan formulir inquiry (minat), dibangun
   ulang secara clean-room dari `https://www.saic.edu/` (via MCP REA).
2. **Sistem internal (admin)** — alat kerja pengurus:
   - **Sekum (Sekretaris Umum / Administrasi):** surat, absen (+ QR),
     jadwal & proker, inventaris, pedoman.
   - **Bendum (Bendahara / Perbendaharaan):** kas umum, RAB, arsip, OFA
     (One For All), SPJ, laporan keuangan, dashboard.
3. **Organisasi & Open Recruitment (Schema v3)** — backend profil
   organisasi, master jabatan & divisi/bidang, pengurus & struktur,
   artikel CMS berbasis DB, serta pendaftaran & portal mandiri `pendaftar`.
4. **E-Learning Interaktif (Schema v4)** — platform belajar 4 kelas tetap
   dengan kunci 1 kelas per siswa, Video Gate bukti like IG/TikTok tanpa
   watch timer, 4 lab interaktif ber-UI terpisah dari gaya website, form
   evaluasi dengan auto-check + penilaian manual, dan upload E-Sertifikat
   manual oleh admin.

Satu repo, dua aplikasi: `frontend/` (Next.js) dan `backend/` (Rust Axum).
Repo ini **privat** dan harus tetap privat — file env production sengaja
ikut masuk git (lihat `.gitignore`).

## 2. Goals — tujuan website dan backend

| # | Goal | Ukuran keberhasilan |
|---|---|---|
| G1 | Website publik menampilkan profil institusi secara lengkap dan rapi: beranda 14 blok, program, acara, berita, pencarian | Semua halaman bisa dibuka, data selalu live dari backend, tanpa error |
| G2 | Calon mahasiswa/pengunjung bisa mengirim inquiry dan inquiry itu tersimpan | `POST /api/inquiries` mengembalikan `201`, tersimpan di SQLite, bisa dilihat admin |
| G3 | Sekum bisa menjalankan administrasi surat, absen, inventaris, dan pedoman dari sistem | Semua modul Sekum bisa dipakai end-to-end lewat API (dan lewat `/admin` atau UI admin penuh) |
| G4 | Bendum bisa mengelola uang secara tertib dan bisa dipertanggungjawabkan | Kas tercatat dalam rupiah bulat, RAB berstatus jelas, SPJ bisa diunduh (JSON/CSV/PDF), laporan keuangan tersedia |
| G5 | Dana OFA (One For All) tercatat masuk dan terbagi secara transparan | Pemasukan dan pembagian tercatat, rekap menunjukkan sisa, aturan bagi bisa disimpan sebagai preset |
| G6 | Pimpinan (ketua) bisa menyetujui RAB dan SPJ, dan melihat dashboard | Approval hanya bisa dilakukan ketua/admin; dashboard menunjukkan saldo kas, kalender, dan peringatan over-budget |
| G7 | Keamanan dan jejak: hanya peran yang berhak yang bisa membaca/mengubah data sensitif, semua perubahan tercatat | Role matrix dipatuhi (401/403 pada akses yang tidak berhak), audit log mencatat siapa melakukan apa |
| G8 | Sistem mudah dijalankan ulang dari nol oleh siapa pun yang diberi akses repo | Ikuti `README.md` (setup from scratch) → backend jalan di port 8080, frontend di port 3005, login pertama berhasil |
| G9 | Organisasi & Open Recruitment (migrasi fitur `Risti-website`) siap dipakai aman tanpa menyentuh fitur lama | Profil org, jabatan, divisi, pengurus, artikel CMS, dan oprec tersedia di backend (Schema v3); `pendaftar` terisolasi `403` dari `/api/admin/*` |
| G10 | E-Learning Interaktif 4 kelas berjalan ringan, aman, dan sesuai aturan kelas | Siswa terkunci ke 1 kelas, gate screenshot like membuka materi & absen, 4 lab (Network/Cinema/Programming/Design) & form dinilai sesuai aturan |

## 3. Pengguna dan peran

| Pengguna | Yang bisa dilakukan |
|---|---|
| Pengunjung (tanpa login) | Membaca website publik; mengirim inquiry; mengisi absen lewat link QR (tanpa login, hanya di dalam jendela waktu kegiatan) |
| `anggota` | Membaca data umum internal (surat, jadwal, dashboard non-keuangan) |
| `sekum` | Semua administrasi Sekum (surat, template, absen, inventaris, pedoman, proker/kegiatan) |
| `bendum` | Semua perbendaharaan (kas, RAB, arsip, OFA, SPJ, laporan) |
| `ketua` | Membaca keuangan + menyetujui RAB dan SPJ; peserta E-Learning (`LearnerAuth`) |
| `pendaftar` | Akses portal mandiri `/api/pendaftar/*` (cek status, lengkapi 7 field profil, unggah foto/CV); boleh menjadi peserta E-Learning (`LearnerAuth`); **ditolak `403` pada seluruh `/api/admin/*`** |
| `admin` | Semua hal di atas + mengelola user, master organisasi, reset kelas & sertifikat E-Learning, serta berperan sebagai **pemateri** (buat materi/template, audit bukti like, nilai manual) |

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
- Sistem Organisasi & Open Recruitment (Schema v3 backend): profil organisasi, master jabatan & divisi/bidang, pengurus & struktur, artikel CMS, pendaftaran & portal mandiri pendaftar.
- E-Learning Interaktif (Schema v4 backend + frontend): 4 kelas (`it-network`, `cinematography`, `programming`, `graphic-design`), kunci 1 kelas per siswa, Video Gate IG/TikTok (screenshot like), `form_only` / `lab_and_form`, 4 UI lab terpisah murni CSS/SVG/Canvas + `lucide-react`, auto-check + grading manual admin, serta upload E-Sertifikat manual & verifikasi publik.
- Auth (bcrypt, Bearer `rt_…` 30 hari, ekstraktor `AuthUser`/`PendaftarAuth`/`LearnerAuth`), upload file (maks 10 MB umum/keuangan, 2 MB bukti/lampiran/berkas, 5 MB sertifikat), audit log.

### Tidak termasuk (non-goals — jangan dikerjakan tanpa persetujuan user)

- Foto berhak cipta SAIC dan script pelacak/iklan pihak ketiga (batas
  clean-room: visual memakai komponen SVG generatif `ArtworkFrame`).
- Aturan bagi OFA yang tetap/baku — pembagian OFA selalu dikonfigurasi
  per distribusi atau lewat preset yang dibuat user; **jangan mengarang
  angka bagi**.
- PDF untuk template surat (masih JSON draft saja) — sampai user meminta.
- Menyelaraskan dengan pekerjaan Refly yang lama — diputuskan user untuk
  dilewati; Bendum dibangun baru dari planning doc.
- Mengubah API publik katalog tanpa persetujuan user.
- **E-Learning:** tanpa watch timer video, tanpa role `pemateri` terpisah (digabung ke `admin`), tanpa PHP maupun PHP-WASM (kelas programming mentok di HTML, CSS, JavaScript, dan Bootstrap 5), serta tanpa generator PDF otomatis untuk E-Sertifikat (diunggah manual oleh `admin`).

## 5. Status saat ini (per 2026-12-07)

### Sudah jadi dan terverifikasi

- **Frontend publik:** beranda + 14 blok, `/programs`, `/events`,
  `/events/[slug]`, `/news`, `/news/[slug]`, pencarian, inquiry.
- **Frontend `/admin` console uji:** `frontend/src/app/admin/page.tsx`
  untuk pengujian endpoint Sekum, Bendum, Users, dan Inquiries dengan
  token Bearer sementara.
- **Frontend E-Learning Interaktif:** `/elearning`, `/elearning/materi/[id]`,
  `/elearning/sertifikat`, `/elearning/studio`, beserta 4 lab UI terpisah
  (`NetworkPacketLab`, `CinemaStudioLab`, `ProgrammingSandboxLab`,
  `DesignWorkspaceLab`), Video Gate, dan panel form tanpa dependensi baru.
  Verifikasi frontend: `npx tsc --noEmit` & `npm run lint` bersih (0 error);
  `npm run build` exit `0`.
- **Backend lengkap (Schema v4):**
  - Publik & Inquiry SQLite (`data.rs`, `routes.rs`).
  - Sekum + Bendum + PDF SPJ + QR Absen + OFA Preset (`sekum.rs`, `bendum.rs`, `spj_pdf.rs`).
  - Organisasi + Open Recruitment (`organisasi.rs`, `oprec.rs`, `PendaftarAuth`).
  - E-Learning Interaktif (`elearning.rs`, `LearnerAuth`).
  - Verifikasi: `cargo build` & `cargo clippy --all-targets -- -D warnings`
    bersih; `cargo test` **32 lolos, 0 gagal**; uji live HTTP E2E + Next.js
    SSR pada port sementara `18081`/`13005` dengan DB `/tmp` **38/38 cek lolos**.

### Masih terbuka (belum dikerjakan)

1. **Frontend Organisasi & Open Recruitment + UI penuh Sekum/Bendum:**
   backend Schema v3 sudah lengkap, namun rute frontend `/tentang`,
   `/struktur-organisasi`, `/artikel`, `/pendaftaran`, `/pendaftar`, dan
   halaman admin penuh di luar console `/admin` masih menunggu pengerjaan
   Tahap 2 (`plan.md`).
2. **Restart layanan produksi (port `8080` & `3005`) & uji GUI browser nyata:**
   verifikasi E2E v4 memakai proses sementara di `/tmp`; server produksi
   perlu di-restart untuk memuat build terbaru, dan interaksi browser GUI
   (drag/drop, webcam, embed IG/TikTok/Figma/Canva) belum diuji langsung.
3. **Password admin sementara belum diganti.** Akun seed
   `admin@risti.local` masih memakai password sementara yang tertulis
   di `README.md`/`IMPLEMENTATION.md`. Harus diganti lewat
   `POST /api/admin/auth/change-password` segera.
4. PDF output untuk template surat & push git ke origin.
5. Figma GlassyDashboard (Trends/Metrics/Operations) terblokir limit tool-call Figma MCP Starter; kandidat bersih-bersih disk laptop belum dipilih user.

## 6. Frontend — apa yang perlu dikerjakan

### Yang sudah ada

- Stack: Next.js 16.5 (App Router, Turbopack), React 19, TypeScript 5,
  Tailwind CSS 4, `lucide-react`. Port **3005** (port 3000 sudah dipakai
  layanan lain). Alias `@/*` → `./src/*`.
- Halaman yang sudah ada:
  - Publik: `/` (beranda 14 blok), `/programs`, `/events`, `/events/[slug]`, `/news`, `/news/[slug]` — semuanya SSR `force-dynamic` + `cache: "no-store"`.
  - Admin console uji: `/admin` (`frontend/src/app/admin/page.tsx`) untuk menguji endpoint Sekum & Bendum.
  - E-Learning Interaktif: `/elearning`, `/elearning/materi/[id]`, `/elearning/sertifikat`, dan `/elearning/studio` memakai `src/lib/elearning-api.ts` + `src/lib/elearning-types.ts`. Keempat UI lab (`NetworkPacketLab`, `CinemaStudioLab`, `ProgrammingSandboxLab`, `DesignWorkspaceLab`) **sengaja berbeda dari UI website editorial** agar menyerupai ruang kerja alat masing-masing (Cisco Packet Tracer, Dark NLE CapCut + Viewfinder, W3Schools Tryit, Studio Figma/Canva + Low-Fi Wireframe) dengan CSS/SVG/Canvas murni + `lucide-react`.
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

- Halaman `/admin` terpadu (dashboard visual penuh Sekum/Bendum di luar console uji saat ini) serta frontend Organisasi & Open Recruitment (`/tentang`, `/struktur-organisasi`, `/artikel`, `/pendaftaran`, `/pendaftar`) sesuai [`plan.md`](plan.md) §5.
- Perbaikan visual/konten hanya mengikuti desain Figma ("RisTI Definitive Edition — Website Design") dan PRD ini; identitas visual 4 lab E-Learning dipertahankan terpisah per kelas.

## 7. Backend — apa yang perlu dikerjakan

### Yang sudah ada

- Stack: Rust edition 2024, Axum 0.8, Tokio, Serde, rusqlite 0.32
  (bundled), bcrypt, printpdf (SPJ PDF), qrcode SVG. Port **8080**.
  Database `data/risti.db` (SQLite, WAL, migrasi berversi, **skema v4**).
  Upload `data/uploads/` (umum/keuangan maks 10 MB; oprec/elearning bukti
  & lampiran maks 2 MB; sertifikat manual maks 5 MB).
- File (`backend/src/`): `main.rs`, `data.rs`, `routes.rs` (API publik
  & perakitan router), `db.rs`, `auth.rs` (`AuthUser`, `PendaftarAuth`,
  `LearnerAuth`), `admin.rs`, `common.rs`, `sekum.rs`, `bendum.rs`,
  `spj_pdf.rs`, `organisasi.rs`, `oprec.rs`, `elearning.rs`.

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
- **Organisasi & Oprec (`organisasi.rs`, `oprec.rs`):** profil organisasi & tanggal oprec WITA (`UTC+8`), master jabatan & divisi (tolak hapus `409` jika dipakai), pengurus + self-service `/api/admin/pengurus/me`, artikel CMS, dan pendaftar terisolasi di `/api/pendaftar/*` (kelengkapan 7 field).
- **E-Learning Interaktif (`elearning.rs`):** 4 kelas tetap (`it-network`, `cinematography`, `programming`, `graphic-design`) dengan kunci 1 kelas (`UNIQUE(user_id)`), Video Gate IG/TikTok tanpa watch timer (`absen_at` tercatat saat unggah screenshot like), pilihan admin `form_only` / `lab_and_form`, auto-check server-side + grading manual admin (khusus gambar desain & status `lulus`/`revisi`), serta upload E-Sertifikat manual (`PDF`/`PNG`/`JPG`/`JPEG`).
- **Bersama:** tabel `proker` & `kegiatan` dipakai kedua sistem;
  `GET /api/admin/jadwal`; audit log mencatat siapa melakukan apa;
  file bertanda `keuangan` hanya bisa diunduh `bendum`/`admin`/`ketua`,
  `pendaftar` hanya `admin`/`sekum` atau pemilik, dan `elearning` hanya
  `admin` atau peserta pemilik berkas melalui `/api/elearning/files/{id}`.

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
- Bentuk respons API katalog publik tidak berubah (`GET /api/homepage`, `/api/shell`, `/api/programs`, `/api/events`, `/api/news`, `/api/search`, `POST /api/inquiries`), disertai API publik Schema v3 & v4 (`/api/media/{id}`, `/api/organisasi/*`, `/api/artikel*`, `/api/pendaftaran*`, `/api/elearning/kelas`, `/api/elearning/sertifikat/{kode}` — semuanya limit body `64 KiB`).
- Portal Pendaftar (`/api/pendaftar/*`, `PendaftarAuth`, limit `3 MiB`), peserta E-Learning (`/api/elearning/*`, `LearnerAuth`, limit `3 MiB`), dan Admin/Sekum/Bendum/E-Learning Studio (`/api/admin/*`, `AuthUser`, limit `10 MiB`) selalu memakai header `Authorization: Bearer <token>` dan mengikuti role matrix.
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
7. **Schema v3 — Organisasi & Open Recruitment (Backend):** `MIGRATION_V3`, `organisasi.rs`, `oprec.rs`, `PendaftarAuth`.
8. **Schema v4 & Frontend — E-Learning Interaktif:** `MIGRATION_V4`, `elearning.rs`, `LearnerAuth`, serta halaman & 4 lab terpisah `/elearning*`.
9. **Berikutnya (sesuai prioritas):**
   a. Ganti password admin sementara (§5).
   b. **Frontend Organisasi/Oprec & UI admin penuh Sekum/Bendum** (`plan.md` §5).
   c. PDF template surat.
   d. Push git ke origin & restart server produksi (`8080`/`3005`).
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
  && cargo test` bersih (terverifikasi 2026-12-07: **32 test lolos**).
- Frontend: `cd frontend && npx tsc --noEmit && npm run lint &&
  npm run build` bersih.
- Perilaku dicek live (terverifikasi 2026-12-07: **38/38 cek** E2E +
  Next.js SSR lulus pada port sementara): endpoint mengembalikan status
  dan bentuk yang dijanjikan di PRD ini, termasuk kasus 401/403 untuk
  peran yang tidak berhak.
- Tidak ada regresi pada API publik dan halaman yang sudah jadi.
- Perubahan dicatat: perbarui `README.md`/`backend/IMPLEMENTATION.md`/`plan.md`/
  `AGENTS.md` bila endpoint, peran, atau cara jalan berubah; perbarui PRD ini
  bila goal atau ruang lingkup berubah (atas persetujuan user).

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
- Migrasi Organisasi/Oprec (`Risti-website` → `risti-definitive-edition`): ambil fitur, bukan kode Laravel/Blade-nya; bangun backend Schema v3 dulu dengan peran `pendaftar` terisolasi `403` dari `/api/admin/*` (dikonfirmasi 2026-12-07).
- E-Learning Interaktif (Schema v4, dikonfirmasi 2026-12-07): tanpa dependensi baru (CSS/SVG/Canvas murni + `lucide-react`); peran pemateri digabung ke `admin`; kunci 1 kelas per siswa; Video Gate IG/TikTok tanpa watch timer (unlock via screenshot bukti like + absensi); mode aktivitas `form_only` / `lab_and_form` dipilih admin; 4 lab ber-UI terpisah dari website editorial; programming tanpa PHP/PHP-WASM (mentok HTML/CSS/JS/Bootstrap 5); nilai angka/teks/konfigurasi di-auto-check kecuali gambar dicek manual admin; E-Sertifikat diunggah manual oleh admin.

## 13. Dokumen terkait

- `README.md` — setup dari nol, daftar endpoint, cara jalan.
- `AGENTS.md` — memori proyek: kontrak API, stack, palet, aturan operasi.
- `plan.md` — rencana migrasi Organisasi/Oprec & arsitektur E-Learning Interaktif.
- `backend/IMPLEMENTATION.md` — detail implementasi backend Schema v1–v4 (endpoint lengkap, role matrix, model data, verifikasi).
- `ponytail/AGENT.md` — router skill wajib untuk semua agent.
- Planning awal: `risTI-backend-planning-sekum-bendum.md` (di mesin
  Muse, bukan di repo).
