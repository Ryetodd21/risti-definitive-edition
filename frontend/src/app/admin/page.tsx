"use client";

import Link from "next/link";
import { useMemo, useState } from "react";

type Role = "admin" | "sekum" | "bendum" | "ketua" | "anggota";
type Session = { token: string; user: { id: number; name: string; email: string; role: Role; active: boolean } };
type ApiResult = { status: number; body: string; contentType: string };
type Operation = {
  title: string;
  method?: string;
  path: string;
  body?: string;
  finance?: boolean;
  admin?: boolean;
  write?: boolean;
  download?: boolean;
};
type Module = { name: string; finance?: boolean; admin?: boolean; operations: Operation[] };

const modules: Module[] = [
  { name: "Ringkasan", operations: [
    { title: "Profil login", path: "/auth/me" },
    { title: "Dashboard", path: "/dashboard" },
    { title: "Kalender bulan ini", path: `/dashboard/kalender?bulan=${new Date().toISOString().slice(0, 7)}` },
    { title: "Jadwal", path: "/jadwal" },
    { title: "Program kerja", path: "/proker" },
    { title: "Kegiatan", path: "/kegiatan" },
  ] },
  { name: "Surat & template", operations: [
    { title: "Surat masuk", path: "/surat-masuk" },
    { title: "Tambah surat masuk", method: "POST", path: "/surat-masuk", write: true, body: '{\n  "tanggal_terima": "2026-12-07",\n  "tanggal_surat": "2026-12-07",\n  "pengirim": "Pengirim contoh",\n  "perihal": "Uji fungsi",\n  "klasifikasi": "umum",\n  "isi": "Surat untuk pengujian",\n  "status": "baru"\n}' },
    { title: "Surat keluar", path: "/surat-keluar" },
    { title: "Nomor surat berikutnya", path: "/surat/nomor-berikutnya?jenis=keluar&tanggal=2026-12-07" },
    { title: "Template surat", path: "/template-surat" },
  ] },
  { name: "Absensi & QR", operations: [
    { title: "Daftar kegiatan untuk ID", path: "/kegiatan" },
    { title: "Rekap absensi (ganti {id})", path: "/kegiatan/{id}/absen/rekap" },
    { title: "QR aktif (ganti {id})", path: "/kegiatan/{id}/absen/qr" },
    { title: "Buat QR (ganti {id})", method: "POST", path: "/kegiatan/{id}/absen/qr", write: true, body: '{\n  "tutup_setelah_jam": 2,\n  "regenerate": false\n}' },
    { title: "Unduh QR SVG (ganti {id})", path: "/kegiatan/{id}/absen/qr.svg", download: true },
  ] },
  { name: "Inventaris & pedoman", operations: [
    { title: "Inventaris", path: "/inventaris" },
    { title: "Tambah inventaris", method: "POST", path: "/inventaris", write: true, body: '{\n  "kode": "TEST-001",\n  "nama": "Barang uji",\n  "kategori": "peralatan",\n  "jumlah": 1,\n  "kondisi": "baik",\n  "lokasi": "Sekretariat",\n  "tanggal_perolehan": "2026-12-07",\n  "sumber_dana": "uji"\n}' },
    { title: "Pedoman", path: "/pedoman" },
  ] },
  { name: "Kas & RAB", finance: true, operations: [
    { title: "Saldo kas", path: "/kas/saldo", finance: true },
    { title: "Transaksi kas", path: "/kas", finance: true },
    { title: "Tambah transaksi kas", method: "POST", path: "/kas", finance: true, write: true, body: '{\n  "tanggal": "2026-12-07",\n  "jenis": "masuk",\n  "jumlah": 1000,\n  "kategori": "uji",\n  "keterangan": "Transaksi uji fungsi"\n}' },
    { title: "RAB per proker (ganti {id})", path: "/proker/{id}/rab", finance: true },
    { title: "Buat RAB (ganti {id})", method: "POST", path: "/proker/{id}/rab", finance: true, write: true, body: '{\n  "judul": "RAB uji fungsi",\n  "catatan": "Data uji"\n}' },
  ] },
  { name: "OFA", finance: true, operations: [
    { title: "Rekap OFA", path: "/ofa/rekap", finance: true },
    { title: "Pemasukan OFA", path: "/ofa/pemasukan", finance: true },
    { title: "Tambah pemasukan OFA", method: "POST", path: "/ofa/pemasukan", finance: true, write: true, body: '{\n  "tanggal": "2026-12-07",\n  "sumber": "Uji fungsi",\n  "jumlah": 1000,\n  "keterangan": "Data uji"\n}' },
    { title: "Pembagian OFA", path: "/ofa/pembagian", finance: true },
    { title: "Preset aturan OFA", path: "/ofa/aturan", finance: true },
  ] },
  { name: "SPJ & laporan", finance: true, operations: [
    { title: "Daftar SPJ", path: "/spj", finance: true },
    { title: "Laporan bendahara", path: "/laporan/bendahara", finance: true },
    { title: "Laporan CSV", path: "/laporan/bendahara?format=csv", finance: true, download: true },
  ] },
  { name: "Akun & pengaturan", admin: true, operations: [
    { title: "Daftar pengguna", path: "/users", admin: true },
    { title: "Daftar inquiry", path: "/inquiries", admin: true },
  ] },
];

