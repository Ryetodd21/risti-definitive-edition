# Plan Pengembangan — `risti-definitive-edition` (Organisasi, Open Recruitment & E-Learning Interaktif)

> **Status dokumen (diperbarui 2026-12-07):**
> - **Migrasi Organisasi & Open Recruitment (`Risti-website` → `risti-definitive-edition`, Schema v3):** **Tahap 1 Backend selesai & terverifikasi** (`MIGRATION_V3`, `organisasi.rs`, `oprec.rs`); **Tahap 2 Frontend** (halaman `/tentang`, `/struktur-organisasi`, `/artikel`, `/pendaftaran`, `/pendaftar`, dan perluasan UI admin organisasi/oprec) **belum dikerjakan**. Console uji endpoint `/admin` untuk Sekum & Bendum (`frontend/src/app/admin/page.tsx`) sudah tersedia.
> - **E-Learning Interaktif (Schema v4 & Frontend Lab):** **Backend dan Frontend selesai & terverifikasi (2026-12-07)** tanpa menambah dependensi crate/npm baru.
>
> **Prinsip utama:**
> 1. **Pertahankan seluruh fitur yang sudah ada di `risti-definitive-edition`** (katalog publik 14 blok SAIC, `/api/programs`, `/api/events`, `/api/news`, `/api/search`, `POST /api/inquiries`, `/api/absen/{token}`, serta seluruh modul admin Sekum & Bendum). Tidak ada endpoint atau kontrak existing yang diubah atau dihapus.
> 2. **Ambil fiturnya, bukan kodenya:** seluruh logika dibangun ulang dari awal dalam arsitektur Rust (Axum 0.8 + SQLite WAL) dan Next.js App Router sesuai `PRD.md`, `AGENTS.md`, dan aturan **Ponytail** (tanpa menambah dependency baru di `backend/Cargo.toml` maupun `frontend/package.json`).
> 3. **Isolasi lingkungan aktif:** seluruh uji live memakai database & direktori unggahan sementara di `/tmp` pada port sementara; `/home/terio-op/Risti-website` dan `backend/data/risti.db` tetap tidak tersentuh.

---

## 1. Bukti Inspeksi REA (Read-Only)

Pada sesi ini MCP server `rea` terdaftar tanpa tool yang terekspos (`0` eager/lazy tools), sehingga inspeksi artefak dilakukan melalui fallback resmi **REA CLI (`rea-agents@6.10.1`)** secara read-only:

1. **Inspeksi SQLite aktif `risti-definitive-edition`**:
   - Perintah: `rea inspect-sqlite-database /home/terio-op/risti-definitive-edition/backend/data/risti.db --json`
   - Evidence ID: `ev_b93b4eeb28be91be22451cf7e191b312a062131e2a0e78443fb4c73ae59be10b`
   - Temuan: database SQLite `3.54.1` (UTF-8, `212.992` bytes) saat inspeksi awal memiliki **28 tabel** pada skema v2 (`schema_migrations`, `users`, `sessions`, `audit_logs`, `proker`, `kegiatan`, `counters`, `surat_masuk`, `disposisi`, `surat_keluar`, `template_surat`, `absensi`, `inventaris`, `inventaris_riwayat`, `pedoman`, `files`, `kas_transaksi`, `rab`, `rab_item`, `arsip`, `ofa_pemasukan`, `ofa_pembagian`, `spj`, `inquiries`, `absen_links`, `ofa_rule_presets`, `ofa_preset_items`, `sqlite_sequence`). Pada snapshot awal itu belum ada tabel untuk profil organisasi, jabatan, divisi/bidang, pengurus, artikel CMS, oprec, maupun e-learning (ditambahkan pada skema v3 dan v4).
2. **Inspeksi paket build frontend `Risti-website`**:
   - Perintah: `rea inspect-artifact /home/terio-op/Risti-website/public/build.zip --json`
   - Evidence ID: `ev_ca8a659f1aeb347d827d2b08b5d4c9ef155b8466a020bc989be91a2090dda273`
   - Substep Inventory Evidence ID: `ev_c0338b6aa411ef81f3ca0f1d0f497b317e89ab34319c1afb4fc742733ea45c12`
   - Temuan: arsip Vite build (`6` node: `build/manifest.json`, 1 file CSS, 1 file JS); memastikan tidak ada modul SPA tersembunyi di luar rute Blade Laravel yang terinspeksi di source.

