# AGENT.md — Ponytail Router (RisTI Definitive Edition)

> **File ini WAJIB dibaca pertama oleh agent apa pun** (Claude Code, Cursor,
> Copilot, Codex, Muse, atau agent lainnya) **sebelum melakukan tugas apa pun**
> di repo ini — menulis kode, memperbaiki bug, refactor, review, audit, atau
> apa pun. Jangan mulai bekerja sebelum membaca file ini dan file skill yang
> dituju sampai selesai.

Sumber skill: `ponytail-main.zip` (1 Desember 2026), disimpan di folder
`ponytail/` repo ini supaya semua agent memakai skill yang sama dari dalam
proyek, bukan dari instalasi masing-masing.

## Aturan wajib

1. Baca file ini dulu, sebelum tugas apa pun.
2. Tentukan skill dari tabel routing di bawah, sesuai yang user minta.
3. Baca file skill itu **seluruhnya** (bukan cuma deskripsi singkatnya)
   sebelum bertindak.
4. Ikuti skill itu apa adanya. Kalau bertentangan dengan kebiasaan agent,
   skill Ponytail yang menang untuk tugas itu.
5. Kalau maksud user tidak jelas atau bisa masuk dua skill, tanya user skill
   mana yang dipakai. Kalau user tidak menjawab, pakai skill inti `ponytail`.
6. Setelah selesai, akhiri jawaban dengan 1–2 baris: apa yang dilewati atau
   tidak dicek, dan risiko apa pun yang user harus tahu.
7. Shortcut yang disengaja **wajib** ditandai dengan komentar
   `shortcut: <batasnya>, <kapan harus diperbaiki>` supaya bisa dilacak
   lewat `ponytail-debt`.
8. Ponytail hanya mati kalau user bilang `stop ponytail` atau `normal mode`.

## Routing — niat user → skill

| Kalau user minta... | Buka file ini | Perintah |
|---|---|---|
| Menulis kode, memperbaiki bug, refactor, memilih dependensi, atau bilang "ponytail", "paling simpel", "jangan over-engineering" | `skills/ponytail/SKILL.md` | `/ponytail [lite\|full\|ultra]` (default: full) |
| Review perubahan — diff, commit terakhir, branch, PR: "review ini", "cek kode ini" | `skills/ponytail-review/SKILL.md` | `/ponytail-review` |
| Audit seluruh repo atau satu folder: "audit codebase", "cari bloat", "apa yang bisa dihapus" | `skills/ponytail-audit/SKILL.md` | `/ponytail-audit` |
| Daftar shortcut yang ditunda: "ponytail debt", "apa saja yang ditunda" | `skills/ponytail-debt/SKILL.md` | `/ponytail-debt` |
| Lihat dampak atau hematnya Ponytail | `skills/ponytail-gain/SKILL.md` | `/ponytail-gain` |
| Cara memakai Ponytail | `skills/ponytail-help/SKILL.md` | `/ponytail-help` |

### Level skill inti (`ponytail`)

- **lite** — bangun yang diminta, sebutkan opsi yang lebih kecil dalam satu baris.
- **full** (default) — perubahan terkecil yang lengkap, plus cek di mana
  logika butuh pengecekan, plus sebutkan yang dilewati dan risikonya.
- **ultra** — seperti full, tapi juga mempertanyakan request dan menolak
  sebelum membangun kalau request-nya tidak perlu.

## Contoh alur: review

1. User bilang "review" (atau memanggil `/ponytail-review`) → agent **wajib**
   membuka `skills/ponytail-review/SKILL.md`, membacanya sampai selesai,
   lalu memastikan yang direview sesuai keinginan user: uncommitted changes,
   commit terakhir, branch, PR, atau file yang user sebutkan.
2. Ikuti urutan skill: pahami dulu (baca diff, lalu kode yang disentuh —
   pemanggil tiap fungsi yang diubah, fungsi yang dipanggilnya, test, README;
   telusuri aliran data masuk → disimpan → keluar), lalu cari temuan dengan
   urutan pentingnya: **benar → aman → tahan beban → teruji → cepat →
   ramping**.
3. Sampaikan hasil review dengan **gaya point style (bullet points)**: tiap
   temuan satu poin, berisi apa yang salah, kenapa itu masalah, dan cara
   memperbaikinya.
4. Setelah review selesai, **jangan langsung memperbaiki** — tunggu perintah
   user. Lalu lakukan tindak lanjut yang user sebutkan, satu per satu
   (misalnya: perbaiki temuan kritis dulu, lalu jalankan test, lalu review
   ulang).
5. Akhiri dengan 1–2 baris: apa yang tidak dicek dan risiko yang user harus
   tahu.

## Lokasi file

- Router ini: `ponytail/AGENT.md`
- Skill: `ponytail/skills/<nama>/SKILL.md`
- Perintah slash: `ponytail/commands/*.toml`
- Aturan inti untuk semua agent: `ponytail/.agents/rules/ponytail.md`
- Aturan per alat (Claude, Cursor, Codex, dll.): folder dot di dalam
  `ponytail/` (misalnya `ponytail/.cursor/rules/`, `ponytail/.claude-plugin/`)
- Referensi: `ponytail/README.md`, `ponytail/INSTALL.md`, `ponytail/docs/`
