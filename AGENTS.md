# Memory Proyek RisTI Definitive Edition

Terakhir dicocokkan: 2026-12-03. Berlaku hanya untuk direktori `/home/terio-op/risti-definitive-edition/` (`backend/`, `frontend/`, `README.md`). Proyek ini terpisah dari repositori lain di home directory (`server/`, `website/`, `monitor-ung-app/`); jangan ubah proyek lain saat bekerja di sini.

## Asal desain dan batasan konten

- Arsitektur UI dan struktur informasi direkonstruksi via MCP REA dari `https://www.saic.edu/` (`ev_1b74b2b04b8414c46b98d36c6b1462ea885df81928d1005d5113636b75bb06f1`): 14 blok Drupal Pattern Lab (alert banner, utility bar, fullscreen hero + bottom primary nav, 3-col deadlines, CTA + `#2` ranking, campus feature, 2 carousel, 9:16 video testimonials, 5-tab magazine explorer, marigold events, 3-up news, follow-us promo, 4-col footer + credits modal + cookie notice).
- Palet kanvas/aksen: `#000000`, `#FFFFFF`, `#FAFAFA`, `#EDEDED`, `#DFDFDF`, `#5D6966`, `#00A1CA`, `#F7DC05`, `#E1E327`, `#EC0B88`, `#FF7175`, `#00B0AB`, `#F99D1E`, `#EF4123`. Tipografi: `Montserrat` + `Barlow Condensed` (`next/font/google`).
- Batasan *clean-room*: jangan masukkan foto berhak cipta SAIC atau script pelacak/iklan pihak ketiga. Visual memakai komponen SVG generatif `ArtworkFrame` dengan `useId()` agar `<pattern id>` unik saat modal terbuka.

## Stack dan struktur

| Komponen | Stack | File utama |
| --- | --- | --- |
| `backend/` | Rust edition 2024, Axum `0.8`, Tokio `1`, Serde `1`, tower-http `0.6` | `src/main.rs`, `src/data.rs`, `src/routes.rs` |
| `frontend/` | Next.js `16.5.0` (App Router, Turbopack), React `19.3.1`, TypeScript `5`, Tailwind CSS `4`, ESLint `9`, `lucide-react` | `next.config.ts`, `src/lib/types.ts`, `src/lib/api.ts`, `src/components/*`, `src/app/*` |

- Pertahankan blok aturan bawaan Next.js di `frontend/AGENTS.md` (otomatis dikelola CLI Next.js).

## Kontrak API dan perilaku kunci

- **Server Rust**: listen `0.0.0.0:${PORT:-8080}`, `DefaultBodyLimit::max(64 * 1024)`, CORS dikontrol `CORS_ORIGIN` (default `http://localhost:3000,http://localhost:3005,http://127.0.0.1:3005`). Axum 0.8 memakai sintaks path `{slug}`.
- **Endpoint**:
  - `GET /api/health` — readiness JSON.
  - `GET /api/alerts` — daftar banner pengumuman aktif.
  - `GET /api/shell` — payload ringan (`alerts`, `utility_links`, `utility_menus`, `primary_nav`, `footer_columns`, `image_credits`) untuk semua halaman dalam.
  - `GET /api/homepage` — payload penuh 14 section beranda.
  - `GET /api/programs?level=&q=`, `GET /api/events?category=&q=`, `GET /api/news?category=&q=`, `GET /api/search?q=` — menyaring terhadap `#[serde(skip)] pub search_blob` lowercase yang dipra-komputasi di `build_catalog()` **sebelum** `homepage` dibentuk. `q` dibatasi `<= 120` karakter (`400` jika berlebih).
  - `GET /api/events/{slug}`, `GET /api/news/{slug}` — lookup via `find_by_slug`, `404` JSON jika tidak ada.
  - `POST /api/inquiries` — validasi `name` (`2..=100`), `email` (`<= 254`, tanpa spasi, ada `@` dan domain bertitik), `level` (`undergraduate`|`graduate`|`continuing`), `program` (`<= 120`), `message` (`<= 1000`); mengembalikan `201` atau `400` beserta `fields`.
- **`shortcut` aktif**: penyimpanan inquiry memakai `RwLock<Vec<InquiryRecord>>` di memori berbatas `MAX_INQUIRIES = 500` (`429` saat penuh); data hilang bila backend restart. Upgrade ke SQLite/Postgres bila butuh persistensi.
- **Frontend Next.js**:
  - `next.config.ts` me-rewrite `/api/:path*` → `${API_INTERNAL_URL:-http://127.0.0.1:8080}/api/:path*`.
  - Semua route SSR (`page.tsx`, `programs`, `news`, `news/[slug]`, `events`, `events/[slug]`) memakai `export const dynamic = "force-dynamic"` dan `cache: "no-store"` agar `next build` tidak memanggil backend dan data selalu live. Dynamic `params`/`searchParams` wajib di-`await`.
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