---

## 2. Daftar Lengkap Fitur di `/home/terio-op/Risti-website`

Berdasarkan pembacaan rute (`routes/web.php`), migrasi (`database/migrations/`), model (`app/Models/`), controller (`app/Http/Controllers/`), middleware (`RoleMiddleware.php`), provider (`AppServiceProvider.php`), dan seluruh view Blade (`resources/views/`), berikut seluruh **16 fitur** di `Risti-website`:

### A. Halaman & Layanan Publik
1. **Beranda Dinamis Organisasi** (`/`, `PageController::beranda`):
   - Hero section dengan banner/akronim dan visi kepengurusan aktif serta CTA menuju pendaftaran.
   - Ringkasan Visi & Misi organisasi dari database.
   - Daftar Bidang dan daftar Divisi beserta logo masing-masing yang menautkan ke halaman struktur per slug.
   - Cuplikan 3 artikel terbaru beserta thumbnail, tanggal pelaksanaan, ringkasan konten, dan tombol menuju daftar artikel.
2. **Tentang Kami / Profil Organisasi** (`/tentang-kami`, `PageController::tentang`):
   - Menampilkan akronim, nama lengkap organisasi, logo, sejarah, visi, dan misi organisasi.
   - Menampilkan blok **Kepengurusan Periode Aktif** (`periode_sekarang`, deskripsi `periode_kepengurusan`, `visi_kepengurusan`, `misi_kepengurusan`).
3. **Struktur Organisasi & Filter Dinamis** (`/struktur-organisasi`, `/struktur-organisasi/{slug}`, `PageController::pengurus` & `showByDivisi`):
   - Menampilkan daftar pengurus terbagi menjadi **Badan Pengurus Harian (BPH/KSB)** (pengurus tanpa divisi), per **Bidang**, dan per **Divisi**.
   - Mendukung filter slug dinamis: `all` (default), `ksb` (hanya BPH), atau slug nama bidang/divisi (`Str::slug(nama_divisi)` → `404` bila tidak ada).
4. **Daftar & Detail Artikel / Kabar Kegiatan** (`/artikel`, `/artikel/{slug}`, `ArtikelController`):
   - Daftar artikel terbaru dengan paginasi.
   - Halaman detail artikel berbasis slug dengan penulis, tanggal pelaksanaan, thumbnail, dan konten penuh.
5. **Pendaftaran Anggota Baru / Open Recruitment** (`/pendaftaran`, `PendaftaranController`):
   - Mengecek jendela waktu pendaftaran (`pendaftaran_dibuka` s.d. `pendaftaran_ditutup` di `profil_organisasis`); bila di luar jadwal, formulir ditutup dan jadwal ditampilkan.
   - Formulir 4 bagian: Informasi Akun (`email`, `password`, konfirmasi), Data Diri & Akademik (`nama_lengkap`, `nim`, `no_hp`, `jurusan`), Lampiran Berkas (`foto` gambar maks 2 MB, `cv` PDF maks 2 MB, opsional), dan Motivasi (`alasan_bergabung`).
   - Membuat akun user (`role = pendaftar`), baris profil `pendaftar` (`status = diproses`), dan langsung login otomatis ke dashboard pendaftar.
6. **Penyajian Berkas Publik Aman** (`/storage/{path}`):
   - Melayani berkas gambar/media dari penyimpanan dengan proteksi path traversal (`..` ditolak `404`).

### B. Autentikasi & Pengalihan Peran
7. **Login, Logout & Redirect Dashboard per Role** (`AuthenticatedSessionController`, `DashboardController`, `RoleMiddleware`):
   - Autentikasi berbasis email & password.
   - Pengalihan otomatis setelah login berdasarkan peran: `admin`, `staff`, `pengurus`, `pendaftar`.

### C. Panel Admin & Staff
8. **Dashboard Statistik Organisasi** (`Admin\DashboardController`):
   - Kartu statistik: total pengurus, total artikel, jumlah pendaftar baru berstatus `diproses`.
   - Distribusi jumlah anggota/pengurus per divisi & bidang.
