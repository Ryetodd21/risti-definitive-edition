# Implementation Notes — Admin Backend (Sekum & Bendum)

Built 2026-12-03, per `~/workspace/risti-integration/risTI-backend-planning-sekum-bendum.md`.
The public catalog API is unchanged. All new code lives in `backend/src/`
(`common.rs`, `db.rs`, `auth.rs`, `admin.rs`, `sekum.rs`, `bendum.rs`).

## What was built

### Fase 0 — Foundation
- **SQLite** (`rusqlite` 0.32, bundled): database file `data/risti.db`
  (overridable with `DATABASE_PATH`), versioned migrations run on startup
  (`schema_migrations` table, current version 1). WAL journal mode.
- **Auth**: `users` table (bcrypt password hashes, never plaintext),
  `sessions` table with random `rt_…` Bearer tokens (30-day expiry),
  `POST /api/admin/auth/login|logout`, `GET /api/admin/auth/me`,
  `POST /api/admin/auth/change-password` (invalidates all sessions),
  `POST /api/admin/auth/register` + `GET/PATCH /api/admin/users`
  (admin only). Roles: `admin`, `sekum`, `bendum`, `ketua`, `anggota`.
- **First-run seed**: if the users table is empty, one admin is created
  from `ADMIN_EMAIL` / `ADMIN_PASSWORD` when set, otherwise
  `admin@risti.local` with the documented temporary password
  `RisTI-Admin-Temp-2026!` — **change it immediately after the first
  login**. The startup log prints a warning with the password.
- **File storage**: `data/uploads/` (overridable with `UPLOAD_DIR`),
  metadata in the `files` table, 10 MB limit, allowed types
  pdf/png/jpg/jpeg/docx/xlsx/csv. `POST /api/admin/files` (multipart),
  `GET /api/admin/files/{id}` (download). Files marked `keuangan` are
  only downloadable by bendum/admin/ketua.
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
  is configured per distribution record. If a fixed rule is decided
  later, it can be added as a preset on top of this model.

### Fase 3 — SPJ & laporan
- SPJ per proker generated from system data (RAB + items with
  realisasi, kas transactions, attendance recaps), versioned,
  status draf/diajukan/disetujui. Output: JSON + CSV download.
  **PDF output is deferred** — no PDF crate was added; the SPJ data
  model is ready for a PDF renderer later.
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

All admin routes are under `/api/admin/...` (one prefix, used
consistently). The public routes (`/api/health`, `/api/alerts`,
`/api/shell`, `/api/homepage`, `/api/programs`, `/api/events`,
`/api/news`, `/api/search`, `POST /api/inquiries`) are unchanged and
still work without a token. CORS now also allows PATCH/DELETE and the
`Authorization` header; the public 64 KiB body limit is unchanged,
admin routes have their own 10 MiB limit for uploads.

## Role matrix (summary)

| Area | Read | Write | Approve |
| --- | --- | --- | --- |
| Surat, template, absen, inventaris, pedoman | any logged-in user | sekum, admin | — |
| Proker, kegiatan, jadwal | any logged-in user | sekum, admin | — |
| Kas umum | bendum, admin, ketua | bendum, admin | — |
| RAB | bendum, admin, ketua | bendum, admin | ketua, admin |
| Arsip, OFA | bendum, admin, ketua | bendum, admin | — |
| SPJ, laporan | bendum, admin, ketua | bendum, admin | ketua, admin (SPJ) |
| Users | admin | admin | — |
| Dashboard | any logged-in user (finance fields only for bendum/admin/ketua) | — | — |

## Deferred / not built

- **PDF output for SPJ and template surat** — JSON + CSV only for now.
- **QR / self-service absen** — absen is manual entry by sekum (upsert).
- **Refly alignment** — skipped per user decision (2026-12-03); Bendum
  features were built fresh from the planning doc.
- **OFA fixed split rule** — intentionally not assumed; per-record
  nominal/persen configuration instead (see above).
- **Inquiry persistence** — `POST /api/inquiries` still uses the
  in-memory store (max 500, lost on restart), as before.

## Verification (2026-12-03)

- `cargo clippy --all-targets -- -D warnings` — clean (exit 0).
- `cargo test` — 18 passed, 0 failed.
- Live test server on port 18080 with a throwaway database:
  72 end-to-end curl checks passed, 0 failed (public API, login/me,
  401/403 cases, proker/kegiatan/absen, surat + disposisi + template
  rendering, inventaris pinjam/kembali, pedoman versioning, kas saldo
  + batal, RAB approval flow + item lock, OFA persen freeze +
  rekap, SPJ JSON/CSV, laporan, dashboard, file upload/download +
  keuangan 403 for sekum, change-password). Test server stopped
  afterwards; the production backend on port 8080 was not restarted
  and still serves the old binary.

## Running the new backend

```bash
cd backend
# First run creates data/risti.db and seeds the admin user.
# Set ADMIN_EMAIL / ADMIN_PASSWORD to choose the seed credentials.
PORT=8080 cargo run
# or, once built:
PORT=8080 ./target/debug/risti-definitive-backend
```

Then log in with the seeded admin and change the temporary password
immediately (`POST /api/admin/auth/change-password`).
