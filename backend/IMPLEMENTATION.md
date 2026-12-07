# Implementation Notes — Backend (`risti-definitive-edition`)

Built incrementally from 2026-12-03 through **2026-12-07**. The public
catalog API (`/api/health`, `/api/alerts`, `/api/shell`, `/api/homepage`,
`/api/programs`, `/api/events`, `/api/news`, `/api/search`, `POST /api/inquiries`,
and `/api/absen/{token}`) remains backward-compatible. All backend code
lives in `backend/src/` (`common.rs`, `data.rs`, `routes.rs`, `db.rs`,
`auth.rs`, `admin.rs`, `sekum.rs`, `bendum.rs`, `spj_pdf.rs`,
`organisasi.rs`, `oprec.rs`, `elearning.rs`). SQLite schema version is now
**4** (`MIGRATION_V1`–`MIGRATION_V4`).

## What was built

### Fase 0 — Foundation
- **SQLite** (`rusqlite` 0.32, bundled): database file `data/risti.db`
  (overridable with `DATABASE_PATH`), versioned migrations run on startup
  (`schema_migrations` table, current version **4**). WAL journal mode.
- **Auth**: `users` table (bcrypt password hashes, never plaintext),
  `sessions` table with random `rt_…` Bearer tokens (30-day expiry),
  `POST /api/admin/auth/login|logout`, `GET /api/admin/auth/me`,
  `POST /api/admin/auth/change-password` (invalidates all sessions),
  `POST /api/admin/auth/register` + `GET/PATCH /api/admin/users`
  (admin only). Internal roles: `admin`, `sekum`, `bendum`, `ketua`,
  `anggota`; external candidate role `pendaftar` is isolated with `403`
  from all `/api/admin/*` routes (`AuthUser`) and uses `PendaftarAuth` on
  `/api/pendaftar/*`. Any active account can participate in E-Learning via
  `LearnerAuth` on `/api/elearning/*`, while instructor/grading duties belong
  to `admin`.
- **First-run seed**: if the users table is empty, one admin is created
  from `ADMIN_EMAIL` / `ADMIN_PASSWORD` when set, otherwise
  `admin@risti.local` with the documented temporary password
  `RisTI-Admin-Temp-2026!` — **change it immediately after the first
  login**. The startup log prints a warning with the password. On startup,
  `seed_elearning_kelas` also idempotently seeds the 4 fixed E-Learning
  classes (`it-network`, `cinematography`, `programming`, `graphic-design`)
  and their default templates.
- **File storage**: `data/uploads/` (overridable with `UPLOAD_DIR`),
  metadata in the `files` table, 10 MB limit (`umum` / `keuangan`), plus
  specialized visibility scopes: `publik` (served at `GET /api/media/{id}`),
  `pendaftar` (2 MB limit on `/api/pendaftar/berkas`), and `elearning`
  (proof screenshots & design exports <= 2 MB, manual certificates <= 5 MB;
  only downloadable by `admin` via `/api/admin/files/{id}` or dedicated
  `/api/elearning/*` & `/api/admin/elearning/*` handlers). `POST /api/admin/files`
  (multipart), `GET /api/admin/files/{id}` (download). Files marked
  `keuangan` are only downloadable by `bendum`/`admin`/`ketua`.
- **Audit log**: `audit_logs` table; writes and approvals are recorded
  (who, what, which record).
- **Shared data**: `proker` and `kegiatan` tables used by both systems;
  `GET /api/admin/jadwal?dari=&sampai=`.

### Fase 1 — Sekum (Administrasi)
- Surat masuk (`AG-YYYY-NNNN` agenda numbers, auto, unique) + disposisi,
  surat keluar (`NNN/RisTI/MM/YYYY`, auto, unique),
  `GET /api/admin/surat/nomor-berikutnya`.
- Template surat with `{{variable}}` extraction and
  `POST /api/admin/template-surat/{id}/buat-surat` (renders a draft
  surat keluar; later template edits do not change existing letters).
- Absensi per kegiatan (hadir/izin/sakit/alpa, upsert by name),
  rekap + CSV export.