9. **Manajemen Profil Organisasi & Jadwal Pendaftaran** (`Admin\ProfilOrganisasiController`, khusus `admin`):
   - Pengelolaan satu baris singleton profil organisasi: nama, akronim, logo, sejarah, visi, misi (banyak poin), info periode kepengurusan aktif (periode, deskripsi, visi & misi kepengurusan), serta tanggal buka & tutup pendaftaran (`pendaftaran_ditutup >= pendaftaran_dibuka`).
10. **Master Jabatan** (`Admin\JabatanController`, khusus `admin`):
    - CRUD jabatan (`nama_jabatan` unik).
    - Proteksi hapus: ditolak jika masih dipakai oleh data pengurus.
11. **Master Divisi & Bidang** (`Admin\DivisiController`, khusus `admin`):
    - CRUD unit (`nama_divisi` unik, kategori `Bidang` atau `Divisi`, `deskripsi`, `logo_divisi`).
    - Proteksi hapus: ditolak jika masih memiliki pengurus terkait; menghapus file logo lama saat diganti/dihapus.
12. **Manajemen Pengurus** (`Admin\PengurusController`, `admin` & `staff`; promosi khusus `admin`):
    - CRUD pengurus (`nama_lengkap`, `nim` unik, `angkatan_akademik`, `angkatan_risti`, `jurusan`, `fakultas`, `jabatan_id`, `divisi_id` opsional, `foto`).
    - Saat membuat pengurus, otomatis membuat akun `User` (`email`, `password`, default role `pengurus`).
    - Saat memperbarui pengurus, menyinkronkan `users.name` dan (khusus admin) mengizinkan perubahan `role`.
    - Fitur **Promosi ke Staff/Pengurus Inti** (`promoteToStaff`) khusus admin.
13. **Manajemen Artikel CMS** (`Admin\ArtikelController`, `admin` & `staff`):
    - CRUD artikel dengan validasi judul unik, slug otomatis dari judul, tanggal pelaksanaan, konten, gambar thumbnail, serta penautan `user_id` penulis.
14. **Manajemen Pendaftar Open Recruitment** (`Admin\PendaftarController`, `admin` & `staff`):
    - Daftar pendaftar dengan pencarian instan (nama, email, NIM) dan filter status (`diproses`, `diterima`, `ditolak`).
    - Halaman detail pendaftar lengkap dengan pratinjau foto & tautan CV.
    - Pembaruan status seleksi (`diproses` / `diterima` / `ditolak`).
    - Penghapusan pendaftar secara transaksional (menghapus baris pendaftar, akun `User` terkait, serta file fisik foto & CV).

### D. Portal Mandiri (Self-Service)
15. **Edit Profil Pengurus Mandiri** (`Pengurus\ProfileController`, role `pengurus`):
    - Pengurus memperbarui biodata diri (`nama_lengkap` sinkron ke `users.name`, `nim`, `angkatan_akademik`, `angkatan_risti`, `foto`) serta mengganti password dengan verifikasi `current_password`.
16. **Dashboard & Edit Profil Pendaftar Mandiri** (`Pendaftar\DashboardController`, `Pendaftar\ProfileController`, role `pendaftar`):
    - Melihat status seleksi (`diproses`, `diterima`, `ditolak`) dan ringkasan data yang dikirim.
    - Indikator **kelengkapan profil** otomatis (persentase dari 7 field: `nama_lengkap`, `nim`, `jurusan`, `no_hp`, `alasan_bergabung`, `foto`, `cv`) beserta daftar field yang masih harus dilengkapi (`needToAdd`).
    - Memperbarui biodata, mengunggah/mengganti foto & CV PDF, serta mengganti password dengan verifikasi `current_password`.

---

## 3. Analisis Gap: `Risti-website` vs `risti-definitive-edition`

