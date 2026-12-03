# Implementation Notes — Admin Backend (Sekum & Bendum)

Built 2026-12-03, per `~/workspace/risti-integration/risTI-backend-planning-sekum-bendum.md`.
The public catalog API is unchanged. All new code lives in `backend/src/`
(`common.rs`, `db.rs`, `auth.rs`, `admin.rs`, `sekum.rs`, `bendum.rs`,
plus `spj_pdf.rs` for the SPJ PDF renderer, added with the deferred
items). Schema version is now **2** (see "Deferred items, continued").

## What was built

### Fase 0 — Foundation
- **SQLite** (`rusqlite` 0.32, bundled): database file `data/risti.db`
  (overridable with `DATABASE_PATH`), versioned migrations run on startup
  (`schema_migrations` table, current version 2). WAL journal mode.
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
| OFA aturan (presets) | bendum, admin, ketua | bendum, admin | — |
| SPJ, laporan | bendum, admin, ketua | bendum, admin | ketua, admin (SPJ) |
| Users | admin | admin | — |
| Inquiries (admin list) | admin | — | — |
| Dashboard | any logged-in user (finance fields only for bendum/admin/ketua) | — | — |
| QR / self-service absen link | any logged-in user (fetch QR) | sekum, admin (create link) | — |
| Public absen submit (`POST /api/absen/{token}`) | no login | anyone with the link, inside the window | — |

## Deferred items, continued (built 2026-12-03)

Schema version is now **2** (migration v2 applies automatically on
startup to existing v1 databases; no data is lost).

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

## Verification (2026-12-03)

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
# First run creates data/risti.db and seeds the admin user.
# Set ADMIN_EMAIL / ADMIN_PASSWORD to choose the seed credentials.
# Existing databases are migrated automatically (v1 -> v2 on startup).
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