- Inventaris (kode unik, jumlah, dipinjam, kondisi) with peminjaman /
  pengembalian and full `inventaris_riwayat` history.
- Pedoman with versions; `POST /api/admin/pedoman/{id}/versi-baru`
  archives the old version and makes the new one the one in force.

### Fase 2 — Bendum (Perbendaharaan)
- Kas umum: integer rupiah only, saldo computed from transactions
  (`GET /api/admin/kas/saldo`). Cancellation keeps the row
  (`status=batal` + reason) — no silent deletes.
- RAB per proker: items (uraian, volume, satuan, harga_satuan, jumlah
  computed server-side), status flow draf → diajukan → disetujui /
  revisi. Items are locked once submitted. RAB is readable only by
  bendum/admin/ketua (sekum gets 403); approval by ketua/admin.
  Realisasi per item/proker is computed from linked kas keluar.
- Arsip: unified archive records referencing uploaded files.
- **OFA (One For All)**: collective fund. Inflows (`ofa_pemasukan`:
  date, source, amount, note) and distributions (`ofa_pembagian`:
  recipient/proker, mode `nominal` or `persen`, status
  rencana/disetujui/dibagikan/batal). A `persen` distribution freezes
  its nominal amount at the moment it is marked `dibagikan`
  (percent of total inflow at that time). `GET /api/admin/ofa/rekap`
  returns total in, total distributed, total planned, remaining, and
  per-recipient totals. **No fixed split rule is assumed** — the split
  is configured per distribution record, or saved as a named preset
  (see "Deferred items, continued" below).
- **OFA split-rule presets** (`/api/admin/ofa/aturan`): a preset is a
  named set of allocations (recipient/proker, mode `nominal` or
  `persen`). When any item uses `persen`, the persen values must sum
  to exactly 100 (validated server-side, 400 otherwise).
  `POST /api/admin/ofa/aturan/{id}/terapkan` creates one draft
  (`rencana`) distribution per preset item for a given date. Presets
  start EMPTY — the user defines them; no split is invented.

### Fase 3 — SPJ & laporan
- SPJ per proker generated from system data (RAB + items with
  realisasi, kas transactions, attendance recaps), versioned,
  status draf/diajukan/disetujui. Output: JSON + CSV download, and
  **PDF** via `GET /api/admin/spj/{id}/unduh?format=pdf`
  (`application/pdf`, rendered with the `printpdf` crate — same data
  as the JSON snapshot: proker, periode, RAB + realisasi, transaksi
  kas, ringkasan kehadiran, totals/sisa, and a signature block for
  Bendahara + Ketua).
- Laporan per proker and laporan bendahara keseluruhan (JSON + CSV
  via `?format=csv`), with saldo awal / total masuk / total keluar /
  saldo akhir and per-proker / per-kategori breakdowns.

### Fase 4 — Dashboard
- `GET /api/admin/dashboard`: saldo kas, proker aktif, kegiatan
  mendatang, transaksi terbaru, over-budget warnings (realisasi >
  anggaran per RAB item), OFA summary. Finance fields are `null` /
  empty for sekum/anggota.
- `GET /api/admin/dashboard/kalender?bulan=YYYY-MM`.

## Endpoint prefix

- **Public routes** (64 KiB body limit, no token): catalog (`/api/health`,
  `/api/alerts`, `/api/shell`, `/api/homepage`, `/api/programs`,
  `/api/events`, `/api/news`, `/api/search`, `POST /api/inquiries`), QR
  self-service absen (`/api/absen/{token}`), Organization & Oprec
  (`/api/media/{id}`, `/api/organisasi/*`, `/api/artikel*`,
  `/api/pendaftaran*`), and E-Learning public routes (`/api/elearning/kelas`,
  `/api/elearning/sertifikat/{kode}`).
- **Pendaftar portal** (`/api/pendaftar/...`, 3 MiB body limit, `PendaftarAuth` — `pendaftar` role only).
- **E-Learning learner routes** (`/api/elearning/...`, 3 MiB body limit, `LearnerAuth` — any active logged-in user).
- **Admin routes** (`/api/admin/...`, 10 MiB body limit, `AuthUser` — active internal roles only; `pendaftar` gets `403`): Sekum, Bendum, Organisasi, Oprec, and E-Learning admin management (`/api/admin/elearning/...`).
- CORS allows `GET/POST/PATCH/DELETE` and the `Authorization` header.