| Modul / Fitur | Status Awal di v2 → Kondisi Terkini (2026-12-07) | Keputusan & Cara Adaptasi |
|---|---|---|
| Beranda 14 blok editorial, Programs, Events, News statis, Search, Inquiries | **Sudah ada** (`data.rs`, `routes.rs`, SQLite `inquiries`) | **Dipertahankan 100% utuh**, tidak diubah. |
| Auth Bearer, Users, Audit Log, Files upload/download | **Diperluas pada v3 & v4** (`auth.rs`, `admin.rs`) | Tambah peran `pendaftar` yang **terisolasi total (`403`)** dari `/api/admin/*`, ekstraktor `LearnerAuth` untuk `/api/elearning/*`, serta visibility file `publik`, `pendaftar`, dan `elearning`. |
| Sekum & Bendum (+ `/admin` functional test console) | **Backend selesai + console uji `/admin` tersedia** (`sekum.rs`, `bendum.rs`, `spj_pdf.rs`, `frontend/src/app/admin/page.tsx`) | **Dipertahankan 100% utuh**. UI penuh Sekum/Bendum selain console uji masih terbuka. |
| **Profil Organisasi & Jadwal Pendaftaran** | **Backend Schema v3 selesai** (`organisasi.rs`) · Frontend belum | Tabel `profil_organisasi` (singleton), endpoint publik `/api/organisasi/profil` & admin `/api/admin/organisasi/profil`. |
| **Master Jabatan** | **Backend Schema v3 selesai** (`organisasi.rs`) · Frontend belum | Tabel `jabatan` + proteksi hapus `409` jika dipakai pengurus. |
| **Master Divisi & Bidang** | **Backend Schema v3 selesai** (`organisasi.rs`) · Frontend belum | Tabel `divisi` (`bidang`/`divisi`, `slug` unik otomatis) + proteksi hapus `409`. |
| **Pengurus & Struktur Organisasi + Self-Service Profil Pengurus** | **Backend Schema v3 selesai** (`organisasi.rs`) · Frontend belum | Tabel `pengurus`, endpoint publik `/api/organisasi/struktur` & `/struktur/{slug}` (`ksb` atau slug divisi), CRUD admin/sekum, promosi role (admin), dan `/api/admin/pengurus/me`. |
| **Artikel CMS berbasis DB** | **Backend Schema v3 selesai** (`organisasi.rs`) · Frontend belum | Tabel `artikel`, endpoint publik `/api/artikel` & `/api/artikel/{slug}` + CRUD admin/sekum. (`/api/news` tetap utuh). |
| **Open Recruitment & Portal Pendaftar** | **Backend Schema v3 selesai** (`oprec.rs`) · Frontend belum | Tabel `pendaftar`, `/api/pendaftaran/status`, `POST /api/pendaftaran`, portal `/api/pendaftar/*` (dashboard kelengkapan 7 field, edit profil, upload/download foto & CV, ganti password, logout), serta admin `/api/admin/pendaftar*`. |
| **Ringkasan Statistik Organisasi (Dashboard)** | **Backend Schema v3 selesai** (`organisasi.rs`) · Frontend belum | `GET /api/admin/organisasi/ringkasan` (total pengurus, artikel, pendaftar per status, distribusi pengurus per divisi/bidang) tanpa mengubah kontrak `GET /api/admin/dashboard`. |

### Pemetaan Peran (`Risti-website` → `risti-definitive-edition`)
- `admin` (`Risti-website`) → `admin` (`risti-definitive-edition`).
- `staff` (`Risti-website`) → `sekum` (dan `admin`) untuk operasional konten/anggota (artikel, pengurus non-role, review pendaftar).
- `pengurus` (`Risti-website`) → seluruh peran internal aktif (`admin`, `sekum`, `bendum`, `ketua`, `anggota`) yang memiliki relasi di tabel `pengurus` dapat mengakses `GET/PATCH /api/admin/pengurus/me`.
- `pendaftar` (`Risti-website`) → peran baru `pendaftar`:
  - **Dilarang keras** mengakses seluruh rute `/api/admin/*` kecuali login/rute publik; `AuthUser` extractor menolak role `pendaftar` dengan `403 Forbidden`.
  - Memiliki extractor terpisah `PendaftarAuth` khusus untuk `/api/pendaftar/*`.

---

## 4. Tahap 1 Organisasi & Open Recruitment — Backend Schema v3 (Selesai & Terverifikasi)

