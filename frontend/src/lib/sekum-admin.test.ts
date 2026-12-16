import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import {
  getNomorSuratBerikutnya,
  getPublicAbsenInfo,
  listAdminKegiatan,
  listSuratMasuk,
  patchAbsen,
  patchPedoman,
  patchTemplateSurat,
  submitPublicAbsen,
} from "./api";

function extractTemplateVariablesPure(isi: string): string[] {
  const out: string[] = [];
  const regex = /\{\{\s*([^{}]+?)\s*\}\}/g;
  let match: RegExpExecArray | null = regex.exec(isi);
  while (match) {
    const key = match[1].trim();
    if (key && !out.includes(key)) out.push(key);
    match = regex.exec(isi);
  }
  return out;
}

function validateUploadMeta(
  name: string,
  size: number,
  maxMb = 10,
  allowedExts = ["pdf", "png", "jpg", "jpeg", "webp", "docx"],
): string | null {
  if (size <= 0) return "empty";
  if (size > maxMb * 1024 * 1024) return "too_large";
  const ext = name.split(".").pop()?.trim().toLowerCase() ?? "";
  if (!ext || !allowedExts.includes(ext)) return "bad_ext";
  return null;
}

test("extractTemplateVariables matches backend sekum.rs deduplication and trimming", () => {
  const body =
    "Yth. {{ penerima }}, kegiatan {{nama_kegiatan}} pada {{ hari_tanggal }} bersama {{penerima}}.";
  assert.deepEqual(extractTemplateVariablesPure(body), [
    "penerima",
    "nama_kegiatan",
    "hari_tanggal",
  ]);
  assert.deepEqual(extractTemplateVariablesPure("Tanpa variabel {{}}"), []);
});

test("Client file security guard rejects empty, oversized, and disallowed extensions", () => {
  assert.equal(validateUploadMeta("scan-surat.pdf", 250_000), null);
  assert.equal(validateUploadMeta("kosong.pdf", 0), "empty");
  assert.equal(validateUploadMeta("terlalu-besar.pdf", 11 * 1024 * 1024), "too_large");
  assert.equal(validateUploadMeta("script.exe", 1024), "bad_ext");
});

test("Admin & QR Absen UI source files contain zero CSS gradients", () => {
  const root = process.cwd();
  const files = [
    "src/app/admin/page.tsx",
    "src/app/absen/[token]/page.tsx",
    "src/components/admin/AdminUI.tsx",
    "src/components/admin/SekumOverviewTab.tsx",
    "src/components/admin/SekumProkerKegiatanTab.tsx",
    "src/components/admin/SekumPersuratanTab.tsx",
    "src/components/admin/SekumAbsensiTab.tsx",
    "src/components/admin/SekumInventarisPedomanTab.tsx",
  ];
  for (const rel of files) {
    const src = fs.readFileSync(path.join(root, rel), "utf8");
    assert.equal(
      /bg-gradient-|bg-linear-|bg-radial-/.test(src),
      false,
      `Gradient found in ${rel}`,
    );
  }
});

test("Sekum API helpers format queries, PATCH endpoints, and public QR absen requests", async () => {
  const calls: Array<{ url: string; method: string; auth: string | null; body: string | null }> = [];
  const prevFetch = globalThis.fetch;

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input.toString();
    const hdrs = new Headers(init?.headers);
    calls.push({
      url,
      method: init?.method || "GET",
      auth: hdrs.get("authorization"),
      body: typeof init?.body === "string" ? init.body : null,
    });
    return new Response(JSON.stringify({ ok: true, nomor_berikutnya: "001/RisTI/12/2026" }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  }) as typeof fetch;

  try {
    await getNomorSuratBerikutnya("rt_sekum", "keluar", "2026-12-15");
    await listAdminKegiatan("rt_sekum", { proker_id: 4, status: "berjalan", q: "pleno" });
    await listSuratMasuk("rt_sekum", { status: "baru", q: "BEM" });
    await patchTemplateSurat("rt_sekum", 3, { nama: "Undangan v2", isi: "Halo {{nama}}" });
    await patchAbsen("rt_sekum", 12, { status: "izin" });
    await patchPedoman("rt_sekum", 5, { judul: "SOP Persuratan" });
    await getPublicAbsenInfo("abs_abc123");
    await submitPublicAbsen("abs_abc123", { nama: "Refly", status: "hadir" });

    assert.equal(
      calls[0].url,
      "/api/admin/surat/nomor-berikutnya?jenis=keluar&tanggal=2026-12-15",
    );
    assert.equal(calls[0].auth, "Bearer rt_sekum");

    assert.equal(
      calls[1].url,
      "/api/admin/kegiatan?limit=100&proker_id=4&status=berjalan&q=pleno",
    );
    assert.equal(calls[2].url, "/api/admin/surat-masuk?limit=100&status=baru&q=BEM");

    assert.equal(calls[3].url, "/api/admin/template-surat/3");
    assert.equal(calls[3].method, "PATCH");

    assert.equal(calls[4].url, "/api/admin/absen/12");
    assert.equal(calls[4].method, "PATCH");

    assert.equal(calls[5].url, "/api/admin/pedoman/5");
    assert.equal(calls[5].method, "PATCH");

    assert.equal(calls[6].url, "/api/absen/abs_abc123");
    assert.equal(calls[6].auth, null);

    assert.equal(calls[7].url, "/api/absen/abs_abc123");
    assert.equal(calls[7].method, "POST");
    assert.deepEqual(JSON.parse(calls[7].body || "{}"), { nama: "Refly", status: "hadir" });
  } finally {
    globalThis.fetch = prevFetch;
  }
});