## Role matrix (summary)

| Area | Read | Write | Approve |
| --- | --- | --- | --- |
| Surat, template, absen, inventaris, pedoman | any logged-in internal user | sekum, admin | — |
| Proker, kegiatan, jadwal | any logged-in internal user | sekum, admin | — |
| Kas umum | bendum, admin, ketua | bendum, admin | — |
| RAB | bendum, admin, ketua | bendum, admin | ketua, admin |
| Arsip, OFA, OFA aturan | bendum, admin, ketua | bendum, admin | — |
| SPJ, laporan | bendum, admin, ketua | bendum, admin | ketua, admin (SPJ) |
| Users & Inquiries (admin list) | admin | admin | — |
| Dashboard | any internal user (finance fields only for bendum/admin/ketua) | — | — |
| QR / self-service absen link & submit | internal user (QR) / public with link | sekum, admin (create link) / public submit | — |
| Profil organisasi, jabatan, divisi | public (`GET /api/organisasi/*`) & internal | admin | — |
| Organisasi ringkasan | any internal user | — | — |
| Pengurus & Artikel CMS | public (`GET`) & internal | sekum, admin (role & promote: admin) | — |
| Pendaftar / Open Recruitment | admin, sekum (or own `/api/pendaftar/*`) | public `POST /api/pendaftaran`; self `/api/pendaftar/*`; admin/sekum | — |
| E-Learning Kelas & Verifikasi Sertifikat | public (`GET /api/elearning/kelas`, `/sertifikat/{kode}`) | admin | — |
| E-Learning Learner (`/api/elearning/*`) | any active user (`LearnerAuth`) | any active user (enroll once, upload proof/lampiran, submit) | — |
| E-Learning Admin Studio (`/api/admin/elearning/*`) | admin | admin (kelas, templates, materi, sertifikat, reset) | admin (proof audit & manual grading) |

## Deferred items, continued (historical note: built 2026-12-03, Schema v2)

On 2026-12-03, schema version reached **2** before subsequent additive Schema v3 (`organisasi`/`oprec`) and Schema v4 (`elearning`) migrations:

- **PDF SPJ** — done. `GET /api/admin/spj/{id}/unduh?format=pdf`
  (default remains CSV). Renders with `printpdf` 0.7; text is
  sanitised to ASCII (built-in Helvetica). Same data as the JSON SPJ.
- **QR / self-service absen** — done. `POST /api/admin/kegiatan/{id}/absen/qr`
  (sekum/admin) creates a tokenised link (`abs_…`, 48 random hex
  chars) and returns the link + QR as SVG; `GET .../absen/qr` fetches
  the active link; `GET .../absen/qr.svg` downloads the QR image.
  Public: `GET /api/absen/{token}` (link info + window status) and
  `POST /api/absen/{token}` (`{"nama","status"}` — status defaults
  to `hadir`). Window: opens at the kegiatan's start, closes
  `tutup_setelah_jam` hours after it ends (default 2, 0–72,
  configurable per link); times are WIB (UTC+7). Duplicate nama via
  the public link is 409 (sekum corrects it via the admin absen
  endpoints); submissions are audit-logged with no user id and
  appear in the existing absen rekap (`dicatat_oleh = 0`). The QR
  encodes `{PUBLIC_BASE_URL}/api/absen/{token}` — set
  `PUBLIC_BASE_URL` to the origin participants actually open
  (default `http://localhost:3005`).
- **OFA split-rule presets** — done (see Fase 2 above). No preset
  exists by default; the user defines them.
- **Inquiry persistence** — done. `POST /api/inquiries` now writes
  to the `inquiries` table in SQLite (same request/response shape
  and validation as before, still capped at 500 rows with 429).
  Admins can list them at `GET /api/admin/inquiries` (admin only;
  there is deliberately no public list endpoint). Inquiries submitted
  to the previously running server (in-memory) could not be
  recovered — they are gone.