### 4.1 Skema Database — SQLite Migration v3 (`backend/src/db.rs`)
Menambahkan `MIGRATION_V3` tanpa mengubah `MIGRATION_V1`/`MIGRATION_V2`:
1. `profil_organisasi` (singleton `CHECK (id = 1)`): `nama_organisasi`, `akronim`, `logo_file_id` (FK `files`), `visi`, `misi_json`, `sejarah`, `visi_kepengurusan`, `misi_kepengurusan_json`, `periode_sekarang`, `periode_kepengurusan`, `pendaftaran_dibuka`, `pendaftaran_ditutup`, `updated_at`.
2. `jabatan`: `id`, `nama_jabatan` (UNIQUE), `urutan`, `created_at`, `updated_at`.
3. `divisi`: `id`, `nama_divisi` (UNIQUE), `slug` (UNIQUE), `kategori` (`'bidang' | 'divisi'`), `deskripsi`, `logo_file_id` (FK `files`), `created_at`, `updated_at`.
4. `pengurus`: `id`, `user_id` (UNIQUE FK `users` ON DELETE SET NULL), `nama_lengkap`, `nim` (UNIQUE), `angkatan_akademik`, `angkatan_risti`, `jurusan`, `fakultas`, `jabatan_id` (FK `jabatan`), `divisi_id` (FK `divisi`), `foto_file_id` (FK `files`), `created_at`, `updated_at`.
5. `artikel`: `id`, `judul` (UNIQUE), `slug` (UNIQUE), `konten`, `tanggal_pelaksanaan`, `thumbnail_file_id` (FK `files`), `author_id` (FK `users`), `published`, `created_at`, `updated_at`.
6. `pendaftar`: `id`, `user_id` (UNIQUE FK `users` ON DELETE CASCADE), `nama_lengkap`, `nim` (UNIQUE), `jurusan`, `email` (UNIQUE), `no_hp`, `alasan_bergabung`, `foto_file_id` (FK `files`), `cv_file_id` (FK `files`), `status` (`'diproses' | 'diterima' | 'ditolak'`), `created_at`, `updated_at`.
7. Indeks: `idx_divisi_kategori`, `idx_pengurus_divisi`, `idx_pengurus_jabatan`, `idx_artikel_tanggal`, `idx_pendaftar_status`.

### 4.2 Matriks Peran Baru

| Fitur / Area | Publik (Tanpa Login) | `pendaftar` | `anggota` / `bendum` / `ketua` | `sekum` | `admin` |
|---|---|---|---|---|---|
| Profil Org, Struktur, Divisi, Artikel publik, Media publik | Read | Read | Read | Read | Read |
| Cek status oprec & daftar anggota baru | Read & Submit (saat buka) | — | — | — | — |
| Portal Pendaftar (`/api/pendaftar/*`) | — | Read & Write milik sendiri | `403` | `403` | `403` |
| Profil Pengurus Saya (`/api/admin/pengurus/me`) | — | `403` | Read & Write milik sendiri | Read & Write milik sendiri | Read & Write milik sendiri |
| Ringkasan Statistik Organisasi | — | `403` | Read | Read | Read |
| Master Profil Organisasi, Jabatan, Divisi | — | `403` | Read | Read | Read & Write |
| Pengurus (CRUD + buat akun default `anggota`) | — | `403` | Read | Read & Write (non-role) | Read & Write + ubah role & promote |
| Artikel CMS | — | `403` | Read | Read & Write | Read & Write |
| Manajemen Pendaftar (list, detail, status, berkas, hapus) | — | `403` | `403` | Read & Write & Delete | Read & Write & Delete |

### 4.3 Daftar Endpoint Baru

- **Publik** (`routes.rs`, body limit 64 KiB):
  - `GET /api/media/{id}` — berkas gambar dengan `visibility = 'publik'` (`png`/`jpg`/`jpeg`/`webp`, `X-Content-Type-Options: nosniff`).
  - `GET /api/organisasi/profil` — profil organisasi + status buka/tutup pendaftaran (`pendaftaran_buka` memakai tanggal WITA UTC+8).
  - `GET /api/organisasi/divisi` (`?kategori=bidang|divisi`) & `GET /api/organisasi/divisi/{slug}`.
  - `GET /api/organisasi/struktur` & `GET /api/organisasi/struktur/{slug}` (`ksb` atau slug bidang/divisi).
  - `GET /api/artikel` (`?q=&limit=&offset=`) & `GET /api/artikel/{slug}`.
  - `GET /api/pendaftaran/status` & `POST /api/pendaftaran` (auto-login mengembalikan Bearer token `rt_…`).
