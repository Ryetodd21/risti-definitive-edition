"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import {
  Award,
  BookOpen,
  Camera,
  CheckCircle2,
  Code2,
  Lock,
  LogOut,
  Network,
  Palette,
  Settings,
  Unlock,
} from "lucide-react";
import type { LearnerMePayload, LearnerMateriSummary } from "@/lib/elearning-types";
import type { KelasItem, LabType } from "@/lib/elearning-types";
import {
  enrollKelas,
  getLearnerMe,
  listLearnerMateri,
  listPublicKelas,
  loadElearningSession,
  loginElearning,
  logoutElearning,
  saveElearningSession,
  useElearningSession,
} from "@/lib/elearning-api";

function KelasIcon({ type }: { type: LabType }) {
  if (type === "network") return <Network className="h-6 w-6" />;
  if (type === "cinema") return <Camera className="h-6 w-6" />;
  if (type === "programming") return <Code2 className="h-6 w-6" />;
  return <Palette className="h-6 w-6" />;
}

export default function ElearningHomePage() {
  const session = useElearningSession();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [authBusy, setAuthBusy] = useState(false);
  const [error, setError] = useState("");

  const [publicKelas, setPublicKelas] = useState<KelasItem[]>([]);
  const [selectedKelasId, setSelectedKelasId] = useState<number | undefined>(undefined);
  const [me, setMe] = useState<LearnerMePayload | null>(null);
  const [materiList, setMateriList] = useState<LearnerMateriSummary[]>([]);
  const [confirmKelas, setConfirmKelas] = useState<KelasItem | null>(null);
  const [enrolling, setEnrolling] = useState(false);
  const [refreshTick, setRefreshTick] = useState(0);
  const isAdmin = session?.user.role === "admin";

  useEffect(() => {
    let active = true;
    listPublicKelas()
      .then((rows) => {
        if (active) setPublicKelas(rows);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!session) return;
    let active = true;
    const adminMode = session.user.role === "admin";
    const rawQuery = new URLSearchParams(window.location.search).get("kelas_id");
    const parsedQuery = rawQuery ? Number(rawQuery) : NaN;
    const targetKelasId = adminMode
      ? (selectedKelasId ?? (Number.isInteger(parsedQuery) && parsedQuery > 0 ? parsedQuery : undefined))
      : undefined;
    getLearnerMe(session.token, targetKelasId)
      .then(async (payload) => {
        if (!active) return;
        setMe(payload);
        if (adminMode) {
          const rows = await listLearnerMateri(session.token, targetKelasId);
          if (active) setMateriList(rows);
        } else if (payload.kelas) {
          const rows = await listLearnerMateri(session.token);
          if (active) setMateriList(rows);
        } else {
          setMateriList([]);
        }
      })
      .catch((cause) => {
        if (!active) return;
        if (cause?.status === 401) {
          saveElearningSession(null);
          setMe(null);
          setError("Sesi login Anda berakhir, silakan masuk kembali.");
        } else {
          setError(cause instanceof Error ? cause.message : "Gagal memuat data e-learning.");
        }
      });
    return () => {
      active = false;
    };
  }, [session, refreshTick, selectedKelasId]);

  async function handleLogin(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setAuthBusy(true);
    setError("");
    try {
      await loginElearning(email, password);
      setPassword("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Login gagal.");
    } finally {
      setAuthBusy(false);
    }
  }

  function handleLogout() {
    void logoutElearning(loadElearningSession()?.token);
    setMe(null);
    setMateriList([]);
  }

  async function handleConfirmEnroll() {
    if (!session || !confirmKelas) return;
    setEnrolling(true);
    setError("");
    try {
      await enrollKelas(session.token, confirmKelas.id);
      setConfirmKelas(null);
      setRefreshTick((t) => t + 1);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Gagal mendaftar kelas.");
    } finally {
      setEnrolling(false);
    }
  }

  return (
    <main id="main-content" className="min-h-screen bg-[var(--saic-paper)] px-5 py-10 sm:px-8">
      <div className="mx-auto max-w-[1280px] space-y-8">
        <header className="flex flex-wrap items-center justify-between gap-4 border-b-2 border-black bg-white p-6">
          <div>
            <p className="eyebrow-bar text-[var(--saic-cyan)]">RisTI · E-Learning Interaktif</p>
            <h1 className="mt-2 font-display text-3xl font-extrabold uppercase sm:text-4xl">
              Portal Pembelajaran & Lab RisTI
            </h1>
            <p className="mt-1 text-sm text-[var(--saic-slate)]">
              Setiap peserta hanya dapat memilih <strong>1 kelas</strong>, menonton materi Instagram/TikTok, mengunggah bukti like, lalu mengerjakan lab interaktif & form evaluasi.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Link href="/" className="border-2 border-black bg-white px-4 py-2 text-xs font-extrabold uppercase hover:bg-[var(--saic-muted)]">
              Beranda
            </Link>
            <Link href="/elearning/sertifikat" className="inline-flex items-center gap-1.5 border-2 border-black bg-[var(--saic-yellow)] px-4 py-2 text-xs font-extrabold uppercase hover:bg-black hover:text-white">
              <Award className="h-4 w-4" /> E-Sertifikat
            </Link>
            {session?.user.role === "admin" && (
              <Link href="/elearning/studio" className="inline-flex items-center gap-1.5 border-2 border-black bg-[var(--saic-cyan)] px-4 py-2 text-xs font-extrabold uppercase text-white hover:bg-black">
                <Settings className="h-4 w-4" /> Studio Admin
              </Link>
            )}
            {session && (
              <button
                type="button"
                onClick={handleLogout}
                className="inline-flex items-center gap-1.5 border-2 border-black px-3 py-2 text-xs font-extrabold uppercase hover:bg-black hover:text-white"
              >
                <LogOut className="h-4 w-4" /> Keluar ({session.user.name})
              </button>
            )}
          </div>
        </header>

        {error && (
          <div role="alert" className="border-2 border-[var(--saic-vermilion)] bg-[#FEF2F2] p-4 text-sm font-bold text-[var(--saic-vermilion)]">
            {error}
          </div>
        )}

        {!session ? (
          <div className="grid gap-8 lg:grid-cols-[440px_1fr]">
            <section className="border-2 border-black bg-white p-6 shadow-[8px_8px_0_#00A1CA]">
              <p className="eyebrow-bar text-[var(--saic-cyan)]">Masuk Akun RisTI</p>
              <h2 className="mt-2 font-display text-2xl font-extrabold uppercase">Login Peserta / Admin</h2>
              <p className="mt-2 text-xs text-[var(--saic-slate)]">
                Gunakan akun terdaftar (pendaftar, anggota, atau admin) untuk memilih kelas dan membuka materi.
              </p>
              <form onSubmit={handleLogin} className="mt-5 grid gap-4">
                <label className="grid gap-1 text-xs font-bold uppercase">
                  Email
                  <input
                    required
                    type="email"
                    autoComplete="username"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="border border-black/30 px-3 py-2 text-sm font-normal"
                  />
                </label>
                <label className="grid gap-1 text-xs font-bold uppercase">
                  Password
                  <input
                    required
                    type="password"
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="border border-black/30 px-3 py-2 text-sm font-normal"
                  />
                </label>
                <button
                  disabled={authBusy}
                  className="border-2 border-black bg-[var(--saic-yellow)] px-4 py-3 text-sm font-extrabold uppercase transition hover:bg-black hover:text-white disabled:opacity-50"
                >
                  {authBusy ? "Memproses…" : "Masuk E-Learning"}
                </button>
              </form>
            </section>

            <section className="space-y-4">
              <h2 className="font-display text-2xl font-extrabold uppercase">4 Pilihan Kelas (Pilih 1 Saja)</h2>
              <div className="grid gap-4 sm:grid-cols-2">
                {publicKelas.map((k) => (
                  <article key={k.id} className="border-2 border-black bg-white p-5">
                    <div className="flex items-center justify-between">
                      <span className="inline-flex h-10 w-10 items-center justify-center border border-black bg-[var(--saic-yellow)]">
                        <KelasIcon type={k.lab_type} />
                      </span>
                      <span className="border border-black px-2 py-0.5 text-[11px] font-bold uppercase">
                        {k.materi_count} Materi
                      </span>
                    </div>
                    <h3 className="mt-3 font-display text-xl font-extrabold uppercase">{k.nama}</h3>
                    <p className="mt-1 text-xs leading-relaxed text-[var(--saic-slate)]">{k.deskripsi}</p>
                  </article>
                ))}
              </div>
            </section>
          </div>
        ) : !me ? (
          <div className="border-2 border-black bg-white p-8 text-sm font-semibold">Memuat profil belajar…</div>
        ) : !me.kelas && !isAdmin ? (
          <section className="space-y-6">
            <div className="border-2 border-black bg-[#FEF9C3] p-5">
              <h2 className="font-display text-2xl font-extrabold uppercase">
                Langkah Awal: Pilih 1 Kelas Anda
              </h2>
              <p className="mt-1 text-sm text-black/80">
                Setiap siswa <strong>hanya diperbolehkan memilih 1 kelas</strong>. Setelah dikunci, Anda tidak dapat berpindah kelas sendiri (reset hanya bisa dilakukan oleh admin).
              </p>
            </div>

            <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
              {publicKelas.map((k) => (
                <article key={k.id} className="flex flex-col justify-between border-2 border-black bg-white p-5">
                  <div>
                    <div className="flex items-center justify-between">
                      <span className="inline-flex h-11 w-11 items-center justify-center border-2 border-black bg-[var(--saic-yellow)]">
                        <KelasIcon type={k.lab_type} />
                      </span>
                      <span className="border border-black px-2 py-0.5 text-[11px] font-bold uppercase">
                        {k.materi_count} Materi
                      </span>
                    </div>
                    <h3 className="mt-4 font-display text-2xl font-extrabold uppercase">{k.nama}</h3>
                    <p className="mt-2 text-xs leading-relaxed text-[var(--saic-slate)]">{k.deskripsi}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setConfirmKelas(k)}
                    className="mt-5 w-full border-2 border-black bg-[var(--saic-cyan)] px-4 py-2.5 text-xs font-extrabold uppercase text-white transition hover:bg-black"
                  >
                    Pilih Kelas Ini
                  </button>
                </article>
              ))}
            </div>

            {confirmKelas && (
              <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
                <div className="w-full max-w-md border-2 border-black bg-white p-6 shadow-[8px_8px_0_#F7DC05]">
                  <h3 className="font-display text-2xl font-extrabold uppercase">Konfirmasi Kunci Kelas</h3>
                  <p className="mt-2 text-sm text-[var(--saic-slate)]">
                    Anda akan memilih kelas <strong>{confirmKelas.nama}</strong>. Pilihan ini langsung dikunci dan 3 kelas lainnya tidak akan bisa dipilih. Lanjutkan?
                  </p>
                  <div className="mt-5 flex justify-end gap-3">
                    <button
                      type="button"
                      onClick={() => setConfirmKelas(null)}
                      className="border-2 border-black px-4 py-2 text-xs font-extrabold uppercase"
                    >
                      Batal
                    </button>
                    <button
                      type="button"
                      disabled={enrolling}
                      onClick={handleConfirmEnroll}
                      className="border-2 border-black bg-[var(--saic-yellow)] px-4 py-2 text-xs font-extrabold uppercase disabled:opacity-50"
                    >
                      {enrolling ? "Menyimpan…" : "Ya, Kunci Kelas Ini"}
                    </button>
                  </div>
                </div>
              </div>
            )}
          </section>
        ) : (
          <section className="space-y-6">
            {isAdmin && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 border-2 border-black bg-[#EFF6FF] p-4">
                  <div>
                    <p className="text-xs font-extrabold uppercase text-[var(--saic-cyan)]">
                      Mode Admin · Semua E-Learning ({publicKelas.length} Kelas)
                    </p>
                    <p className="mt-1 text-xs text-[var(--saic-slate)]">
                      Seluruh kelas dan seluruh materi lintas kelas ditampilkan otomatis. Klik salah satu kelas jika ingin memfilter.
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedKelasId(undefined);
                        window.history.replaceState(null, "", "/elearning");
                      }}
                      className={`border-2 border-black px-3 py-1.5 text-xs font-extrabold uppercase ${
                        selectedKelasId === undefined
                          ? "bg-[var(--saic-yellow)]"
                          : "bg-white hover:bg-black hover:text-white"
                      }`}
                    >
                      Semua Kelas
                    </button>
                    {publicKelas.map((k) => {
                      const active = selectedKelasId === k.id;
                      return (
                        <button
                          key={k.id}
                          type="button"
                          onClick={() => {
                            const nextId = active ? undefined : k.id;
                            setSelectedKelasId(nextId);
                            window.history.replaceState(null, "", nextId ? `/elearning?kelas_id=${nextId}` : "/elearning");
                          }}
                          className={`inline-flex items-center gap-1.5 border-2 border-black px-3 py-1.5 text-xs font-extrabold uppercase ${
                            active
                              ? "bg-[var(--saic-yellow)]"
                              : "bg-white hover:bg-black hover:text-white"
                          }`}
                        >
                          <span>{k.nama}</span>
                          <span className="border border-black bg-white px-1 py-0.5 text-[10px] text-black">
                            {k.materi_count}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {publicKelas.length > 0 && (
                  <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                    {publicKelas.map((k) => {
                      const active = selectedKelasId === k.id;
                      return (
                        <article
                          key={k.id}
                          className={`flex flex-col justify-between border-2 border-black p-5 ${
                            active ? "bg-[#FEF9C3]" : "bg-white"
                          }`}
                        >
                          <div>
                            <div className="flex items-center justify-between">
                              <span className="inline-flex h-10 w-10 items-center justify-center border-2 border-black bg-[var(--saic-yellow)]">
                                <KelasIcon type={k.lab_type} />
                              </span>
                              <span className="border border-black bg-white px-2 py-0.5 text-[11px] font-bold uppercase">
                                {k.materi_count} Materi
                              </span>
                            </div>
                            <h3 className="mt-3 font-display text-xl font-extrabold uppercase">{k.nama}</h3>
                            <p className="mt-1 text-xs leading-relaxed text-[var(--saic-slate)]">{k.deskripsi}</p>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              const nextId = active ? undefined : k.id;
                              setSelectedKelasId(nextId);
                              window.history.replaceState(null, "", nextId ? `/elearning?kelas_id=${nextId}` : "/elearning");
                            }}
                            className={`mt-4 w-full border-2 border-black px-3 py-2 text-xs font-extrabold uppercase transition ${
                              active
                                ? "bg-black text-white"
                                : "bg-[var(--saic-cyan)] text-white hover:bg-black"
                            }`}
                          >
                            {active ? "Tampilkan Semua" : "Filter Kelas Ini"}
                          </button>
                        </article>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* Enrolled Class Summary */}
            {(!isAdmin || selectedKelasId !== undefined) && me.kelas ? (
              <div className="grid gap-4 border-2 border-black bg-white p-6 md:grid-cols-[1fr_auto] md:items-center">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="border border-black bg-[var(--saic-yellow)] px-2.5 py-0.5 text-[11px] font-extrabold uppercase">
                      {isAdmin ? "Mode Admin · Filter 1 Kelas" : "Kelas Terkunci · 1 Kelas Aktif"}
                    </span>
                    {!isAdmin && (
                      <span className="text-xs text-[var(--saic-slate)]">
                        Terdaftar: {me.enrolled_at ? new Date(me.enrolled_at * 1000).toLocaleDateString("id-ID") : "-"}
                      </span>
                    )}
                  </div>
                  <h2 className="mt-2 font-display text-3xl font-extrabold uppercase">{me.kelas.nama}</h2>
                  <p className="mt-1 text-sm text-[var(--saic-slate)]">{me.kelas.deskripsi}</p>
                </div>
                <div className="grid grid-cols-3 gap-3 text-center">
                  <div className="border border-black bg-[var(--saic-paper)] px-4 py-3">
                    <div className="font-mono text-2xl font-extrabold">{me.total_materi}</div>
                    <div className="text-[11px] font-bold uppercase text-[var(--saic-slate)]">Materi</div>
                  </div>
                  <div className="border border-black bg-[var(--saic-paper)] px-4 py-3">
                    <div className="font-mono text-2xl font-extrabold">{me.unlocked_count}</div>
                    <div className="text-[11px] font-bold uppercase text-[var(--saic-slate)]">Terbuka</div>
                  </div>
                  <div className="border border-black bg-[#DCFCE7] px-4 py-3">
                    <div className="font-mono text-2xl font-extrabold text-[#166534]">{me.lulus_count}</div>
                    <div className="text-[11px] font-bold uppercase text-[#166534]">Lulus</div>
                  </div>
                </div>
              </div>
            ) : (
              <div className="grid gap-4 border-2 border-black bg-white p-6 md:grid-cols-[1fr_auto] md:items-center">
                <div>
                  <span className="border border-black bg-[var(--saic-yellow)] px-2.5 py-0.5 text-[11px] font-extrabold uppercase">
                    Mode Admin · Semua Kelas Aktif
                  </span>
                  <h2 className="mt-2 font-display text-3xl font-extrabold uppercase">Semua Kelas E-Learning RisTI</h2>
                  <p className="mt-1 text-sm text-[var(--saic-slate)]">
                    Menampilkan seluruh materi dan tugas lintas kelas ({publicKelas.map((k) => k.nama).join(", ")}).
                  </p>
                </div>
                <div className="grid grid-cols-3 gap-3 text-center">
                  <div className="border border-black bg-[var(--saic-paper)] px-4 py-3">
                    <div className="font-mono text-2xl font-extrabold">{publicKelas.length}</div>
                    <div className="text-[11px] font-bold uppercase text-[var(--saic-slate)]">Kelas</div>
                  </div>
                  <div className="border border-black bg-[var(--saic-paper)] px-4 py-3">
                    <div className="font-mono text-2xl font-extrabold">{materiList.length}</div>
                    <div className="text-[11px] font-bold uppercase text-[var(--saic-slate)]">Total Materi</div>
                  </div>
                  <div className="border border-black bg-[#DCFCE7] px-4 py-3">
                    <div className="font-mono text-2xl font-extrabold text-[#166534]">
                      {materiList.filter((m) => m.submission_status === "lulus").length}
                    </div>
                    <div className="text-[11px] font-bold uppercase text-[#166534]">Lulus</div>
                  </div>
                </div>
              </div>
            )}

            {me.sertifikat && (
              <div className="flex flex-wrap items-center justify-between gap-4 border-2 border-black bg-[#DCFCE7] p-4">
                <div className="flex items-center gap-3">
                  <Award className="h-6 w-6 text-[#166534]" />
                  <div>
                    <p className="text-sm font-extrabold text-[#166534]">
                      E-Sertifikat Anda Sudah Diterbitkan ({me.sertifikat.kode})!
                    </p>
                    <p className="text-xs text-[#166534]/80">Buka halaman E-Sertifikat untuk mengunduh berkas resmi Anda.</p>
                  </div>
                </div>
                <Link
                  href="/elearning/sertifikat"
                  className="border-2 border-black bg-white px-4 py-2 text-xs font-extrabold uppercase hover:bg-black hover:text-white"
                >
                  Lihat & Unduh Sertifikat
                </Link>
              </div>
            )}

            {/* Lessons List */}
            <div className="space-y-4">
              <h3 className="font-display text-2xl font-extrabold uppercase">Daftar Materi & Praktikum</h3>
              {materiList.length === 0 ? (
                <div className="border-2 border-black bg-white p-8 text-center text-sm text-[var(--saic-slate)]">
                  Belum ada materi yang dipublikasikan untuk kelas ini. Silakan cek kembali atau hubungi admin.
                </div>
              ) : (
                <div className="grid gap-4">
                  {materiList.map((m) => (
                    <article key={m.id} className="flex flex-wrap items-center justify-between gap-4 border-2 border-black bg-white p-5">
                      <div className="min-w-0 flex-1 space-y-2">
                        <div className="flex flex-wrap items-center gap-2 text-[11px] font-extrabold uppercase">
                          {(m.kelas_nama || isAdmin) && (
                            <span className="border border-black bg-[var(--saic-cyan)] px-2 py-0.5 text-white">
                              {m.kelas_nama || publicKelas.find((k) => k.id === m.kelas_id)?.nama || `Kelas #${m.kelas_id}`}
                            </span>
                          )}
                          <span className="border border-black bg-black px-2 py-0.5 text-white">
                            Materi #{m.urutan}
                          </span>
                          <span className="border border-black bg-[var(--saic-muted)] px-2 py-0.5">
                            Video {m.platform}
                          </span>
                          <span className="border border-black bg-white px-2 py-0.5">
                            {m.mode_aktivitas === "form_only" ? "Hanya Form Pertanyaan" : "Lab Interaktif + Form"}
                          </span>
                          {m.gate_status === "unlocked" ? (
                            <span className="inline-flex items-center gap-1 border border-black bg-[#DCFCE7] px-2 py-0.5 text-[#166534]">
                              <Unlock className="h-3 w-3" /> Terbuka ({m.proof_status})
                            </span>
                          ) : isAdmin ? (
                            <span className="inline-flex items-center gap-1 border border-black bg-[#EFF6FF] px-2 py-0.5 text-[#1E3A8A]">
                              <Unlock className="h-3 w-3" /> Terbuka (Akses Admin)
                            </span>
                          ) : m.gate_status === "rejected" ? (
                            <span className="border border-black bg-[#FEE2E2] px-2 py-0.5 text-[#991B1B]">
                              Bukti Ditolak Admin
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 border border-black bg-[var(--saic-yellow)] px-2 py-0.5">
                              <Lock className="h-3 w-3" /> Wajib Upload Bukti Like
                            </span>
                          )}
                          {m.submission_status && (
                            <span className="inline-flex items-center gap-1 border border-black bg-sky-100 px-2 py-0.5 text-sky-900">
                              <CheckCircle2 className="h-3 w-3" /> Tugas: {m.submission_status}
                              {m.final_score !== null ? ` (${m.final_score})` : m.auto_score !== null ? ` (Auto: ${m.auto_score})` : ""}
                            </span>
                          )}
                        </div>
                        <h4 className="font-display text-2xl font-extrabold uppercase">{m.judul}</h4>
                        {m.ringkasan && <p className="text-sm text-[var(--saic-slate)]">{m.ringkasan}</p>}
                        {m.audit_note && <p className="text-xs font-bold text-[#991B1B]">Catatan Bukti: {m.audit_note}</p>}
                      </div>
                      <Link
                        href={`/elearning/materi/${m.id}`}
                        className="inline-flex shrink-0 items-center gap-2 border-2 border-black bg-[var(--saic-yellow)] px-5 py-3 text-xs font-extrabold uppercase transition hover:bg-black hover:text-white"
                      >
                        <BookOpen className="h-4 w-4" /> Buka Materi
                      </Link>
                    </article>
                  ))}
                </div>
              )}
            </div>
          </section>
        )}
      </div>
    </main>
  );
}