## Still deferred / not built

- **PDF output for template surat** — template rendering still
  produces a draft surat keluar (JSON) only.
- **Refly alignment** — skipped per user decision (2026-12-03); Bendum
  features were built fresh from the planning doc.
- **OFA fixed split rule** — intentionally not assumed; presets are
  empty by default and the user defines the split.

## Historical Verification Snapshot (2026-12-03, Schema v2)

*Catatan historis untuk build v2 sebelum penambahan Schema v3 dan v4:*

- `cargo clippy --all-targets -- -D warnings` — clean (exit 0).
- `cargo test` — 23 passed, 0 failed (18 from Fase 0–4, 5 new:
  SPJ PDF download, OFA aturan validation + apply, QR self-service
  flow, QR closed-window rejection, inquiry persistence + admin list).
- Live test server on port 18080 with a throwaway database:
  72 end-to-end curl checks passed, 0 failed (public API, login/me,
  401/403 cases, proker/kegiatan/absen, surat + disposisi + template
  rendering, inventaris pinjam/kembali, pedoman versioning, kas saldo
  + batal, RAB approval flow + item lock, OFA persen freeze +
  rekap, SPJ JSON/CSV, laporan, dashboard, file upload/download +
  keuangan 403 for sekum, change-password). Test server stopped
  afterwards; the production backend on port 8080 was not restarted
  and still serves the old binary.
- Live test server on port 18080 with a throwaway database
  (deferred items, same day): **38 checks passed, 0 failed** —
  public API, login, SPJ PDF (`application/pdf`, `%PDF-` magic,
  5,326 bytes, CSV default still works, 401 without token), QR
  create + SVG endpoint + public link info + self-service submit
  (201, appears in rekap) + duplicate 409 + closed window 409 +
  unknown token 404, OFA preset persen-sum-90 rejected (400) +
  60/40 preset created + applied to 2 draft distributions + nominal
  preset applied, inquiry POST (201) + admin list + 401 without
  token + inquiry survived a test-server restart on the same DB.
  Test servers were stopped by exact PID; throwaway DBs removed.
  **The production backend on port 8080 was NOT restarted and still
  serves the previous build — restart it to pick up this build**
  (see below).

## Running the new backend

```bash
cd backend
# First run creates data/risti.db, runs migrations v1 -> v4, and seeds admin + 4 E-Learning classes.
# Set ADMIN_EMAIL / ADMIN_PASSWORD to choose the seed credentials.
# Existing databases are migrated automatically (v1 -> v4 on startup).
# PUBLIC_BASE_URL sets the origin baked into QR absen links
# (default http://localhost:3005).
PORT=8080 cargo run
# or, once built:
PORT=8080 ./target/debug/risti-definitive-backend
```

To pick up this build, stop the currently running backend (by its
exact PID — never a broad `pkill`) and start it again with the
command above. Then log in with the seeded admin and change the
temporary password immediately (`POST /api/admin/auth/change-password`).

## Schema v3 — Organisasi & Open Recruitment (migrasi fitur dari `Risti-website`)

Schema version v3 (`MIGRATION_V3` in `src/db.rs`) applies additively on
existing v1/v2 SQLite databases without touching existing tables or
public catalog routes, before `MIGRATION_V4` runs for E-Learning.

### New modules & tables
- `src/organisasi.rs`: `profil_organisasi` (singleton), `jabatan`, `divisi`
  (`bidang`/`divisi` with unique slug), `pengurus` (optionally linked to
  `users`), `artikel` (CMS articles with unique slug & publish flag).
- `src/oprec.rs`: `pendaftar` (linked 1:1 to `users` with `role = 'pendaftar'`).

### Role isolation (`pendaftar`)
- `AuthUser` (`src/auth.rs`) rejects `role == 'pendaftar'` with `403 Forbidden`
  across every `/api/admin/*` route.
