# Memory Proyek RisTI Definitive Edition

Terakhir dicocokkan: 2026-12-07. Berlaku hanya untuk direktori `/home/terio-op/risti-definitive-edition/` (`backend/`, `frontend/`, `README.md`, `PRD.md`, `plan.md`). Proyek ini terpisah dari repositori lain di home directory (`Risti-website/`, `server/`, `website/`, `monitor-ung-app/`); jangan ubah proyek lain saat bekerja di sini.

## Asal desain dan batasan konten

- Arsitektur UI dan struktur informasi direkonstruksi via MCP REA dari `https://www.saic.edu/` (`ev_1b74b2b04b8414c46b98d36c6b1462ea885df81928d1005d5113636b75bb06f1`): 14 blok Drupal Pattern Lab (alert banner, utility bar, fullscreen hero + bottom primary nav, 3-col deadlines, CTA + `#2` ranking, campus feature, 2 carousel, 9:16 video testimonials, 5-tab magazine explorer, marigold events, 3-up news, follow-us promo, 4-col footer + credits modal + cookie notice).
- Palet kanvas/aksen: `#000000`, `#FFFFFF`, `#FAFAFA`, `#EDEDED`, `#DFDFDF`, `#5D6966`, `#00A1CA`, `#F7DC05`, `#E1E327`, `#EC0B88`, `#FF7175`, `#00B0AB`, `#F99D1E`, `#EF4123`. Tipografi: `Montserrat` + `Barlow Condensed` (`next/font/google`).
- Batasan *clean-room*: jangan masukkan foto berhak cipta SAIC atau script pelacak/iklan pihak ketiga. Visual memakai komponen SVG generatif `ArtworkFrame` dengan `useId()` agar `<pattern id>` unik saat modal terbuka.

## Stack dan struktur

| Komponen | Stack | File utama |
| --- | --- | --- |
| `backend/` | Rust edition 2024, Axum `0.8`, Tokio `1`, Serde `1`, tower-http `0.6`, rusqlite `0.32` (WAL, Schema v4), bcrypt `0.17`, rand `0.9`, chrono `0.4`, printpdf `0.7`, qrcode `0.14` | `src/main.rs`, `src/data.rs`, `src/routes.rs`, `src/db.rs`, `src/auth.rs`, `src/common.rs`, `src/admin.rs`, `src/sekum.rs`, `src/bendum.rs`, `src/spj_pdf.rs`, `src/organisasi.rs`, `src/oprec.rs`, `src/elearning.rs` |
| `frontend/` | Next.js `16.5.0` (App Router, Turbopack), React `19.3.1`, TypeScript `5`, Tailwind CSS `4`, ESLint `9`, `lucide-react` | `next.config.ts`, `src/lib/{types,api,elearning-types,elearning-api}.ts`, `src/components/*`, `src/components/elearning/*`, `src/app/{page,programs,events,news,admin,elearning}/...` |

- Pertahankan blok aturan bawaan Next.js di `frontend/AGENTS.md` (otomatis dikelola CLI Next.js).

## Kontrak API dan perilaku kunci

- **Server Rust & DB SQLite (Schema v4)**: listen `0.0.0.0:${PORT:-8080}`, migrasi otomatis `v1`–`v4` di `backend/data/risti.db` (WAL) dan berkas unggahan di `UPLOAD_DIR` (`data/uploads`). Limit body per kelompok route: `64 KiB` (publik), `3 MiB` (`/api/pendaftar/*` dan `/api/elearning/*`), `10 MiB` (`/api/admin/*`). CORS dikontrol `CORS_ORIGIN` (default `http://localhost:3000,http://localhost:3005,http://127.0.0.1:3005`, mengizinkan `GET/POST/PATCH/DELETE` dan `Authorization`). Axum 0.8 memakai sintaks path `{slug}` / `{id}`.
- **Otentikasi & Isolasi Peran (`src/auth.rs`)**:
  - `AuthUser` memvalidasi token Bearer `rt_…` untuk `/api/admin/*` dan **menolak role `pendaftar` dengan `403`**.
  - `PendaftarAuth` membatasi `/api/pendaftar/*` hanya untuk `pendaftar`.
  - `LearnerAuth` mengizinkan akun aktif mana pun mengakses rute peserta `/api/elearning/*`, sedangkan rute pengelola `/api/admin/elearning/*` khusus `ROLE_ADMIN` (pemateri digabung ke `admin`).
