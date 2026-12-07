# RisTI Definitive Edition

Platform web akademik dan editorial yang dibangun dengan **Next.js (App Router, TypeScript, Tailwind CSS v4)** sebagai frontend dan **Rust (Axum 0.8 + Tokio)** sebagai API backend. Arsitekturnya direkonstruksi dari arsitektur live `https://www.saic.edu/` memakai MCP **REA** (`reverse-engineer-anything`).

> **Repo ini harus tetap privat.** File environment production (misalnya
> `.env.production`) sengaja ikut masuk git — lihat `.gitignore` dan catatan
> di [Setup dari Nol](#setup-dari-nol). Jangan pernah membuat repo ini publik.

## Asal-Usul Reverse Engineering (MCP REA)

- **Tangkapan Sumber**: `capture_browser_scenario` terhadap `https://www.saic.edu/` (Chromium `158.0.8127.18`, `1440x900`), ID bukti yang disimpan:
  `ev_1b74b2b04b8414c46b98d36c6b1462ea885df81928d1005d5113636b75bb06f1`
- **Arsitektur yang Diamati**: Drupal Pattern Lab (`themes/custom/saic`) yang tersusun dari 14 blok beranda plus polling alert dinamis:
  1. `block-alert-banner-block` -> `GET /api/alerts` (dimodelkan dari `GET https://www.saic.edu/alerts`)
  2. `cc--header` (`cc--utility-quick-links`, `cc--utility-menu`, `cc--main-menu`, `cc--search-form`)
  3. `cc--hp-hero` (wordmark lockup, latar kinetik dengan `Pause Motion` / `Play Motion`, nav utama di bawah + dialog Search)
  4. `cc--three-col-links` (3 kartu deadline & pengumuman)
  5. `cc--full-width-cta` ("Curious. Bold. Ambitious." + kartu penghargaan peringkat `#2`)
  6. `cc--full-width-media-and-text` (sorotan International Studio Campus, full-width asimetris)
  7. `cc--manual-cards-carousel` #1 (carousel Heritage 5 kartu dengan tombol Prev/Next)
  8. `cc--video-testimonial` (3 kartu suara mahasiswa vertikal 9:16 dengan modal cerita)
  9. `cc--manual-cards-carousel` #2 (carousel Careers & Practice 4 kartu)
  10. `cc--media-explorer` (Magazine Explorer interaktif 5 tab + 3 kartu promo edisi lama)
  11. `cc--featured-events` (pita marigold `#F99D1E` dengan filter kategori interaktif)
  12. `cc--news-cards-three-up` (grid Latest News 3 kolom)
  13. `cc--social-media-promo` & `cc--back-to-top`
  14. `cc--footer` (grid Swiss 4 kolom, modal Image/Artwork Credits, banner Cookie Notice)
- **Palet & Tipografi yang Diekstrak**:
  - Permukaan & Tinta: `#000000`, `#FFFFFF`, `#FAFAFA`, `#EDEDED`, `#DFDFDF`, `#5D6966`
  - Aksen: `#00A1CA` (cyan), `#F7DC05` (kuning), `#E1E327` (chartreuse), `#EC0B88` (magenta), `#FF7175` (coral), `#00B0AB` (teal), `#F99D1E` (marigold), `#EF4123` (vermilion)
  - Pasangan Font: **Montserrat** + **Barlow Condensed** (`next/font/google`), dimodelkan dari `Gotham A/B` + `Gotham Narrow A/B`.
- **Batasan Clean-Room**: Foto milik SAIC dan beacon iklan/analitik pihak ketiga yang terlihat saat penangkapan sengaja tidak dipakai; visual memakai komposisi SVG generatif ala Swiss/Bauhaus (`ArtworkFrame`).

## Arsitektur & Skala yang Diasumsikan

- **Backend (`backend/`)**: Satu proses server HTTP Axum 0.8 yang menyajikan katalog JSON publik plus sistem SQLite WAL Schema v4 (`backend/data/risti.db`, migrasi otomatis `v1` → `v4`, `UPLOAD_DIR=data/uploads`). Inquiry tersimpan persisten di SQLite (`MAX_INQUIRIES = 500`, `429` saat penuh); auth memakai hash bcrypt dan token Bearer (`rt_…`, 30 hari) dengan tiga ekstraktor peran: `AuthUser` (peran internal, menolak `pendaftar` `403`), `PendaftarAuth` (portal pendaftar), dan `LearnerAuth` (semua akun aktif pada E-Learning). Limit body: `64 KiB` (publik), `3 MiB` (`/api/pendaftar/*` & `/api/elearning/*`), `10 MiB` (`/api/admin/*`).
- **Frontend (`frontend/`)**: Next.js 16.5 App Router SSR (`force-dynamic`) yang mengambil endpoint backend lewat `API_INTERNAL_URL` (default `http://127.0.0.1:8080`) dan meneruskan request `/api/*` dari browser lewat rewrite di `next.config.ts`. Halaman yang tersedia saat ini meliputi katalog editorial publik (`/` 14 blok, `/programs`, `/events`, `/news`), console uji endpoint `/admin` untuk Sekum & Bendum, serta modul lengkap **E-Learning Interaktif** (`/elearning`, `/elearning/materi/[id]`, `/elearning/sertifikat`, `/elearning/studio`).

## Asal-Usul Lain (Organisasi, Open Recruitment & E-Learning)

- Fitur Organisasi & Open Recruitment (`organisasi.rs`, `oprec.rs`) dipindahkan fungsionalitasnya secara bersih dari `/home/terio-op/Risti-website` ke arsitektur Rust + SQLite Schema v3 (API backend telah aktif; halaman frontend publik/portal organisasi masih direncanakan di [`plan.md`](plan.md)).
- Modul E-Learning Interaktif (`elearning.rs`, Schema v4 + `frontend/src/app/elearning/*`) dibangun tanpa dependensi tambahan menggunakan CSS/SVG/Canvas murni dan ikon `lucide-react`.

## Setup dari Nol

### Prasyarat

- **Rust** (via [rustup](https://rustup.rs/)) — backend dibangun dengan toolchain stable. Periksa dengan `cargo --version` dan `rustc --version`.
- **Node.js 20+ dan npm** — frontend berjalan di Node.js. Periksa dengan `node --version` dan `npm --version`.
- **Git** — untuk clone repository.

### 1. Clone repository

```bash
git clone <private-repo-url>
cd risti-definitive-edition
```

Ganti `<private-repo-url>` dengan URL privat repository ini. Repository ini
harus tetap privat: file environment production (misalnya
`.env.production`) sengaja dilacak di git, dan `.gitignore` sengaja **tidak**
mengabaikannya. Yang diabaikan justru hasil build (`target/`, `.next/`,
`node_modules/`), database SQLite (`backend/data/*.db`), dan file yang
diunggah (`backend/data/uploads/`).

### 2. Setup backend (port `8080`)

```bash
cd backend
```

Tidak perlu setup database manual. Saat pertama jalan, server membuat
`data/risti.db` (SQLite, migrasi berjalan otomatis) dan folder
`data/uploads/`, lalu membuat satu user admin:

- Tanpa konfigurasi tambahan, adminnya adalah `admin@risti.local` dengan
  password sementara yang terdokumentasi `RisTI-Admin-Temp-2026!`. Log
  startup mencetak peringatan berisi password tersebut.
- Untuk memilih kredensial seed sendiri, atur sebelum pertama jalan:

```bash
ADMIN_EMAIL=admin@risti.local ADMIN_PASSWORD='<redacted>' PORT=8080 cargo run
```

Variabel environment (semuanya opsional):

| Variabel | Default | Arti |
| --- | --- | --- |
| `PORT` | `8080` | Port tempat backend mendengarkan |
| `DATABASE_PATH` | `data/risti.db` | File database SQLite |
| `UPLOAD_DIR` | `data/uploads` | Direktori file yang diunggah |
| `CORS_ORIGIN` | `http://localhost:3000,http://localhost:3005,http://127.0.0.1:3005` | Origin CORS yang diizinkan (dipisah koma) |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` | (admin sementara, lihat di atas) | Kredensial untuk admin pertama yang dibuat otomatis |
| `PUBLIC_BASE_URL` | `http://localhost:3005` | Origin yang ditulis ke dalam link QR absen |

Jalankan backend:

```bash
PORT=8080 cargo run
```

Atau jalankan binary yang sudah dibangun:

```bash
PORT=8080 ./target/debug/risti-definitive-backend
```

Periksa apakah sudah jalan:

```bash
curl http://127.0.0.1:8080/api/health
# {"status":"ok","service":"risti-definitive-edition-api"}
```

### 3. Setup frontend (port `3005`)

```bash
cd frontend
npm install
API_INTERNAL_URL=http://127.0.0.1:8080 npm run dev -- -p 3005
```

Buka `http://127.0.0.1:3005/`. Port `3000` sudah dipakai layanan lain di
mesin host, jadi frontend berjalan di port `3005`.

### 4. Login pertama (admin)

Login dengan admin seed dan segera ganti password sementaranya — mengganti
password membatalkan semua sesi:

```bash
# Login, salin "token" dari respons
curl -X POST http://127.0.0.1:8080/api/admin/auth/login \
  -H 'content-type: application/json' \
  -d '{"email":"admin@risti.local","password":"RisTI-Admin-Temp-2026!"}'

# Ganti password (ganti <token> dan password baru)
curl -X POST http://127.0.0.1:8080/api/admin/auth/change-password \
  -H "authorization: Bearer <token>" \
  -H 'content-type: application/json' \
  -d '{"current_password":"RisTI-Admin-Temp-2026!","new_password":"ganti-dengan-password-kuat"}'
```

Setelah itu, buat akun `sekum`/`bendum`/`ketua`/`anggota` dengan
`POST /api/admin/auth/register` (hanya `admin`). Akun `pendaftar` mendaftar
mandiri lewat `POST /api/pendaftaran` saat jendela oprec buka, dan akun
aktif mana pun dapat masuk ke portal E-Learning di `/elearning`. Lihat
[`backend/IMPLEMENTATION.md`](backend/IMPLEMENTATION.md) untuk matriks peran
dan daftar endpoint lengkap.

## Menjalankan Secara Lokal

### 1. Jalankan Backend Rust (port `8080`)
```bash
cd backend
PORT=8080 cargo run
```

### 2. Jalankan Frontend Next.js (port `3005`)
```bash
cd frontend
API_INTERNAL_URL=http://127.0.0.1:8080 npm run dev -- -p 3005
```
Buka `http://127.0.0.1:3005/`.

## Endpoint API

### API Publik (tanpa login)

- `GET /api/health` — Cek kesiapan layanan
- `GET /api/alerts` — Daftar item banner pengumuman yang aktif
- `GET /api/shell` — Payload ringan berisi navigasi, footer, alert, dan kredit studio yang dipakai semua halaman dalam
- `GET /api/homepage` — Payload beranda lengkap yang terstruktur
- `GET /api/programs?level=&q=` — Program undergraduate, graduate, dan continuing yang bisa difilter
- `GET /api/events?category=&q=` dan `GET /api/events/{slug}` — Daftar & detail acara
- `GET /api/news?category=&q=` dan `GET /api/news/{slug}` — Arsip & detail berita
- `GET /api/search?q=` — Pencarian live lintas katalog (`400` jika `q` melebihi 120 karakter)
- `POST /api/inquiries` — Pengiriman inquiry/prospektus yang tervalidasi, disimpan di SQLite (`201 Created`, `400 Bad Request` jika field tidak valid, `429` saat penyimpanan 500 record penuh). Admin bisa melihatnya di `GET /api/admin/inquiries`.
- `GET /api/absen/{token}` dan `POST /api/absen/{token}` — Absen mandiri publik lewat link QR/token (tanpa login).
- `GET /api/media/{id}`, `GET /api/organisasi/profil`, `GET /api/organisasi/divisi*`, `GET /api/organisasi/struktur*`, `GET /api/artikel*`, `GET /api/pendaftaran/status`, `POST /api/pendaftaran` — Endpoint publik Organisasi & Open Recruitment (Schema v3).
- `GET /api/elearning/kelas` dan `GET /api/elearning/sertifikat/{kode}` — Daftar 4 kelas tetap E-Learning dan verifikasi publik kode sertifikat (Schema v4).

### API Portal Pendaftar & Admin Organisasi / Open Recruitment (Schema v3)

- **Portal Pendaftar (`/api/pendaftar/*`, `PendaftarAuth`, limit 3 MiB)**: `GET /api/pendaftar/dashboard` (kelengkapan 7 field & status seleksi), `GET/PATCH /api/pendaftar/profile`, `POST/GET /api/pendaftar/berkas` (foto & CV maks. 2 MB), `POST /api/pendaftar/change-password`, `POST /api/pendaftar/logout`. Role `pendaftar` diblokir `403` dari seluruh `/api/admin/*`.
- **Admin Organisasi & Oprec (`/api/admin/...`, `AuthUser`)**: `GET/PATCH /api/admin/organisasi/profil`, `GET /api/admin/organisasi/ringkasan`, CRUD `/api/admin/jabatan*` & `/api/admin/divisi*` (409 bila dipakai), `/api/admin/pengurus*` (+ `/me` & `/promote`), CRUD `/api/admin/artikel*`, serta manajemen pendaftar `/api/admin/pendaftar*`.

### API & Halaman E-Learning Interaktif (Schema v4)

- **4 Kelas Tetap (1-class lock)**: `it-network` (`network`), `cinematography` (`cinema`), `programming` (`programming`), dan `graphic-design` (`design`), di-seed otomatis saat startup. Siswa terkunci ke 1 kelas (`POST /api/elearning/enroll`, `409` bila memilih ulang) dan hanya `admin` yang bisa mereset (`DELETE /api/admin/elearning/enrollments/{user_id}`). Peran pemateri digabung ke `admin`.
- **Video Gate (Tanpa Watch Timer)**: Materi menautkan video `instagram` atau `tiktok` + membuka app/web resmi; peserta wajib mengunggah screenshot bukti like (`PNG`/`JPG`/`JPEG` <= 2 MB) ke `POST /api/elearning/materi/{id}/unlock` untuk membuka tugas dan mencatat `absen_at`. Admin dapat menolak bukti (`rejected`), yang kembali mengunci pengiriman (`403`).
- **Lab & Form Terkonfigurasi Admin**: Admin memilih `mode_aktivitas` (`form_only` atau `lab_and_form`) dan template kelas: Cisco Packet Tracer-style (`NetworkPacketLab`), Kamera Virtual + CapCut Lite (`CinemaStudioLab`), W3Schools Tryit khusus HTML/CSS/JS/Bootstrap 5 tanpa PHP/PHP-WASM (`ProgrammingSandboxLab`), dan Figma/Canva Studio + Low-Fi Wireframe (`DesignWorkspaceLab`). Auto-check berjalan di server (`evaluate_submission`), sementara gambar desain/bukti like dinilai manual dan E-Sertifikat diunggah manual oleh admin.
- **Rute Frontend**: `/elearning`, `/elearning/materi/[id]`, `/elearning/sertifikat`, dan `/elearning/studio` (khusus `admin`).

### API Admin — Sekum & Bendum (perlu login)

Semua route admin berada di bawah `/api/admin/...` dan memerlukan
`Authorization: Bearer <token>` dari `POST /api/admin/auth/login`.
Peran: `admin`, `sekum`, `bendum`, `ketua`, `anggota`.

- **Auth & user:** login/logout/me/ganti-password, mendaftarkan user, melihat/mengubah user (hanya admin).
- **Sekum (Administrasi):** surat masuk & keluar (penomoran otomatis + disposisi), template surat (dengan rendering `{{variable}}`), proker & kegiatan & jadwal, absensi + rekap/CSV, QR / absen mandiri (link bertoken + QR SVG, jendela buka saat kegiatan mulai dan tutup 2 jam setelah selesai secara default), inventaris (+ peminjaman/pengembalian), pedoman (berversi).
- **Bendum (Perbendaharaan):** kas umum (rupiah bulat/integer, saldo dihitung, pembatalan menyimpan barisnya), RAB per proker (alur persetujuan; hanya bendum/admin/ketua), arsip, OFA "One For All" (pemasukan + pembagian nominal/persen yang bisa dikonfigurasi + rekonsiliasi + preset aturan bagi bernama di `/api/admin/ofa/aturan`, preset awalnya kosong), SPJ per proker (JSON + CSV + PDF lewat `GET /api/admin/spj/{id}/unduh?format=pdf`), laporan per proker & laporan bendahara (JSON + CSV), dashboard (saldo kas, kalender kegiatan, peringatan over-budget).

Link QR absen berisi `{PUBLIC_BASE_URL}/api/absen/{token}` — atur
`PUBLIC_BASE_URL` ke origin yang benar-benar dibuka peserta (default
`http://localhost:3005`) supaya QR yang dipindai membuka URL yang berfungsi.

Daftar endpoint lengkap, matriks peran, model data, dan item yang masih
tertunda: [`backend/IMPLEMENTATION.md`](backend/IMPLEMENTATION.md).

## Perintah Verifikasi

```bash
# Lint & integration test backend
cd backend && cargo clippy --all-targets -- -D warnings && cargo test

# Typecheck, lint & production build frontend
cd frontend && npx tsc --noEmit && npm run lint && npm run build
```

Semua perintah di atas sudah terverifikasi pada **2026-12-07** (`cargo build`
5,66 dtk; `cargo clippy` bersih 0 masalah; `cargo test` **32 test lolos**;
frontend `tsc`, `eslint`, dan `next build` semuanya exit `0`). Uji
end-to-end live pada **2026-12-07** terhadap database sekali pakai di
`/tmp` (port sementara backend `18081` & Next.js `13005`) lulus **38/38
cek** — mencakup endpoint publik existing (`/api/health`, `/api/homepage`,
`/api/news`), E-Learning (4 kelas, lock 1 kelas, Video Gate tanpa timer,
penolakan bukti like, auto-check, grading manual, sertifikat manual,
reset enrollment), serta SSR `200` pada `/`, `/elearning`,
`/elearning/sertifikat`, `/elearning/studio`, dan `/elearning/materi/2`.
(Sebelumnya pada 2026-12-03, uji live 38 cek untuk SPJ PDF, QR absen,
preset OFA, dan persistensi inquiry juga lulus).