- `PendaftarAuth` restricts `/api/pendaftar/*` strictly to `role == 'pendaftar'`.
- File uploads now support `visibility = 'publik'` (admin/sekum only,
  `png`/`jpg`/`jpeg`/`webp`, served read-only at `GET /api/media/{id}`)
  and `visibility = 'pendaftar'` (2 MB limit on `/api/pendaftar/berkas`,
  downloadable only by the owning pendaftar or `admin`/`sekum`).

### New endpoints
- **Public**:
  - `GET /api/media/{id}`
  - `GET /api/organisasi/profil`
  - `GET /api/organisasi/divisi?kategori=`, `GET /api/organisasi/divisi/{slug}`
  - `GET /api/organisasi/struktur`, `GET /api/organisasi/struktur/{slug}` (`ksb` or divisi slug)
  - `GET /api/artikel?q=&limit=&offset=`, `GET /api/artikel/{slug}`
  - `GET /api/pendaftaran/status`, `POST /api/pendaftaran` (active window WITA, auto-login Bearer token)
- **Portal Pendaftar** (`Authorization: Bearer <token>`, `pendaftar` role only):
  - `GET /api/pendaftar/dashboard` (status + 7-field completion percentage & `belum_lengkap`)
  - `GET/PATCH /api/pendaftar/profile`
  - `POST /api/pendaftar/berkas` (`jenis=foto|cv`, max 2 MB), `GET /api/pendaftar/berkas/{jenis}`
  - `POST /api/pendaftar/change-password`, `POST /api/pendaftar/logout`
- **Admin Organisasi & Oprec** (`/api/admin/...`, `AuthUser`):
  - `GET/PATCH /api/admin/organisasi/profil` (PATCH: `admin`)
  - `GET /api/admin/organisasi/ringkasan` (any internal)
  - `GET/POST /api/admin/jabatan`, `PATCH/DELETE /api/admin/jabatan/{id}` (write/delete: `admin`, 409 if in use)
  - `GET/POST /api/admin/divisi`, `PATCH/DELETE /api/admin/divisi/{id}` (write/delete: `admin`, 409 if in use)
  - `GET/POST /api/admin/pengurus`, `GET/PATCH /api/admin/pengurus/me`, `GET/PATCH/DELETE /api/admin/pengurus/{id}` (write/delete: `admin`/`sekum`; `role` change & `PATCH /api/admin/pengurus/{id}/promote`: `admin`)
  - `GET/POST /api/admin/artikel`, `GET/PATCH/DELETE /api/admin/artikel/{id}` (write/delete: `admin`/`sekum`)
  - `GET /api/admin/pendaftar`, `GET/DELETE /api/admin/pendaftar/{id}`, `PATCH /api/admin/pendaftar/{id}/status`, `GET /api/admin/pendaftar/{id}/berkas/{jenis}` (`admin`/`sekum`)

## Schema v4 — E-Learning Interaktif (4 Kelas, Gate Bukti Like, 4 Lab, & Upload Sertifikat)

Schema version is now **4** (`MIGRATION_V4` in `src/db.rs` adds 7 tables
— `elearning_kelas`, `elearning_enrollments`, `elearning_templates`,
`elearning_materi`, `elearning_progress`, `elearning_submissions`,
`elearning_sertifikat` — plus 4 indexes; v1–v3 tables and existing routes
remain unchanged).

### Rules & Auto-Check Engine (`src/elearning.rs`)
- **4 fixed classes** seeded idempotently on startup (`seed_elearning_kelas`):
  `it-network` (`network`), `cinematography` (`cinema`),
  `programming` (`programming`), and `graphic-design` (`design`).
- **1-class lock**: `elearning_enrollments` enforces `UNIQUE(user_id)`.
  Students pick 1 class (`POST /api/elearning/enroll`, `409` on second
  attempt); only `admin` can reset (`DELETE /api/admin/elearning/enrollments/{user_id}`).
- **Video gate (no watch timer)**: each lesson links to `instagram` or
  `tiktok`. Uploading a PNG/JPG/JPEG like-proof screenshot (<= 2 MB) at
  `POST /api/elearning/materi/{id}/unlock` unlocks the lesson and logs
  attendance (`absen_at`). Admin reviews screenshots manually; rejecting
  sets `gate_status = 'rejected'` and re-locks submission (`403`).