- **Endpoint Katalog Publik & Inquiry**:
  - `GET /api/health`, `GET /api/alerts`, `GET /api/shell`, `GET /api/homepage`, `GET /api/programs?level=&q=`, `GET /api/events?category=&q=`, `GET /api/news?category=&q=`, `GET /api/search?q=` (`q <= 120` karakter), `GET /api/events/{slug}`, `GET /api/news/{slug}`.
  - `POST /api/inquiries` — validasi `name` (`2..=100`), `email` (`<= 254`, tanpa spasi, ada `@` dan domain bertitik), `level` (`undergraduate`|`graduate`|`continuing`), `program` (`<= 120`), `message` (`<= 1000`); tersimpan persisten di tabel SQLite `inquiries` (kapasitas `MAX_INQUIRIES = 500`, `429` saat penuh; daftar admin di `GET /api/admin/inquiries`).
- **Endpoint Sekum, Bendum, Organisasi & Oprec**: selengkapnya di [`backend/IMPLEMENTATION.md`](backend/IMPLEMENTATION.md).
- **Kontrak E-Learning Interaktif (`src/elearning.rs` & `frontend/src/components/elearning/*`)**:
  - Startup memanggil `seed_elearning_kelas` untuk menyediakan 4 kelas tetap (`it-network`, `cinematography`, `programming`, `graphic-design`). `elearning_enrollments` mengunci `UNIQUE(user_id)` (pilih ulang → `409`; reset hanya oleh `admin`).
  - Video Gate (IG/TikTok) **tidak memakai watch timer**; unggah screenshot bukti like (`<= 2 MB`) di `POST /api/elearning/materi/{id}/unlock` membuka materi & mencatat `absen_at` (ditolak `rejected` oleh admin mengunci kembali ke `403`).
  - Admin mengatur `mode_aktivitas` (`form_only` / `lab_and_form`) + template kelas. 4 lab (`NetworkPacketLab`, `CinemaStudioLab`, `ProgrammingSandboxLab` khusus HTML/CSS/JS/Bootstrap 5 tanpa PHP/PHP-WASM, `DesignWorkspaceLab` dengan Low-Fi Wireframe & upload gambar Figma/Canva untuk cek manual admin) **ber-UI terpisah dari website editorial** dengan CSS/SVG/Canvas murni dan `lucide-react` tanpa dependensi tambahan. E-Sertifikat diunggah manual oleh `admin` (`<= 5 MB`).
- **Frontend Next.js**:
  - `next.config.ts` me-rewrite `/api/:path*` → `${API_INTERNAL_URL:-http://127.0.0.1:8080}/api/:path*`.
  - Semua route SSR publik dan dinamis (`/`, `/programs`, `/news`, `/news/[slug]`, `/events`, `/events/[slug]`, `/elearning/materi/[id]`) memakai `export const dynamic = "force-dynamic"` dan `cache: "no-store"` agar `next build` tidak memanggil backend dan data selalu live. Dynamic `params`/`searchParams` wajib di-`await`.
  - Halaman `/news` dan `/events` memanggil `getShellData()` + satu fetch daftar tanpa ganda lalu menyaring kategori di memori.
  - `SiteShell` mengekspor `useSiteActions` dan `ActionNavItem` (menyatukan pemicu modal `#get-info` vs `<Link>`), membersihkan `searchLoading` saat input dikosongkan, dan mereset `inqProgram` saat `openInquiry()` dipanggil tanpa argumen.
  - `CardCarousel` menyinkronkan `activeIndex`, `atStart`, dan `atEnd` dari `scrollLeft` lewat `onScroll` + `requestAnimationFrame` (hindari `setState` sinkron di `useEffect` karena rule ESLint React 19 `react-hooks/set-state-in-effect`).
  - `HeroSection` menutup submenu via `pointerdown` luar dan `Escape`.

## Operasi lokal dan verifikasi

- Port `3000` di mesin host sudah terpakai layanan lain; jalankan frontend di port **`3005`** (`PORT=8080` untuk backend Rust).
- Pemeriksaan setelah perubahan kode:
  - Backend: `cd backend && cargo clippy --all-targets -- -D warnings && cargo test`
  - Frontend: `cd frontend && npx tsc --noEmit && npm run lint && npm run build`

## Ponytail — skill wajib untuk semua agent

Sebelum melakukan tugas apa pun di repo ini (coding, review, audit, refactor,
fix), baca dulu `ponytail/AGENT.md`. File itu me-routing agent ke skill
Ponytail yang sesuai dengan yang user minta (lihat tabel routing di sana):
skill inti di `ponytail/skills/ponytail/SKILL.md`, review di
`ponytail/skills/ponytail-review/SKILL.md`, audit di
`ponytail/skills/ponytail-audit/SKILL.md`, dan seterusnya. Baca file skillnya
sampai selesai sebelum bertindak, dan tandai shortcut yang disengaja dengan
komentar `shortcut: <batasnya>, <kapan harus diperbaiki>`.
