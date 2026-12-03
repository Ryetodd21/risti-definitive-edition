# RisTI Definitive Edition

Academic and editorial web platform built with **Next.js (App Router, TypeScript, Tailwind CSS v4)** as the frontend and **Rust (Axum 0.8 + Tokio)** as the backend API, reverse-engineered from the live architecture of `https://www.saic.edu/` using MCP **REA** (`reverse-engineer-anything`).

> **Keep this repository private.** Production environment files (for
> example `.env.production`) are intentionally kept in git — see
> `.gitignore` and the note in [Setup from Scratch](#setup-from-scratch).
> Never make this repo public.

## Reverse-Engineering Provenance (MCP REA)

- **Source Capture**: `capture_browser_scenario` against `https://www.saic.edu/` (Chromium `158.0.8127.18`, `1440x900`), retained evidence ID:
  `ev_1b74b2b04b8414c46b98d36c6b1462ea885df81928d1005d5113636b75bb06f1`
- **Observed Architecture**: Drupal Pattern Lab (`themes/custom/saic`) structured into 14 homepage blocks plus dynamic alert polling:
  1. `block-alert-banner-block` -> `GET /api/alerts` (modeled after `GET https://www.saic.edu/alerts`)
  2. `cc--header` (`cc--utility-quick-links`, `cc--utility-menu`, `cc--main-menu`, `cc--search-form`)
  3. `cc--hp-hero` (wordmark lockup, kinetic backdrop with `Pause Motion` / `Play Motion`, bottom-anchored primary nav + Search dialog)
  4. `cc--three-col-links` (3 deadline & announcement cards)
  5. `cc--full-width-cta` ("Curious. Bold. Ambitious." + `#2` Ranking accolade card)
  6. `cc--full-width-media-and-text` (asymmetric full-width International Studio Campus spotlight)
  7. `cc--manual-cards-carousel` #1 (5-card Heritage carousel with Prev/Next controls)
  8. `cc--video-testimonial` (3 vertical 9:16 student voice cards with story modal)
  9. `cc--manual-cards-carousel` #2 (4-card Careers & Practice carousel)
  10. `cc--media-explorer` (5-tab interactive Magazine Explorer + 3-up back-issue promo cards)
  11. `cc--featured-events` (`#F99D1E` marigold band with interactive category filters)
  12. `cc--news-cards-three-up` (3-column Latest News grid)
  13. `cc--social-media-promo` & `cc--back-to-top`
  14. `cc--footer` (4-column Swiss grid, Image/Artwork Credits modal, Cookie Notice banner)
- **Extracted Palette & Typography**:
  - Surfaces & Ink: `#000000`, `#FFFFFF`, `#FAFAFA`, `#EDEDED`, `#DFDFDF`, `#5D6966`
  - Accents: `#00A1CA` (cyan), `#F7DC05` (yellow), `#E1E327` (chartreuse), `#EC0B88` (magenta), `#FF7175` (coral), `#00B0AB` (teal), `#F99D1E` (marigold), `#EF4123` (vermilion)
  - Type Pairing: **Montserrat** + **Barlow Condensed** (`next/font/google`), modeled on `Gotham A/B` + `Gotham Narrow A/B`.
- **Clean-Room Boundaries**: Proprietary SAIC photography and third-party ad/analytics beacons observed during capture are intentionally excluded; visuals use generative Swiss/Bauhaus SVG compositions (`ArtworkFrame`).

## Architecture & Expected Scale

- **Backend (`backend/`)**: Single-process Axum 0.8 HTTP server serving immutable catalog JSON and admissions inquiries persisted in SQLite (bounded store, `MAX_INQUIRIES = 500`, `DefaultBodyLimit = 64 KiB`). The admin systems (Sekum & Bendum) persist in SQLite (`backend/data/risti.db`, created automatically on first run) with bcrypt-hashed passwords and Bearer session tokens. Assumed load: moderate single-instance public showcase & admissions inquiry traffic.
- **Frontend (`frontend/`)**: Next.js 16 App Router SSR (`force-dynamic`) fetching backend endpoints via `API_INTERNAL_URL` (default `http://127.0.0.1:8080`) and proxying browser `/api/*` requests through `next.config.ts` rewrites.

## Setup from Scratch

### Prerequisites

- **Rust** (via [rustup](https://rustup.rs/)) — the backend builds with the stable toolchain. Verify with `cargo --version` and `rustc --version`.
- **Node.js 20+ and npm** — the frontend runs on Node.js. Verify with `node --version` and `npm --version`.
- **Git** — to clone the repository.

### 1. Clone the repository

```bash
git clone <private-repo-url>
cd risti-definitive-edition
```

Replace `<private-repo-url>` with this repository's private URL. This
repository must stay private: production environment files (for example
`.env.production`) are intentionally tracked in git, and the `.gitignore`
deliberately does **not** ignore them. Build artifacts (`target/`,
`.next/`, `node_modules/`), the SQLite database (`backend/data/*.db`)
and uploaded files (`backend/data/uploads/`) are ignored instead.

### 2. Backend setup (port `8080`)

```bash
cd backend
```

No manual database setup is needed. On the first run the server creates
`data/risti.db` (SQLite, migrations run automatically) and the
`data/uploads/` folder, then seeds one admin user:

- Without extra configuration the admin is `admin@risti.local` with the
  documented temporary password `RisTI-Admin-Temp-2026!`. The startup
  log prints a warning with the password.
- To choose the seed credentials instead, set them before the first run:

```bash
ADMIN_EMAIL=admin@risti.local ADMIN_PASSWORD='ganti-dengan-password-kuat' PORT=8080 cargo run
```

Environment variables (all optional):

| Variable | Default | Meaning |
| --- | --- | --- |
| `PORT` | `8080` | Port the backend listens on |
| `DATABASE_PATH` | `data/risti.db` | SQLite database file |
| `UPLOAD_DIR` | `data/uploads` | Uploaded files directory |
| `CORS_ORIGIN` | `http://localhost:3000,http://localhost:3005,http://127.0.0.1:3005` | Allowed CORS origins (comma-separated) |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` | (temporary admin, see above) | Credentials for the seeded first admin |

Start the backend:

```bash
PORT=8080 cargo run
```

Or run the already-built binary directly:

```bash
PORT=8080 ./target/debug/risti-definitive-backend
```

Check it is up:

```bash
curl http://127.0.0.1:8080/api/health
# {"status":"ok","service":"risti-definitive-edition-api"}
```

### 3. Frontend setup (port `3005`)

```bash
cd frontend
npm install
API_INTERNAL_URL=http://127.0.0.1:8080 npm run dev -- -p 3005
```

Open `http://127.0.0.1:3005/`. Port `3000` is already used by another
service on the host, so the frontend runs on port `3005`.

### 4. First login (admin)

Log in with the seeded admin and change the temporary password
immediately — changing the password invalidates all sessions:

```bash
# Log in, copy the "token" from the response
curl -X POST http://127.0.0.1:8080/api/admin/auth/login \
  -H 'content-type: application/json' \
  -d '{"email":"admin@risti.local","password":"RisTI-Admin-Temp-2026!"}'

# Change the password (replace <token> and the new password)
curl -X POST http://127.0.0.1:8080/api/admin/auth/change-password \
  -H "authorization: Bearer <token>" \
  -H 'content-type: application/json' \
  -d '{"current_password":"RisTI-Admin-Temp-2026!","new_password":"ganti-dengan-password-kuat"}'
```

After that, create the sekum/bendum/ketua/anggota accounts with
`POST /api/admin/auth/register` (admin only). See
[`backend/IMPLEMENTATION.md`](backend/IMPLEMENTATION.md) for the full
role matrix and endpoint list.

## Running Locally

### 1. Start the Rust Backend (port `8080`)
```bash
cd backend
PORT=8080 cargo run
```

### 2. Start the Next.js Frontend (port `3005`)
```bash
cd frontend
API_INTERNAL_URL=http://127.0.0.1:8080 npm run dev -- -p 3005
```
Open `http://127.0.0.1:3005/`.

## API Endpoints

### Public API (no login)

- `GET /api/health` — Service readiness check
- `GET /api/alerts` — Active alert banner items
- `GET /api/shell` — Slim shared navigation, footer, alerts, and studio credits payload for inner pages
- `GET /api/homepage` — Full structured homepage payload
- `GET /api/programs?level=&q=` — Filterable undergraduate, graduate, and continuing programs
- `GET /api/events?category=&q=` and `GET /api/events/{slug}` — Events list & detail
- `GET /api/news?category=&q=` and `GET /api/news/{slug}` — News archive & detail
- `GET /api/search?q=` — Cross-catalog live search (`400` if `q` exceeds 120 chars)
- `POST /api/inquiries` — Validated prospectus/inquiry submission, persisted in SQLite (`201 Created`, `400 Bad Request` on invalid fields, `429` when the 500-record store is full). Admins can list them at `GET /api/admin/inquiries`.
- `GET /api/absen/{token}` and `POST /api/absen/{token}` — Public self-service absen via a QR/token link (no login). See the Admin API section below.

### Admin API — Sekum & Bendum (login required)

All admin routes live under `/api/admin/...` and require
`Authorization: Bearer <token>` from `POST /api/admin/auth/login`.
Roles: `admin`, `sekum`, `bendum`, `ketua`, `anggota`.

- **Auth & users:** login/logout/me/change-password, register users, list/patch users (admin only).
- **Sekum (Administrasi):** surat masuk & keluar (auto numbering + disposisi), template surat (with `{{variables}}` rendering), proker & kegiatan & jadwal, absensi + rekap/CSV, QR / self-service absen (tokenised link + SVG QR, window opens at kegiatan start and closes 2 hours after it ends by default), inventaris (+ peminjaman/pengembalian), pedoman (versioned).
- **Bendum (Perbendaharaan):** kas umum (integer rupiah, saldo computed, cancellation keeps the row), RAB per proker (approval flow; bendum/admin/ketua only), arsip, OFA "One For All" (inflows + configurable nominal/persen distributions + reconciliation + named split-rule presets under `/api/admin/ofa/aturan`, presets start empty), SPJ per proker (JSON + CSV + PDF via `GET /api/admin/spj/{id}/unduh?format=pdf`), laporan per proker & laporan bendahara (JSON + CSV), dashboard (saldo kas, kalender kegiatan, over-budget warnings).

The QR absen link encodes `{PUBLIC_BASE_URL}/api/absen/{token}` — set
`PUBLIC_BASE_URL` to the origin participants actually open (default
`http://localhost:3005`) so the QR code scans to a working URL.

Full endpoint list, role matrix, data model, and deferred items:
[`backend/IMPLEMENTATION.md`](backend/IMPLEMENTATION.md).

## Verification Commands

```bash
# Backend lint & integration tests
cd backend && cargo clippy --all-targets -- -D warnings && cargo test

# Frontend typecheck, lint & production build
cd frontend && npx tsc --noEmit && npm run lint && npm run build
```

All commands above were verified on 2026-12-03 (backend clippy clean,
23 tests passing; frontend `npm install`, `tsc`, `lint`, and `build`
all exit 0). A 38-check live end-to-end run on a throwaway database
also passed on 2026-12-03 (SPJ PDF, QR absen, OFA presets, inquiry
persistence across restart).