async function callApi(path: string, method: string, token: string, body?: string): Promise<ApiResult> {
  const response = await fetch(`/api/admin${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
    },
    ...(body === undefined ? {} : { body }),
    cache: "no-store",
  });
  const contentType = response.headers.get("content-type") || "";
  const text = await response.text();
  if (response.status === 401) window.dispatchEvent(new Event("admin-session-expired"));
  return { status: response.status, contentType, body: text };
}

export default function AdminPage() {
  const [session, setSession] = useState<Session | null>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState("Ringkasan");
  const [result, setResult] = useState<ApiResult | null>(null);
  const [operation, setOperation] = useState<Operation | null>(null);
  const [path, setPath] = useState("");
  const [jsonBody, setJsonBody] = useState("");
  const [rawMode, setRawMode] = useState(false);

  const availableModules = useMemo(() => modules.filter((module) =>
    (!module.finance || ["admin", "bendum", "ketua"].includes(session?.user.role || "")) &&
    (!module.admin || session?.user.role === "admin")), [session]);

  async function login(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/admin/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
        cache: "no-store",
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || `Login gagal (${response.status})`);
      setSession({ token: payload.token, user: payload.user });
      setPassword("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Login gagal");
    } finally {
      setBusy(false);
    }
  }

  async function run(operationToRun: Operation, customPath = operationToRun.path, customBody = operationToRun.body) {
    if (!session) return;
    setBusy(true);
    setError("");
    setOperation(operationToRun);
    setPath(customPath);
    setJsonBody(customBody || "");
    try {
      const response = await callApi(customPath, operationToRun.method || "GET", session.token, customBody);
      setResult(response);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Permintaan gagal");
    } finally {
      setBusy(false);
    }
  }

  async function runCustom(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!session || !operation) return;
    const body = jsonBody;
    if (operation.write && body.trim()) {
      try { JSON.parse(body); } catch { setError("Body harus JSON yang valid."); return; }
    }
    await run({ ...operation, method: operation.method || "GET" }, path, body || undefined);
  }

  async function logout() {
    if (session) {
      try { await callApi("/auth/logout", "POST", session.token); } catch { /* local logout still clears the token */ }
    }
    setSession(null);
    setResult(null);
    setOperation(null);
  }

  if (!session) return (
    <main id="main-content" className="min-h-screen bg-[var(--saic-paper)] px-5 py-16">
      <section className="mx-auto max-w-lg border-2 border-black bg-white p-8 shadow-[8px_8px_0_#00A1CA]">
        <p className="eyebrow-bar text-[var(--saic-cyan)]">RisTI · Functional test</p>
        <h1 className="mt-4 font-display text-4xl font-extrabold uppercase">Admin console</h1>
        <p className="mt-3 text-sm text-[var(--saic-slate)]">Login untuk menguji endpoint Sekum dan Bendum. Token hanya disimpan selama halaman ini terbuka.</p>
        <form className="mt-8 grid gap-4" onSubmit={login}>
          <label className="grid gap-1 text-sm font-bold">Email<input required type="email" autoComplete="username" value={email} onChange={(event) => setEmail(event.target.value)} className="border border-black/30 px-3 py-2 font-normal" /></label>
          <label className="grid gap-1 text-sm font-bold">Password<input required type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} className="border border-black/30 px-3 py-2 font-normal" /></label>
          {error && <p role="alert" className="text-sm font-bold text-[var(--saic-vermilion)]">{error}</p>}
          <button disabled={busy} className="border-2 border-black bg-[var(--saic-yellow)] px-4 py-3 text-sm font-extrabold uppercase disabled:opacity-50">{busy ? "Memproses…" : "Login"}</button>
        </form>
        <Link href="/" className="mt-6 inline-block text-sm underline">Kembali ke website</Link>
      </section>
    </main>
  );

  const currentModule = availableModules.find((module) => module.name === selected) || availableModules[0];
  const visibleOperations = currentModule?.operations.filter((item) =>
    (!item.finance || ["admin", "bendum", "ketua"].includes(session.user.role)) &&
    (!item.admin || session.user.role === "admin")) || [];
  const output = result ? (() => {
    try { return JSON.stringify(JSON.parse(result.body), null, 2); } catch { return result.body; }
  })() : "Belum ada hasil. Pilih operasi untuk memanggil backend.";

  return (
    <main id="main-content" className="min-h-screen bg-[var(--saic-paper)]">
      <header className="border-b-2 border-black bg-white px-5 py-5 sm:px-8">
        <div className="mx-auto flex max-w-[1500px] flex-wrap items-center justify-between gap-4">
          <div><p className="eyebrow-bar text-[var(--saic-cyan)]">RisTI · Functional test</p><h1 className="mt-2 font-display text-3xl font-extrabold uppercase">Admin console</h1></div>
          <div className="flex flex-wrap items-center gap-4 text-sm">
            {session.user.role === "admin" && (
              <Link
                href="/elearning/studio"
                className="border-2 border-black bg-[var(--saic-yellow)] px-4 py-2 font-bold uppercase hover:bg-black hover:text-white"
              >
                Studio E-Learning
              </Link>
            )}
            <span><b>{session.user.name}</b> · {session.user.role}</span>
            <button onClick={logout} className="border-2 border-black px-4 py-2 font-bold uppercase">Keluar</button>
          </div>
        </div>
      </header>
      <div className="mx-auto grid max-w-[1500px] gap-6 px-5 py-6 lg:grid-cols-[240px_minmax(300px,1fr)_minmax(320px,1fr)] sm:px-8">
        <nav aria-label="Modul admin" className="flex gap-2 overflow-auto lg:flex-col">
          {availableModules.map((module) => <button key={module.name} onClick={() => { setSelected(module.name); setOperation(null); }} aria-current={selected === module.name ? "page" : undefined} className={`shrink-0 border-2 border-black px-3 py-2 text-left text-sm font-bold uppercase ${selected === module.name ? "bg-[var(--saic-yellow)]" : "bg-white"}`}>{module.name}</button>)}
        </nav>
        <section className="min-w-0 border-2 border-black bg-white p-5">
          <p className="eyebrow-bar text-[var(--saic-cyan)]">Modul</p><h2 className="mt-2 font-display text-2xl font-extrabold uppercase">{currentModule?.name}</h2>
          <div className="mt-5 grid gap-2 sm:grid-cols-2">
            {visibleOperations.map((item) => <button key={`${item.method || "GET"}-${item.path}-${item.title}`} disabled={busy} onClick={() => { setRawMode(false); void run(item); }} className="border border-black/30 px-3 py-3 text-left text-sm font-semibold hover:bg-[var(--saic-muted)] disabled:opacity-50"><span className="mr-2 inline-block min-w-12 text-xs font-extrabold text-[var(--saic-cyan)]">{item.method || "GET"}</span>{item.title}</button>)}
          </div>
          <p className="mt-5 border-t border-black/15 pt-4 text-xs leading-relaxed text-[var(--saic-slate)]">Placeholder <code>{"{id}"}</code> harus diganti dengan ID dari hasil API. Mutasi mengubah database aktif, jadi uji dengan database lokal/sekali pakai.</p>
          <button onClick={() => { setRawMode(true); setOperation({ title: "Request manual", method: "GET", path: "/dashboard" }); setPath("/dashboard"); setJsonBody(""); }} className="mt-3 text-sm font-bold underline">Request manual</button>
        </section>
        <section className="min-w-0 border-2 border-black bg-white p-5">
          <p className="eyebrow-bar text-[var(--saic-cyan)]">Request & respons</p><h2 className="mt-2 font-display text-2xl font-extrabold uppercase">{operation?.title || "Pilih operasi"}</h2>
          {(operation || rawMode) && <form className="mt-5 grid gap-3" onSubmit={runCustom}>
            <label className="grid gap-1 text-xs font-bold uppercase">Method<select value={operation?.method || "GET"} onChange={(event) => setOperation((old) => old ? { ...old, method: event.target.value, write: event.target.value !== "GET" } : old)} className="border border-black/30 px-3 py-2 text-sm font-normal"><option>GET</option><option>POST</option><option>PATCH</option><option>DELETE</option></select></label>
            <label className="grid gap-1 text-xs font-bold uppercase">Path<input required value={path} onChange={(event) => setPath(event.target.value)} className="border border-black/30 px-3 py-2 font-mono text-sm font-normal" /><span className="normal-case font-normal">Prefix tetap: <code>/api/admin</code></span></label>
            {(operation?.write || ["POST", "PATCH", "PUT"].includes(operation?.method || "")) && <label className="grid gap-1 text-xs font-bold uppercase">JSON body<textarea rows={10} value={jsonBody} onChange={(event) => setJsonBody(event.target.value)} spellCheck={false} className="border border-black/30 px-3 py-2 font-mono text-xs font-normal" /></label>}
            <button disabled={busy} className="border-2 border-black bg-[var(--saic-cyan)] px-4 py-3 text-sm font-extrabold uppercase text-white disabled:opacity-50">{busy ? "Memproses…" : "Kirim request"}</button>
          </form>}
          {error && <p role="alert" className="mt-4 text-sm font-bold text-[var(--saic-vermilion)]">{error}</p>}
          <div className="mt-5 flex flex-wrap items-center gap-3 border-t border-black/15 pt-4 text-sm"><b>HTTP {result?.status ?? "—"}</b>{result?.contentType && <span className="text-xs text-[var(--saic-slate)]">{result.contentType}</span>}{result?.status === 401 && <span className="font-bold text-[var(--saic-vermilion)]">Sesi berakhir, silakan login ulang.</span>}</div>
          <pre className="mt-3 max-h-[50vh] overflow-auto border border-black/20 bg-[var(--saic-paper)] p-3 text-xs leading-relaxed whitespace-pre-wrap break-all">{output}</pre>
          {result && result.contentType.includes("image/svg+xml") && <iframe title="Pratinjau QR absen" srcDoc={result.body} className="mt-3 h-72 w-full border border-black/20" />}
        </section>
      </div>
    </main>
  );
}