- **Activity mode & template integrity**: admin chooses `form_only` or
  `lab_and_form` (using a class preset `template_id` validated to match
  `kelas_id`, custom `template_override`, or class `default_template`).
  Learner detail responses strip form `answer` keys and grading rules
  (`expected_config`, `code_checks`, `targets`, etc.).
- **Auto-check + manual grading**: `evaluate_submission` (triggered on
  `POST /api/elearning/materi/{id}/submit`) auto-checks text/number/choice
  form answers (`essay` is marked manual), Cisco IP/mask/gateway/link/ping
  topology, Virtual Camera numeric settings, CapCut Lite clip ordering,
  and HTML/CSS/JS/Bootstrap code rules (PHP / PHP-WASM are excluded).
  Design tool exports (`lampiran_file_id`), Figma/Canva `design_url`, and
  final pass status (`lulus`/`revisi`) are graded manually by `admin`.
- **Manual E-Certificate & file isolation**: `admin` uploads PDF/PNG/JPG
  (<= 5 MB) per enrolled participant (`POST /api/admin/elearning/sertifikat`);
  learners download via `GET /api/elearning/sertifikat/unduh`, and anyone
  can verify a code at `GET /api/elearning/sertifikat/{kode}`. Files stored
  with `visibility = 'elearning'` are restricted to `ROLE_ADMIN` in
  `admin.rs` (`list_files`/`download_file`).

### Endpoints (`src/elearning.rs`)
- **Public** (`public_elearning_router`, 64 KiB limit):
  - `GET /api/elearning/kelas`
  - `GET /api/elearning/sertifikat/{kode}`
- **Learner** (`learner_elearning_router`, `LearnerAuth`, 3 MiB limit):
  - `GET /api/elearning/me`, `POST /api/elearning/enroll`
  - `GET /api/elearning/materi`, `GET /api/elearning/materi/{id}`
  - `POST /api/elearning/materi/{id}/unlock` (multipart `screenshot` + optional `social_username`)
  - `POST /api/elearning/materi/{id}/lampiran` (multipart `file` PNG/JPG/JPEG <= 2 MB)
  - `POST /api/elearning/materi/{id}/submit`
  - `GET /api/elearning/files/{id}` (own proof/lampiran download)
  - `GET /api/elearning/sertifikat`, `GET /api/elearning/sertifikat/unduh`
- **Admin** (`admin_elearning_router`, `AuthUser` with `ROLE_ADMIN`, 10 MiB limit):
  - `GET /api/admin/elearning/kelas`, `PATCH /api/admin/elearning/kelas/{id}`
  - `GET/POST /api/admin/elearning/templates`, `PATCH/DELETE /api/admin/elearning/templates/{id}`
  - `GET/POST /api/admin/elearning/materi`, `GET/PATCH/DELETE /api/admin/elearning/materi/{id}`
  - `GET /api/admin/elearning/proofs`, `PATCH /api/admin/elearning/proofs/{progress_id}`
  - `GET /api/admin/elearning/submissions`, `PATCH /api/admin/elearning/submissions/{id}`
  - `GET /api/admin/elearning/files/{id}`
  - `GET /api/admin/elearning/enrollments`, `DELETE /api/admin/elearning/enrollments/{user_id}`
  - `GET/POST /api/admin/elearning/sertifikat`, `DELETE /api/admin/elearning/sertifikat/{id}`

### Verification (2026-12-07)
- `cargo build` (dev target 5.66s) and `cargo clippy --all-targets -- -D warnings` — 0 issues.
- `cargo test` — **32 passed, 0 failed** (29 existing + 3 E-Learning suites).
- Live HTTP E2E against a throwaway `/tmp` DB on temp port `18081` + Next.js SSR on `13005`: **38/38 checks passed** (including existing `/api/health`, `/api/homepage`, `/api/news` returning `200`, 1-class lock `201`/`409`, proof rejection & re-unlock, auto-score `100`, manual grading, manual certificate upload/download/verify, enrollment reset, and Next.js SSR `200` routes); temp processes stopped and `/tmp` artifacts removed. Production ports `8080`/`3005` were not restarted during verification.