- **Portal Pendaftar** (`oprec.rs`, body limit 3 MiB, `PendaftarAuth`):
  - `GET /api/pendaftar/dashboard` (status + `kelengkapan_persen` + `belum_lengkap`).
  - `GET /api/pendaftar/profile`, `PATCH /api/pendaftar/profile`.
  - `POST /api/pendaftar/berkas` (multipart `jenis=foto|cv`, maks 2 MB) & `GET /api/pendaftar/berkas/{jenis}`.
  - `POST /api/pendaftar/change-password`, `POST /api/pendaftar/logout`.
- **Admin Organisasi & Oprec** (`organisasi.rs`, `oprec.rs`, body limit 10 MiB, `AuthUser`):
  - `GET/PATCH /api/admin/organisasi/profil`, `GET /api/admin/organisasi/ringkasan`.
  - `GET/POST /api/admin/jabatan`, `PATCH/DELETE /api/admin/jabatan/{id}`.
  - `GET/POST /api/admin/divisi`, `PATCH/DELETE /api/admin/divisi/{id}`.
  - `GET/POST /api/admin/pengurus`, `GET/PATCH /api/admin/pengurus/me`, `GET/PATCH/DELETE /api/admin/pengurus/{id}`, `PATCH /api/admin/pengurus/{id}/promote`.
  - `GET/POST /api/admin/artikel`, `GET/PATCH/DELETE /api/admin/artikel/{id}`.
  - `GET /api/admin/pendaftar`, `GET/DELETE /api/admin/pendaftar/{id}`, `PATCH /api/admin/pendaftar/{id}/status`, `GET /api/admin/pendaftar/{id}/berkas/{jenis}`.

---

## 5. Rencana Tahap 2 Organisasi & Open Recruitment — Frontend (Belum Dikerjakan)

Tahap frontend organisasi & oprec akan dibangun dengan tetap mempertahankan gaya editorial Swiss/Bauhaus `risti-definitive-edition` (`Montserrat` + `Barlow Condensed`, palet `#000000/#FFFFFF/#FAFAFA` + aksen `#00A1CA`, `#F7DC05`, `#F99D1E`, `#EC0B88`, `#EF4123`). Catatan: console uji endpoint Sekum & Bendum (`/admin`, `frontend/src/app/admin/page.tsx`) sudah tersedia.

1. **Halaman Publik Tambahan** (14 blok beranda `/` tidak diubah strukturnya):
   - `/tentang` — Profil Organisasi, Sejarah, Visi/Misi, serta Visi/Misi & Periode Kepengurusan aktif (`/api/organisasi/profil`).
   - `/struktur-organisasi` & `/struktur-organisasi/[slug]` — Daftar BPH/KSB, Bidang, dan Divisi + filter slug (`/api/organisasi/struktur*`).
   - `/artikel` & `/artikel/[slug]` — Daftar & detail artikel kegiatan berbasis CMS (`/api/artikel*`), melengkapi `/news` yang berasal dari katalog statis.
   - `/pendaftaran` — Halaman Open Recruitment 4-seksi yang otomatis menampilkan status buka/tutup (`/api/pendaftaran/status`, `POST /api/pendaftaran`), plus redirect otomatis ke `/pendaftar` setelah mendaftar.
2. **Portal Mandiri**:
   - `/pendaftar` — Dashboard status seleksi (`diproses`/`diterima`/`ditolak`), progress bar kelengkapan 7 field, edit profil, unggah/pratinjau foto & CV, serta ganti password (`/api/pendaftar/*`).
   - `/pengurus/profil` (atau tab di `/admin`) — Self-service edit profil & foto pengurus (`/api/admin/pengurus/me`).
3. **Perluasan `/admin`**:
   - Menambahkan modul/tab UI penuh untuk Sekum, Bendum, Ringkasan Statistik Organisasi, Profil Organisasi & Jadwal Oprec, Master Jabatan & Divisi/Bidang, Manajemen Pengurus (+ promosi), Artikel CMS, serta Manajemen Pendaftar (cari, filter status, detail, ubah status, hapus).

---

