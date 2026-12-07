# Plan Modul E-Learning Interaktif — `risti-definitive-edition`

> **Status dokumen (2026-12-07):** Mengkonsolidasikan rancangan final (Plan v2 beserta seluruh revisi) dan peta implementasi modul **E-Learning Interaktif** pada [`risti-definitive-edition`](file:///home/terio-op/risti-definitive-edition) (`backend/` Rust Axum + SQLite Schema v4 dan `frontend/` Next.js 16.5 App Router). Dokumen utama [`plan.md`](plan.md) tetap menjadi rencana lintas-modul proyek (termasuk Organisasi & Open Recruitment Schema v3).

---

## 1. Prinsip & Batasan Arsitektur

1. **0 dependensi baru:** [`backend/Cargo.toml`](backend/Cargo.toml) (Rust edition 2024, Axum 0.8, SQLite `rusqlite` 0.32 bundled) dan [`frontend/package.json`](frontend/package.json) (Next.js 16.5.0, React 19.3.1, Tailwind CSS 4, `lucide-react` `^1.46.0`) tetap utuh tanpa tambahan crate backend maupun npm package frontend. Seluruh UI lab dibangun memakai CSS/SVG/Canvas murni dan ikon `lucide-react`.
2. **Kompatibilitas penuh fitur existing:** katalog publik 14 blok editorial, `/api/programs`, `/api/events`, `/api/news`, `/api/search`, `POST /api/inquiries`, `/api/absen/{token}`, Sekum, Bendum, serta modul Organisasi & Open Recruitment (`v3`) tetap tidak berubah.
3. **Bebas beban berat di server:**
   - Tidak ada *watch timer* video di client maupun server.
   - Tidak ada PHP maupun PHP-WASM (kelas Programming mentok di HTML, CSS, JavaScript, dan Bootstrap 5).
   - Tidak ada generator PDF otomatis untuk E-Sertifikat (`sertifikat_pdf.rs` tidak dibuat; E-Sertifikat diunggah manual oleh `admin`).
4. **Pemisahan identitas UI:** lobby, halaman materi wrapper, sertifikat, dan Studio Admin tetap mengikuti gaya editorial website RisTI (`Montserrat` + `Barlow Condensed`), sedangkan **4 Lab Interaktif memakai workspace dan UI masing-masing** sesuai karakter alat kerjanya.

---

## 2. Ringkasan Revisi Final yang Diterapkan

| Aspek | Aturan Final |
|---|---|
| **Watch Timer** | Dihapus total. Pembukaan materi berbasis screenshot bukti like. |
| **Video Gate (IG / TikTok)** | Embed ringan opsional sesuai batasan platform (`VideoGatePanel`) + tombol utama **Buka di Aplikasi/Web Resmi** Instagram atau TikTok. Unggah screenshot bukti like (`PNG`/`JPG`/`JPEG` <= 2 MB) + `social_username` opsional membuka materi (`gate_status = 'unlocked'`) dan mencatat `absen_at`. |
| **Role Pemateri** | Digabung ke role `admin` (`ROLE_ADMIN`). Tidak ada role baru di `backend/src/auth.rs`. Peserta memakai ekstraktor `LearnerAuth` (menerima seluruh akun aktif termasuk `pendaftar` & `anggota`). |
| **Kunci 1 Kelas** | 4 kelas tetap (`it-network`, `cinematography`, `programming`, `graphic-design`) di-seed idempoten saat startup (`seed_elearning_kelas`). `elearning_enrollments` mengunci `UNIQUE(user_id)` (daftar ulang → `409`; reset hanya oleh `admin`). |
| **Mode Aktivitas & Template** | Admin memilih `mode_aktivitas` per materi video: `form_only` (hanya Form Pertanyaan) atau `lab_and_form` (Template kelas + Form Pertanyaan). `template_id` divalidasi harus milik `kelas_id` & `lab_type` yang sama (`400` jika lintas kelas); mendukung `template_override_json` dan clear via JSON `null` (`deserialize_nullable`). |
| **Auto-Check vs Cek Manual** | Otomatis (`auto_check_json`, `auto_score` `0..100`) untuk Form (`text`, `number`, `choice`), konfigurasi Cisco (`required_nodes`, `required_links`, `required_pings`), angka Kamera Virtual, susunan klip Timeline CapCut Lite, dan aturan kode Programming (`code_checks`). Manual oleh `admin` untuk seluruh gambar (bukti like & ekspor karya Graphic Design), link Canva/Figma, soal `essay`, serta status final (`lulus` / `revisi`, `final_score`, `feedback`). |
| **IT Network** | Workspace ala Cisco Packet Tracer (`NetworkPacketLab`): kanvas topologi drag-and-drop SVG, tipe perangkat & kabel terbatas sesuai template, inspektor IP/subnet/gateway/VLAN, simulasi PDU ping, dan mini CLI terminal (`ipconfig`, `show ip`, `ping`, `traceroute`). |
| **Cinematography** | UI tema gelap NLE (`CinemaStudioLab`): **Kamera Virtual** (nilai/target ISO, Shutter, Aperture, Kelvin, Focal Length, Grid diatur admin + auto-check) dan **CapCut Timeline Lite** (fitur inti: susun urutan track `video`/`text`/`audio`, atur durasi/teks/transisi ringan, cek urutan target admin tanpa menerima duplikat di luar urutan). |
| **Programming** | Workspace split-pane ala W3Schools Tryit (`ProgrammingSandboxLab`): HTML, CSS, JS, dan toggle Bootstrap 5 dengan live preview `<iframe sandbox="allow-scripts">` + console bridge `postMessage`; tanpa PHP/PHP-WASM. |
| **Graphic Design** | Studio 3 panel ala Figma/Canva (`DesignWorkspaceLab`) dengan template **Low-Fidelity Wireframe** (`wireframe_template`: `header`, `hero`, `grid`, `sidebar`, `form`, `cta`, `footer`) + brief desain, pengiriman URL `https://` Figma/Canva, dan unggah ekspor gambar PNG/JPG/JPEG <= 2 MB untuk cek manual admin. |
| **E-Sertifikat** | Diunggah manual oleh `admin` (`PDF`/`PNG`/`JPG`/`JPEG` <= 5 MB) per `(user_id, kelas_id)` lewat `/api/admin/elearning/sertifikat`; diunduh peserta lewat `/api/elearning/sertifikat/unduh` dan diverifikasi publik lewat `/api/elearning/sertifikat/{kode}`. |

---

## 3. Alur Sistem End-to-End

```mermaid
flowchart TD
    A["Siswa Login (akun aktif termasuk pendaftar / anggota)"] --> B{"Sudah Pilih 1 Kelas?"}
    B -- "Belum" --> C["Pilih 1 dari 4 Kelas (UNIQUE user_id, reset hanya admin)"]
    C --> D["Dashboard Kelas & Daftar Materi"]
    B -- "Sudah" --> D

    D --> E["Materi Video IG / TikTok (Buka App atau Web Resmi + Embed Opsional)"]
    E --> F["Upload Screenshot Bukti Like (PNG/JPG <= 2 MB + Username Opsional)"]
    F --> G["Auto-Unlock Materi + Absensi absen_at Tercatat (Bukti Masuk Antrean Admin)"]

    G --> H0{"Mode Aktivitas Materi"}
    H0 -- "form_only" --> I["Isi Form Pertanyaan Wajib"]
    H0 -- "lab_and_form" --> H1["IT Network: Topologi & IP Cisco (Auto-Check)"]
    H0 -- "lab_and_form" --> H2["Cinematography: Kamera Virtual & CapCut Lite (Auto-Check)"]
    H0 -- "lab_and_form" --> H3["Programming: HTML/CSS/JS/Bootstrap 5 (Auto-Check)"]
    H0 -- "lab_and_form" --> H4["Graphic Design: Low-Fi Wireframe + Link & Gambar Canva/Figma (Cek Manual)"]
    H1 --> I
    H2 --> I
    H3 --> I
    H4 --> I

    I --> J["Submit -> Hitung auto_check + auto_score -> Antrean Penilaian Admin"]
    J --> K{"Admin Tetapkan Lulus & Unggah E-Sertifikat?"}
    K -- "Ya" --> L["Peserta Unduh E-Sertifikat + Verifikasi Kode Publik"]
    K -- "Revisi / Bukti Ditolak" --> E
```

---

## 4. Arsitektur Backend (`backend/src/`, Schema SQLite v4)

### 4.1 Migrasi Database `MIGRATION_V4` ([`db.rs`](backend/src/db.rs#L165-L261))

7 tabel baru aditif (`v1`–`v3` tetap utuh) + 4 indeks:

1. `elearning_kelas`: `id`, `slug` (UNIQUE), `nama` (UNIQUE), `deskripsi`, `lab_type` (`'network' | 'cinema' | 'programming' | 'design'`), `aktif`, `default_template_json`, `created_at`, `updated_at`.
2. `elearning_enrollments`: `id`, `user_id` (UNIQUE FK `users` ON DELETE CASCADE), `kelas_id` (FK `elearning_kelas`), `enrolled_at`.
3. `elearning_templates`: `id`, `kelas_id` (FK `elearning_kelas`), `nama`, `lab_type`, `config_json`, `dibuat_oleh` (FK `users`), `created_at`, `updated_at`.
4. `elearning_materi`: `id`, `kelas_id` (FK `elearning_kelas`), `urutan`, `judul`, `ringkasan`, `platform` (`'instagram' | 'tiktok'`), `video_url`, `mode_aktivitas` (`'form_only' | 'lab_and_form'`), `template_id` (FK `elearning_templates` ON DELETE SET NULL), `template_override_json`, `form_schema_json`, `wajib`, `published`, `dibuat_oleh` (FK `users`), `created_at`, `updated_at`.
5. `elearning_progress`: `id`, `user_id` (FK `users` ON DELETE CASCADE), `materi_id` (FK `elearning_materi` ON DELETE CASCADE), `social_username`, `like_proof_file_id` (FK `files` ON DELETE SET NULL), `gate_status` (`'locked' | 'unlocked' | 'rejected'`), `proof_status` (`'pending' | 'approved' | 'rejected'`), `audit_note`, `audited_by` (FK `users`), `absen_at`, `updated_at`, `UNIQUE(user_id, materi_id)`.
6. `elearning_submissions`: `id`, `user_id` (FK `users` ON DELETE CASCADE), `materi_id` (FK `elearning_materi` ON DELETE CASCADE), `form_answers_json`, `lab_payload_json`, `selected_tool`, `design_url`, `lampiran_file_id` (FK `files` ON DELETE SET NULL), `auto_check_json`, `auto_score`, `final_score`, `status` (`'dikirim' | 'lulus' | 'revisi'`), `feedback`, `dinilai_oleh` (FK `users`), `submitted_at`, `updated_at`, `UNIQUE(user_id, materi_id)`.
7. `elearning_sertifikat`: `id`, `kode` (UNIQUE), `user_id` (FK `users` ON DELETE CASCADE), `kelas_id` (FK `elearning_kelas`), `nama_peserta`, `nama_kelas`, `file_id` (FK `files`), `catatan`, `uploaded_by` (FK `users`), `issued_at`, `UNIQUE(user_id, kelas_id)`.
- Indeks: `idx_elearning_materi_kelas`, `idx_elearning_progress_user`, `idx_elearning_submissions_materi`, `idx_elearning_templates_kelas`.

### 4.2 Keamanan, Integritas File, & Pemeliharaan

- **Otorisasi ([`auth.rs`](backend/src/auth.rs)):** `LearnerAuth` mengizinkan akun aktif masuk ke rute peserta `/api/elearning/*`; `AuthUser` dengan `require_roles(&auth, &[ROLE_ADMIN])` menjaga seluruh `/api/admin/elearning/*` dan `files` ber-visibility `'elearning'` di [`admin.rs`](backend/src/admin.rs).
- **Penyaringan Kunci Penilaian:** `GET /api/elearning/materi/{id}` menghapus kunci `answer` dari `form_schema` serta aturan kunci `expected_config`, `code_checks`, `camera_target`, dan `timeline_target` dari `template_config` sebelum dikirim ke peserta.
- **Anti-Orphan & Transaksi File ([`elearning.rs`](backend/src/elearning.rs)):** penulisan upload dipisahkan dari `insert_elearning_file` di dalam transaksi DB (`learner_unlock_materi`, `learner_upload_lampiran`, `admin_upload_sertifikat`), dengan penghapusan file temp saat DB gagal serta pembersihan file lama/orphan (`collect_and_delete_file_ids` + `remove_uploaded_files`) pada `admin_delete_materi`, re-upload `/lampiran`, dan penggantian `lampiran_file_id` saat resubmit.
- **Helper Bersama & Query Efisien:** `sanitize_upload_name` dan `deserialize_nullable` disatukan di [`common.rs`](backend/src/common.rs); `admin_list_materi` memakai 1 query `LEFT JOIN elearning_templates` (`ADMIN_MATERI_SQL`) tanpa N+1 di bawah mutex SQLite.

### 4.3 Daftar Endpoint (`backend/src/elearning.rs`)

- **Publik** (`public_elearning_router`, batas body 64 KiB):
  - `GET /api/elearning/kelas`
  - `GET /api/elearning/sertifikat/{kode}`
- **Portal Siswa** (`learner_elearning_router`, `LearnerAuth`, batas body 3 MiB):
  - `GET /api/elearning/me`, `POST /api/elearning/enroll`
  - `GET /api/elearning/materi`, `GET /api/elearning/materi/{id}`
  - `POST /api/elearning/materi/{id}/unlock` (multipart: `screenshot` PNG/JPG/JPEG <= 2 MB + opsional `social_username`)
  - `POST /api/elearning/materi/{id}/lampiran` (multipart: `file` PNG/JPG/JPEG <= 2 MB)
  - `POST /api/elearning/materi/{id}/submit`
  - `GET /api/elearning/files/{id}` (unduh bukti/lampiran milik sendiri)
  - `GET /api/elearning/sertifikat`, `GET /api/elearning/sertifikat/unduh`
- **Admin Studio** (`admin_elearning_router`, `AuthUser` + `ROLE_ADMIN`, batas body 10 MiB):
  - `GET /api/admin/elearning/kelas`, `PATCH /api/admin/elearning/kelas/{id}`
  - `GET/POST /api/admin/elearning/templates`, `PATCH/DELETE /api/admin/elearning/templates/{id}`
  - `GET/POST /api/admin/elearning/materi`, `GET/PATCH/DELETE /api/admin/elearning/materi/{id}`
  - `GET /api/admin/elearning/proofs`, `PATCH /api/admin/elearning/proofs/{progress_id}`
  - `GET /api/admin/elearning/submissions`, `PATCH /api/admin/elearning/submissions/{id}`
  - `GET /api/admin/elearning/files/{id}`
  - `GET /api/admin/elearning/enrollments`, `DELETE /api/admin/elearning/enrollments/{user_id}`
  - `GET/POST /api/admin/elearning/sertifikat`, `DELETE /api/admin/elearning/sertifikat/{id}`

---

## 5. Rancangan Frontend & 4 UI Lab Terpisah (`frontend/src/`)

- **Klien API & Tipe:** [`elearning-types.ts`](frontend/src/lib/elearning-types.ts) dan [`elearning-api.ts`](frontend/src/lib/elearning-api.ts) (`sessionStorage` token sesi + `fetchAuthorizedBlob` untuk pratinjau/unduh gambar & sertifikat ber-header `Authorization`).
- **Rute Halaman (`frontend/src/app/elearning/`):**
  - `/elearning` — login/profil peserta, pemilihan 1 kelas terkunci, daftar materi, status bukti like & absen, dan tautan klaim/cek sertifikat.
  - `/elearning/materi/[id]` (`export const dynamic = "force-dynamic"`, `await params`) — wrapper [`MateriWorkspace.tsx`](frontend/src/components/elearning/MateriWorkspace.tsx) yang memadukan [`VideoGatePanel.tsx`](frontend/src/components/elearning/VideoGatePanel.tsx), [`LabHost.tsx`](frontend/src/components/elearning/LabHost.tsx) (saat `mode_aktivitas === 'lab_and_form'`), dan [`LessonSubmissionPanel.tsx`](frontend/src/components/elearning/LessonSubmissionPanel.tsx).
  - `/elearning/sertifikat` — daftar/unduh sertifikat peserta & verifikasi publik berdasarkan `kode`.
  - `/elearning/studio` — Studio Admin (pengelolaan kelas & default template, preset template, CRUD materi video + form schema + pilihan `form_only`/`lab_and_form`, audit screenshot bukti like via [`AuthImage.tsx`](frontend/src/components/elearning/AuthImage.tsx), penilaian submission + pratinjau lampiran & hasil auto-check, reset enrollment, dan upload E-Sertifikat manual).
- **4 Lab Interaktif (`frontend/src/components/elearning/`):**
  1. [`NetworkPacketLab.tsx`](frontend/src/components/elearning/NetworkPacketLab.tsx): kanvas topologi jaringan teknis terang + toolbar alat (`Select`, `Cable`, `PDU`, `Delete`), dock perangkat (`router`, `switch`, `pc`, `server`, `ap`) dan kabel (`straight`, `crossover`, `fiber`, `serial`), inspektor IP/mask/gateway/VLAN, dan terminal CLI gelap.
  2. [`CinemaStudioLab.tsx`](frontend/src/components/elearning/CinemaStudioLab.tsx): workspace gelap NLE untuk mode Kamera Virtual (kontrol angka ISO, Shutter, Aperture, Kelvin, Focal Length, Grid) dan CapCut Timeline Lite (`video`, `text`, `audio`).
  3. [`ProgrammingSandboxLab.tsx`](frontend/src/components/elearning/ProgrammingSandboxLab.tsx): editor split-pane ala W3Schools Tryit dengan tab `html`/`css`/`js`, toggle Bootstrap 5 (`cdn.jsdelivr.net`), live preview `<iframe sandbox="allow-scripts">`, dan konsol `postMessage`.
  4. [`DesignWorkspaceLab.tsx`](frontend/src/components/elearning/DesignWorkspaceLab.tsx): studio desain 3 panel dengan kanvas Low-Fi Wireframe, brief & rubrik, pilihan `selected_tool` (`figma` / `canva`), input URL desain `https://`, serta upload gambar ekspor karya ke `/api/elearning/materi/{id}/lampiran`.

---

## 6. Tahapan Eksekusi & Status Verifikasi (per 2026-12-07)

| Fase | Ruang Lingkup | Status |
|---|---|---|
| **Fase A — Backend Lengkap** | `MIGRATION_V4` ([`db.rs`](backend/src/db.rs)), `LearnerAuth` ([`auth.rs`](backend/src/auth.rs)), isolasi `visibility = 'elearning'` ([`admin.rs`](backend/src/admin.rs)), modul penuh [`elearning.rs`](backend/src/elearning.rs) (4 kelas, gate bukti like, auto-check engine, upload sertifikat manual) | **Selesai** + hardening `must-fix` & `should-fix` (`#1–#8`) |
| **Fase B — Frontend Core & Studio Admin** | `elearning-types.ts`, `elearning-api.ts` (+ `elearning-api.test.ts`), `/elearning`, `/elearning/materi/[id]`, `/elearning/sertifikat`, `/elearning/studio`, `AuthImage`, `VideoGatePanel`, `MateriWorkspace`, `LessonSubmissionPanel`, `LabHost` | **Selesai** + `must-fix`, `should-fix`, & `nice-to-have` (`#1–#7`) |
| **Fase C — 4 Studio Lab Interaktif** | [`elearning-lab-helpers.ts`](frontend/src/lib/elearning-lab-helpers.ts), `NetworkPacketLab`, `CinemaStudioLab`, `ProgrammingSandboxLab`, `DesignWorkspaceLab` murni CSS/SVG/Canvas + `lucide-react` | **Selesai** + `must-fix`, `should-fix`, & `nice-to-have` (`#1–#10`) |
| **Fase D — Site-Wide Integration & Release Readiness** | Navigasi `/elearning*` di `utility_links`/`primary_nav`/`footer_columns` ([`data.rs`](backend/src/data.rs)), `/api/health` cek SQLite (`503` saat rusak) & `logout` `LearnerAuth` + login throttle (`429`) + prune sesi ([`routes.rs`](backend/src/routes.rs), [`admin.rs`](backend/src/admin.rs)), paginasi `enrollments`/`sertifikat` ([`elearning.rs`](backend/src/elearning.rs)), proxy runtime [`route.ts`](frontend/src/app/api/[...path]/route.ts) + header keamanan [`next.config.ts`](frontend/next.config.ts), tombol Studio di [`/admin`](frontend/src/app/admin/page.tsx), `Keluar` + split fetch [`/elearning/studio`](frontend/src/app/elearning/studio/page.tsx), guard `notFound()` [`materi/[id]`](frontend/src/app/elearning/materi/[id]/page.tsx), dan build `--release` | **Selesai** (`must-fix #1–#4`, `should-fix #1–#4`, `nice-to-have #7`) |

### Hasil Pemeriksaan Terakhir yang Teramati (Fase D — 2026-12-07)

- **Backend Rust (`cargo clippy`, `cargo test`, `cargo build --release`):**
  - `cargo clippy --all-targets -- -D warnings`: lulus (`No issues found`).
  - `cargo test`: **43 passed, 0 failed** (`20.85s`), termasuk tes baru `pendaftar_can_logout_and_invalidate_session`, `login_throttles_after_ten_failed_attempts_and_resets_on_success`, regresi `/api/shell` (`/elearning`), serta paginasi `enrollments` & `sertifikat`.
  - `cargo build --release`: selesai (`1m 29s`), menghasilkan [`risti-definitive-backend`](backend/target/release/risti-definitive-backend) (`11,758,704` byte, SHA-256 `716c1507e5e10422c59f2174bd71cb82fdca786e78561b07088ec1e702ec239c`).
- **Frontend Next.js (`tsc`, `eslint`, `node:test`, `next build`):**
  - Self-check [`elearning-api.test.ts`](frontend/src/lib/elearning-api.test.ts) (`node --test`): **5/5 test lulus** (termasuk `logoutElearning` revoke server + clear storage, query paginasi `adminListEnrollments`/`adminListSertifikat`, dan `proxyApiRequest` dinamis dari `API_INTERNAL_URL` + `502` saat backend down).
  - `next typegen` + `tsc --noEmit`: lulus (`0` error); `npm run lint` (`eslint`): lulus; `npm run build` (Turbopack): lulus (`exit 0`, route `/api/[...path]` dan `/elearning/materi/[id]` berstatus `Dynamic`, [`routes-manifest.json`](frontend/.next/routes-manifest.json) memuat header keamanan tanpa rewrite `127.0.0.1:8080` yang dibekukan).
- **Smoke Live & REA CLI (`--release` + `next start` di port sementara):**
  - [verify_elearning_live.sh](file:///home/terio-op/.gemini/antigravity-cli/brain/65d5f3af-3399-4d3d-be58-12a8089d8152/scratch/verify_elearning_live.sh) terhadap binary `--release`: **17/17 check lulus** (`/api/health`, `/api/homepage`, `/api/news`, `/api/shell` memuat `/elearning`, `/api/elearning/kelas`, SSR `/` `/admin` `/elearning*`, security headers, `404` untuk `/elearning/materi/{abc,0,-1}`, serta proxy runtime `:13110/api/*` -> `:18110`).
  - REA CLI `audit-release-exposure`: binary `--release` (`ev_7df5e68289d9e36d1fd270bfa4eb0727cef9eb1b1f025e99e030f08ce7c0c8de`, `exposed: 0`), `frontend/.next/static` (`ev_65085a1c1cd508220f7731b25dcf18babfa30b9ba2ad26972df77ff96025b742`, `exposed: 0`), dan skrip smoke (`exposed: 0`).
  - REA CLI `inspect-binary-hardening` (`ev_3f61d44b1e25dfde4e7625941ae5b6bab54d376f76c3406330ed32790762c7f9`): ELF `x86_64` `pie`, `nx`, `relro` (`BIND_NOW`), `stack_protector`, `fortify` **enabled**; `rpath`/`runpath` **disabled**; `stripped` **disabled** (`SHT_SYMTAB` ada).
- **Status Deploy & Batasan Terbuka:**
  - [`risti.db`](backend/data/risti.db) (`212,992` byte, Schema `v2`, SHA-256 `07aac90ec540fc933ee87f45f3713eb64edfc8cdb2c90ddf5a52d9904d2d8b93`) sengaja tidak diubah dan port produksi `8080`/`3005` tetap berhenti; migrasi DB aktif (`MIGRATION_V3` + `MIGRATION_V4`) serta menjalankan service produksi perlu dijalankan eksplisit saat deploy.
  - Interaksi GUI browser nyata (hydration client, stream webcam live, drag/scroll sentuh kanvas mobile, embed eksternal Instagram/TikTok/Figma/Canva, serta Bootstrap CDN offline pada iframe sandbox) dan strip simbol binary release (`strip` jika diinginkan) belum diuji/diterapkan pada tahap ini.