## 6. E-Learning Interaktif — Schema v4 & Frontend Lab (Selesai & Terverifikasi 2026-12-07)

### 6.1 Keputusan Arsitektur & Aturan yang Disetujui User
1. **Tanpa dependensi baru**: `backend/Cargo.toml` dan `frontend/package.json` tetap utuh; seluruh lab interaktif memakai CSS/SVG/Canvas murni dan ikon `lucide-react` (`^1.46.0`).
2. **Pemateri = `admin`**: tidak ada role `pemateri` baru; seluruh pengelolaan materi, template, audit bukti like, penilaian submission, reset kelas, dan upload E-Sertifikat dilakukan oleh `ROLE_ADMIN`. Akun aktif apa pun dapat mengikuti pembelajaran lewat ekstraktor `LearnerAuth`.
3. **4 Kelas Tetap & Kunci 1 Kelas**: `it-network` (`network`), `cinematography` (`cinema`), `programming` (`programming`), dan `graphic-design` (`design`), di-seed idempoten saat startup lewat `seed_elearning_kelas`. Tabel `elearning_enrollments` menegakkan `UNIQUE(user_id)` (percobaan memilih kelas kedua mengembalikan `409 Conflict`); hanya `admin` yang dapat mereset enrollment (`DELETE /api/admin/elearning/enrollments/{user_id}`).
4. **Video Gate Instagram / TikTok (Tanpa Watch Timer)**:
   - Setiap materi menautkan video `instagram` atau `tiktok` dengan tombol utama menuju app/web resmi plus opsi toggle embed ringan.
   - Tidak ada watch timer. Peserta mengunggah screenshot bukti like (`PNG`/`JPG`/`JPEG` maks. 2 MB) ke `POST /api/elearning/materi/{id}/unlock` untuk membuka aktivitas dan mencatat waktu absensi (`absen_at`). Admin memeriksa screenshot secara manual; status `rejected` melalui `PATCH /api/admin/elearning/proofs/{progress_id}` mengunci kembali pengiriman (`403`).
5. **Mode Aktivitas & Template per Kelas**: Admin memilih `mode_aktivitas` per materi: `form_only` atau `lab_and_form`. Pada `lab_and_form`, admin dapat menautkan `template_id` milik kelas yang sama (ditolak `400` jika lintas kelas), mengatur `template_override`, atau memakai `default_template` kelas. Detail peserta (`GET /api/elearning/materi/{id}`) menyaring kunci `answer` form serta aturan penilai (`expected_config`, `code_checks`, `targets`, dll.).
6. **4 UI Lab Terpisah + Auto-Check vs Penilaian Manual**:
   - **IT Network** (`NetworkPacketLab.tsx`): kanvas topologi drag/drop SVG ala Cisco Packet Tracer, kabel, inspektor IP/mask/gateway/VLAN, simulasi PDU ping, dan dark CLI (`ipconfig`, `show ip`, `ping`, `traceroute`). Auto-check mencocokkan node, kabel, dan rute ping terhadap `expected_config`.
   - **Cinematography** (`CinemaStudioLab.tsx`): Kamera Virtual (preset angka & target batas ISO/Shutter/Aperture/Kelvin/Focal Length diatur admin + opsi webcam/simulasi viewfinder) serta CapCut Timeline Lite yang ringan untuk menyusun urutan klip, mengarahkan teks/durasi/transisi, dan mengecek susunan terhadap target admin.
   - **Programming** (`ProgrammingSandboxLab.tsx`): workspace split-pane ala W3Schools Tryit terbatas pada **HTML, CSS, JavaScript, dan Bootstrap 5** saja (tanpa PHP dan tanpa PHP-WASM), lengkap dengan `<iframe sandbox="allow-scripts">` preview dan konsol; di-auto-check lewat `code_checks`.
   - **Graphic Design** (`DesignWorkspaceLab.tsx`): studio 3 panel Figma/Canva + kanvas **Low-Fidelity Wireframe** interaktif, tautan/embed starter template, serta unggah ekspor gambar (`PNG`/`JPG`/`JPEG` maks. 2 MB ke `/lampiran`) dan URL desain Figma/Canva untuk **diperiksa manual oleh admin**.
   - **Form Pertanyaan**: tersedia di setiap materi (`text`, `number`, `choice` dinilai otomatis di `evaluate_submission`; `essay` dan item tanpa kunci otomatis ditandai manual untuk admin).
7. **E-Sertifikat Manual**: tidak ada auto-generate PDF; admin mengunggah file sertifikat (`PDF`/`PNG`/`JPG`/`JPEG` maks. 5 MB) per peserta kelas via `POST /api/admin/elearning/sertifikat`, peserta mengunduh melalui `GET /api/elearning/sertifikat/unduh`, dan verifikasi publik tersedia di `GET /api/elearning/sertifikat/{kode}`.

### 6.2 Komponen yang Dibangun
- **Backend (`backend/src/`)**: `MIGRATION_V4` di `db.rs` (7 tabel + 4 indeks), `LearnerAuth` di `auth.rs`, isolasi file `visibility = 'elearning'` + merge router di `admin.rs`, modul penuh `elearning.rs`, pemanggilan `seed_elearning_kelas` di `main.rs` dan `routes.rs`, serta batas body `3 MiB` pada `/api/elearning/*`.
- **Frontend (`frontend/src/`)**:
  - Tipe & klien API: `lib/elearning-types.ts`, `lib/elearning-api.ts` (`sessionStorage` key `risti_elearning_session` + `fetchAuthorizedBlob`).
  - Rute halaman: `/elearning` (`app/elearning/page.tsx`), `/elearning/materi/[id]` (`app/elearning/materi/[id]/page.tsx`), `/elearning/sertifikat` (`app/elearning/sertifikat/page.tsx`), dan Studio Admin `/elearning/studio` (`app/elearning/studio/page.tsx`).
  - Komponen: `AuthImage.tsx`, `VideoGatePanel.tsx`, `LessonSubmissionPanel.tsx`, `MateriWorkspace.tsx`, `LabHost.tsx`, `NetworkPacketLab.tsx`, `CinemaStudioLab.tsx`, `ProgrammingSandboxLab.tsx`, dan `DesignWorkspaceLab.tsx`.

---

## 7. Definition of Done & Verifikasi

- **Backend (Schema v1–v4, terverifikasi 2026-12-07)**:
  - `cd backend && cargo build && cargo clippy --all-targets -- -D warnings && cargo test` lulus (`clippy` 0 masalah; `cargo test` **32 passed** dalam 1 suite: 29 test existing + 3 suite E-Learning).
  - Tidak ada dependency baru di `backend/Cargo.toml`; `backend/IMPLEMENTATION.md` diperbarui mendokumentasikan Schema v3 & v4.
- **Frontend E-Learning (terverifikasi 2026-12-07)**:
  - `cd frontend && npx tsc --noEmit && npm run lint && npm run build` exit `0` tanpa dependensi baru di `frontend/package.json`.
- **Live HTTP E2E & Next.js SSR (terverifikasi 2026-12-07)**:
  - Uji live pada SQLite `/tmp` (port sementara backend `18081` & Next.js `13005`): **38/38 check lulus** (endpoint publik existing `/api/health`, `/api/homepage`, `/api/news` tetap `200`; 4 kelas terseed; lock 1 kelas `201`/`409`; non-admin `403`; template lintas kelas `400`; penghilangan kunci jawaban & `code_checks` pada detail peserta; Video Gate tanpa watch timer `403` pra-unlock → `200` + `absen_at` → `rejected` `403` → re-unlock; lampiran + `auto_score == 100`; penilaian manual `lulus` `95`; upload/unduh `%PDF-`/verifikasi publik sertifikat; reset enrollment `200`; serta SSR `200` untuk `/`, `/elearning`, `/elearning/sertifikat`, `/elearning/studio`, dan `/elearning/materi/2`).
  - `/home/terio-op/Risti-website` bersih dan `backend/data/risti.db` tetap tidak tersentuh (`212.992` byte, mtime `2026-12-04 00:34:37 +0800`).
- **Terbuka untuk Tahap Berikutnya**:
  - Implementasi frontend Organisasi & Open Recruitment (§5), perluasan UI admin terpadu untuk Sekum/Bendum di luar `/admin` console uji, serta uji interaksi GUI browser nyata dan restart layanan production (`8080`/`3005`).
