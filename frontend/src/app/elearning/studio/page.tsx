"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import {
  ArrowLeft,
  Award,
  CheckCircle2,
  Edit3,
  FileCheck2,
  Heart,
  Layers,
  Plus,
  RotateCcw,
  Trash2,
  Video,
  XCircle,
} from "lucide-react";
import type {
  AdminEnrollmentItem,
  AdminMateriItem,
  AdminProofItem,
  AdminSubmissionItem,
  AdminTemplateItem,
  FormQuestion,
  KelasItem,
  ModeAktivitas,
  SertifikatRecord,
  VideoPlatform,
} from "@/lib/elearning-types";
import {
  adminAuditProof,
  adminCreateMateri,
  adminCreateTemplate,
  adminDeleteMateri,
  adminDeleteSertifikat,
  adminDeleteTemplate,
  adminGradeSubmission,
  adminListEnrollments,
  adminListKelas,
  adminListMateri,
  adminListProofs,
  adminListSertifikat,
  adminListSubmissions,
  adminListTemplates,
  adminPatchKelas,
  adminPatchMateri,
  adminPatchTemplate,
  adminResetEnrollment,
  adminUploadSertifikat,
  ElearningApiError,
  loginElearning,
  logoutElearning,
  saveElearningSession,
  useElearningSession,
} from "@/lib/elearning-api";
import AuthImage from "@/components/elearning/AuthImage";

type StudioTab = "materi" | "templates" | "proofs" | "submissions" | "sertifikat";
const PAGE_SIZE = 50;

function ListFilterPager({
  ariaLabel,
  filterValue,
  onFilterChange,
  options,
  page,
  onPageChange,
  itemCount,
}: {
  ariaLabel: string;
  filterValue: string;
  onFilterChange: (next: string) => void;
  options: readonly [string, string][];
  page: number;
  onPageChange: (next: number) => void;
  itemCount: number;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs font-bold">
      <select
        aria-label={ariaLabel}
        value={filterValue}
        onChange={(e) => onFilterChange(e.target.value)}
        className="border border-black bg-white px-2.5 py-1.5"
      >
        {options.map(([val, label]) => (
          <option key={val} value={val}>
            {label}
          </option>
        ))}
      </select>
      <button
        type="button"
        disabled={page === 0}
        onClick={() => onPageChange(Math.max(0, page - 1))}
        className="border border-black bg-white px-2.5 py-1.5 disabled:opacity-40"
      >
        Prev
      </button>
      <span className="font-mono">Hal {page + 1}</span>
      <button
        type="button"
        disabled={itemCount < PAGE_SIZE}
        onClick={() => onPageChange(page + 1)}
        className="border border-black bg-white px-2.5 py-1.5 disabled:opacity-40"
      >
        Next
      </button>
    </div>
  );
}

export default function ElearningStudioPage() {
  const session = useElearningSession();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [authBusy, setAuthBusy] = useState(false);

  const [tab, setTab] = useState<StudioTab>("materi");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [tick, setTick] = useState(0);

  const [kelasList, setKelasList] = useState<KelasItem[]>([]);
  const [templates, setTemplates] = useState<AdminTemplateItem[]>([]);
  const [materiList, setMateriList] = useState<AdminMateriItem[]>([]);
  const [proofs, setProofs] = useState<AdminProofItem[]>([]);
  const [submissions, setSubmissions] = useState<AdminSubmissionItem[]>([]);
  const [enrollments, setEnrollments] = useState<AdminEnrollmentItem[]>([]);
  const [sertifikats, setSertifikats] = useState<SertifikatRecord[]>([]);

  // Materi Form State
  const [editingMateriId, setEditingMateriId] = useState<number | null>(null);
  const [mKelasId, setMKelasId] = useState<number>(1);
  const [mUrutan, setMUrutan] = useState<number>(1);
  const [mJudul, setMJudul] = useState("");
  const [mRingkasan, setMRingkasan] = useState("");
  const [mPlatform, setMPlatform] = useState<VideoPlatform>("instagram");
  const [mVideoUrl, setMVideoUrl] = useState("");
  const [mMode, setMMode] = useState<ModeAktivitas>("lab_and_form");
  const [mTemplateId, setMTemplateId] = useState<string>("");
  const [mOverrideRaw, setMOverrideRaw] = useState<string>("");
  const [mQuestions, setMQuestions] = useState<FormQuestion[]>([
    { id: "q1", type: "text", question: "Apa kesimpulan utama dari materi video?", answer: "" },
  ]);
  const [mPublished, setMPublished] = useState(true);
  const [mWajib, setMWajib] = useState(true);

  // Template Editor State
  const [tKelasId, setTKelasId] = useState<number>(1);
  const [tMode, setTMode] = useState<"kelas_default" | "preset">("kelas_default");
  const [tPresetId, setTPresetId] = useState<number | null>(null);
  const [tNama, setTNama] = useState("");
  const [tJson, setTJson] = useState("{}");

  // Proofs / Submissions / Certs inputs
  const [auditNotes, setAuditNotes] = useState<Record<number, string>>({});
  const [gradeDrafts, setGradeDrafts] = useState<Record<number, { status: "lulus" | "revisi"; final_score: string; feedback: string }>>({});
  const [certUserId, setCertUserId] = useState<string>("");
  const [certKode, setCertKode] = useState<string>("");
  const [certCatatan, setCertCatatan] = useState<string>("");
  const [certFile, setCertFile] = useState<File | null>(null);
  const [proofFilter, setProofFilter] = useState("");
  const [proofPage, setProofPage] = useState(0);
  const [subFilter, setSubFilter] = useState("");
  const [subPage, setSubPage] = useState(0);

  useEffect(() => {
    if (!session || session.user.role !== "admin") return;
    let active = true;
    Promise.all([
      adminListKelas(session.token),
      adminListTemplates(session.token),
      adminListMateri(session.token),
      adminListEnrollments(session.token),
      adminListSertifikat(session.token),
    ])
      .then(([k, t, m, e, c]) => {
        if (!active) return;
        setKelasList(k);
        setTemplates(t);
        setMateriList(m);
        setEnrollments(e);
        setSertifikats(c);
        if (k.length > 0 && tJson === "{}") {
          setMKelasId(k[0].id);
          setTKelasId(k[0].id);
          setTJson(JSON.stringify(k[0].default_template || {}, null, 2));
        }
        if (e.length > 0 && !certUserId) {
          setCertUserId(String(e[0].user_id));
        }
      })
      .catch((cause) => {
        if (!active) return;
        if (cause?.status === 401) {
          saveElearningSession(null);
        } else {
          setError(cause instanceof Error ? cause.message : "Gagal memuat data studio admin.");
        }
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, tick]);

  useEffect(() => {
    if (!session || session.user.role !== "admin") return;
    let active = true;
    adminListProofs(session.token, {
      proofStatus: proofFilter,
      limit: PAGE_SIZE,
      offset: proofPage * PAGE_SIZE,
    })
      .then((p) => {
        if (active) setProofs(p);
      })
      .catch((cause) => {
        if (!active) return;
        if (cause?.status === 401) {
          saveElearningSession(null);
        } else {
          setError(cause instanceof Error ? cause.message : "Gagal memuat data bukti like.");
        }
      });
    return () => {
      active = false;
    };
  }, [session, tick, proofFilter, proofPage]);

  useEffect(() => {
    if (!session || session.user.role !== "admin") return;
    let active = true;
    adminListSubmissions(session.token, {
      status: subFilter,
      limit: PAGE_SIZE,
      offset: subPage * PAGE_SIZE,
    })
      .then((s) => {
        if (active) setSubmissions(s);
      })
      .catch((cause) => {
        if (!active) return;
        if (cause?.status === 401) {
          saveElearningSession(null);
        } else {
          setError(cause instanceof Error ? cause.message : "Gagal memuat data submission.");
        }
      });
    return () => {
      active = false;
    };
  }, [session, tick, subFilter, subPage]);

  async function handleLogin(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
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

  function refreshAll(msg: string) {
    setError("");
    setNotice(msg);
    setTick((x) => x + 1);
  }

  async function runAction(task: () => Promise<unknown>, successMsg: string, fallbackErr: string) {
    try {
      await task();
      refreshAll(successMsg);
    } catch (cause) {
      if (cause instanceof ElearningApiError && cause.status === 401) {
        saveElearningSession(null);
      }
      setError(cause instanceof Error ? cause.message : fallbackErr);
    }
  }

  function resetMateriForm() {
    setEditingMateriId(null);
    setMUrutan(materiList.length + 1);
    setMJudul("");
    setMRingkasan("");
    setMPlatform("instagram");
    setMVideoUrl("");
    setMMode("lab_and_form");
    setMTemplateId("");
    setMOverrideRaw("");
    setMQuestions([{ id: "q1", type: "text", question: "Apa poin utama materi?", answer: "" }]);
    setMPublished(true);
    setMWajib(true);
  }

  function loadMateriToEdit(item: AdminMateriItem) {
    setEditingMateriId(item.id);
    setMKelasId(item.kelas_id);
    setMUrutan(item.urutan);
    setMJudul(item.judul);
    setMRingkasan(item.ringkasan);
    setMPlatform(item.platform);
    setMVideoUrl(item.video_url);
    setMMode(item.mode_aktivitas);
    setMTemplateId(item.template_id ? String(item.template_id) : "");
    setMOverrideRaw(item.template_override ? JSON.stringify(item.template_override, null, 2) : "");
    setMQuestions(item.form_schema.length > 0 ? item.form_schema : []);
    setMPublished(item.published);
    setMWajib(item.wajib);
    setTab("materi");
  }

  async function saveMateri(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!session) return;
    setError("");
    let templateOverride: Record<string, unknown> | null = null;
    if (mOverrideRaw.trim()) {
      try {
        templateOverride = JSON.parse(mOverrideRaw);
      } catch {
        setError("JSON template override tidak valid.");
        return;
      }
    }
    const payload = {
      kelas_id: mKelasId,
      urutan: mUrutan,
      judul: mJudul,
      ringkasan: mRingkasan,
      platform: mPlatform,
      video_url: mVideoUrl,
      mode_aktivitas: mMode,
      template_id: mTemplateId ? Number(mTemplateId) : null,
      template_override: templateOverride,
      form_schema: mQuestions,
      wajib: mWajib,
      published: mPublished,
    };
    try {
      if (editingMateriId) {
        await adminPatchMateri(session.token, editingMateriId, payload);
        refreshAll("Materi berhasil diperbarui.");
      } else {
        await adminCreateMateri(session.token, payload);
        refreshAll("Materi baru berhasil ditambahkan.");
      }
      resetMateriForm();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Gagal menyimpan materi.");
    }
  }

  async function saveTemplateConfig(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!session) return;
    setError("");
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(tJson);
    } catch {
      setError("JSON template tidak valid.");
      return;
    }
    try {
      if (tMode === "kelas_default") {
        await adminPatchKelas(session.token, tKelasId, { default_template: parsed });
        refreshAll("Template default kelas diperbarui.");
      } else if (tPresetId) {
        await adminPatchTemplate(session.token, tPresetId, { nama: tNama, config: parsed });
        refreshAll("Preset template diperbarui.");
      } else {
        await adminCreateTemplate(session.token, { kelas_id: tKelasId, nama: tNama, config: parsed });
        setTNama("");
        refreshAll("Preset template baru disimpan.");
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Gagal menyimpan template.");
    }
  }

  async function handleAuditProof(progressId: number, status: "approved" | "rejected") {
    if (!session) return;
    try {
      await adminAuditProof(session.token, progressId, status, auditNotes[progressId] || "");
      refreshAll(`Bukti like ditandai '${status}'.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Gagal mengaudit bukti.");
    }
  }

  async function handleGradeSubmission(item: AdminSubmissionItem) {
    if (!session) return;
    const draft = gradeDrafts[item.id] || {
      status: item.status === "revisi" ? "revisi" : "lulus",
      final_score: String(item.final_score ?? item.auto_score ?? 100),
      feedback: item.feedback || "",
    };
    const numScore = draft.final_score.trim() === "" ? undefined : Number(draft.final_score);
    try {
      await adminGradeSubmission(session.token, item.id, {
        status: draft.status,
        final_score: numScore,
        feedback: draft.feedback,
      });
      refreshAll(`Submission '${item.materi_judul}' dinilai ${draft.status}.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Gagal menyimpan penilaian.");
    }
  }

  async function handleUploadCert(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!session || !certUserId || !certFile) {
      setError("Pilih peserta dan file sertifikat.");
      return;
    }
    const enr = enrollments.find((e) => e.user_id === Number(certUserId));
    if (!enr) {
      setError("Peserta belum terdaftar di kelas.");
      return;
    }
    try {
      await adminUploadSertifikat(session.token, {
        userId: enr.user_id,
        kelasId: enr.kelas_id,
        kode: certKode,
        catatan: certCatatan,
        file: certFile,
      });
      setCertKode("");
      setCertCatatan("");
      setCertFile(null);
      refreshAll("E-Sertifikat berhasil diunggah untuk peserta.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Gagal mengunggah E-Sertifikat.");
    }
  }

  if (!session) {
    return (
      <main id="main-content" className="min-h-screen bg-[var(--saic-paper)] px-5 py-16">
        <section className="mx-auto max-w-md border-2 border-black bg-white p-7 shadow-[8px_8px_0_#00A1CA]">
          <p className="eyebrow-bar text-[var(--saic-cyan)]">Studio Admin E-Learning</p>
          <h1 className="mt-2 font-display text-3xl font-extrabold uppercase">Login Admin</h1>
          <form onSubmit={handleLogin} className="mt-5 grid gap-4">
            <label className="grid gap-1 text-xs font-bold uppercase">Email Admin<input required type="email" value={email} onChange={(e) => setEmail(e.target.value)} className="border border-black/30 px-3 py-2 text-sm font-normal" /></label>
            <label className="grid gap-1 text-xs font-bold uppercase">Password<input required type="password" value={password} onChange={(e) => setPassword(e.target.value)} className="border border-black/30 px-3 py-2 text-sm font-normal" /></label>
            {error && <p role="alert" className="text-xs font-bold text-[var(--saic-vermilion)]">{error}</p>}
            <button disabled={authBusy} className="border-2 border-black bg-[var(--saic-yellow)] px-4 py-3 text-sm font-extrabold uppercase">
              {authBusy ? "Memproses…" : "Masuk Studio Admin"}
            </button>
          </form>
        </section>
      </main>
    );
  }

  if (session.user.role !== "admin") {
    return (
      <main id="main-content" className="min-h-screen bg-[var(--saic-paper)] px-5 py-16">
        <div className="mx-auto max-w-lg border-2 border-black bg-white p-8">
          <h1 className="font-display text-2xl font-extrabold uppercase">Akses Ditolak (Admin Only)</h1>
          <p className="mt-2 text-sm text-[var(--saic-slate)]">Studio pengelolaan materi, template, dan penilaian E-Learning hanya untuk peran <strong>admin</strong>.</p>
          <div className="mt-5 flex flex-wrap gap-3">
            <Link href="/elearning" className="inline-block border-2 border-black bg-[var(--saic-yellow)] px-4 py-2 text-xs font-extrabold uppercase">
              Kembali ke E-Learning Siswa
            </Link>
            <button
              type="button"
              onClick={() => void logoutElearning(session.token)}
              className="border-2 border-black bg-white px-4 py-2 text-xs font-extrabold uppercase text-[var(--saic-vermilion)] hover:bg-[#FEF2F2]"
            >
              Keluar
            </button>
          </div>
        </div>
      </main>
    );
  }

  const classTemplates = templates.filter((t) => t.kelas_id === mKelasId);
  const currentTKelas = kelasList.find((k) => k.id === tKelasId);

  return (
    <main id="main-content" className="min-h-screen bg-[var(--saic-paper)] px-5 py-8 sm:px-8">
      <div className="mx-auto max-w-[1440px] space-y-6">
        <header className="flex flex-wrap items-center justify-between gap-4 border-b-2 border-black bg-white p-6">
          <div>
            <Link href="/elearning" className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase text-[var(--saic-cyan)] hover:underline">
              <ArrowLeft className="h-4 w-4" /> Kembali ke Portal E-Learning
            </Link>
            <h1 className="mt-2 font-display text-3xl font-extrabold uppercase">Studio Pengelola E-Learning (Admin)</h1>
            <p className="mt-1 text-xs text-[var(--saic-slate)]">
              Kelola materi video IG/TikTok, pilih mode aktivitas (Hanya Form vs Template + Form), ubah template 4 lab, audit gambar bukti like, nilai desain, dan unggah E-Sertifikat.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <nav className="flex flex-wrap gap-2">
              {(
                [
                  ["materi", "Materi Video", Video],
                  ["templates", "Template Lab", Layers],
                  ["proofs", `Bukti Like (${proofs.filter((p) => p.proof_status === "pending").length})`, Heart],
                  ["submissions", `Penilaian (${submissions.filter((s) => s.status === "dikirim").length})`, FileCheck2],
                  ["sertifikat", "E-Sertifikat & Reset", Award],
                ] as const
              ).map(([key, label, Icon]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setTab(key)}
                  className={`inline-flex items-center gap-1.5 border-2 border-black px-3 py-2 text-xs font-extrabold uppercase ${
                    tab === key ? "bg-[var(--saic-yellow)]" : "bg-white hover:bg-[var(--saic-muted)]"
                  }`}
                >
                  <Icon className="h-4 w-4" /> {label}
                </button>
              ))}
            </nav>
            <button
              type="button"
              onClick={() => void logoutElearning(session.token)}
              className="border-2 border-black bg-white px-3 py-2 text-xs font-extrabold uppercase text-[var(--saic-vermilion)] hover:bg-[#FEF2F2]"
            >
              Keluar
            </button>
          </div>
        </header>

        {error && <div role="alert" className="border-2 border-[var(--saic-vermilion)] bg-[#FEF2F2] p-3 text-xs font-bold text-[var(--saic-vermilion)]">{error}</div>}
        {notice && <div className="border-2 border-black bg-[#DCFCE7] p-3 text-xs font-bold text-[#166534]">{notice}</div>}

        {/* TAB 1: MATERI VIDEO */}
        {tab === "materi" && (
          <div className="grid gap-6 lg:grid-cols-[1.1fr_1fr]">
            <form onSubmit={saveMateri} className="space-y-4 border-2 border-black bg-white p-5">
              <div className="flex items-center justify-between border-b border-black/15 pb-3">
                <h2 className="font-display text-2xl font-extrabold uppercase">
                  {editingMateriId ? `Edit Materi #${editingMateriId}` : "Tambah Materi Video Baru"}
                </h2>
                {editingMateriId && (
                  <button type="button" onClick={resetMateriForm} className="text-xs font-bold underline">Batal Edit</button>
                )}
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <label className="grid gap-1 text-xs font-bold uppercase">
                  Kelas
                  <select value={mKelasId} onChange={(e) => { setMKelasId(Number(e.target.value)); setMTemplateId(""); }} className="border border-black/30 px-2.5 py-2 text-sm font-normal">
                    {kelasList.map((k) => <option key={k.id} value={k.id}>{k.nama}</option>)}
                  </select>
                </label>
                <label className="grid gap-1 text-xs font-bold uppercase">
                  Urutan
                  <input type="number" min={1} value={mUrutan} onChange={(e) => setMUrutan(Number(e.target.value) || 1)} className="border border-black/30 px-2.5 py-2 text-sm font-normal" />
                </label>
              </div>

              <label className="grid gap-1 text-xs font-bold uppercase">
                Judul Materi
                <input required value={mJudul} onChange={(e) => setMJudul(e.target.value)} className="border border-black/30 px-3 py-2 text-sm font-normal" />
              </label>

              <label className="grid gap-1 text-xs font-bold uppercase">
                Ringkasan / Instruksi
                <textarea rows={2} value={mRingkasan} onChange={(e) => setMRingkasan(e.target.value)} className="border border-black/30 px-3 py-2 text-sm font-normal" />
              </label>

              <div className="grid gap-3 sm:grid-cols-2">
                <label className="grid gap-1 text-xs font-bold uppercase">
                  Platform Video
                  <select value={mPlatform} onChange={(e) => setMPlatform(e.target.value as VideoPlatform)} className="border border-black/30 px-2.5 py-2 text-sm font-normal">
                    <option value="instagram">Instagram</option>
                    <option value="tiktok">TikTok</option>
                  </select>
                </label>
                <label className="grid gap-1 text-xs font-bold uppercase">
                  Mode Aktivitas Setelah Gate
                  <select value={mMode} onChange={(e) => setMMode(e.target.value as ModeAktivitas)} className="border border-black/30 px-2.5 py-2 text-sm font-normal">
                    <option value="lab_and_form">Template Lab Kelas + Form Pertanyaan</option>
                    <option value="form_only">Hanya Form Pertanyaan</option>
                  </select>
                </label>
              </div>

              <label className="grid gap-1 text-xs font-bold uppercase">
                URL Video Resmi (Instagram / TikTok)
                <input required type="url" placeholder="https://www.instagram.com/reel/..." value={mVideoUrl} onChange={(e) => setMVideoUrl(e.target.value)} className="border border-black/30 px-3 py-2 font-mono text-xs font-normal" />
              </label>

              {mMode === "lab_and_form" && (
                <div className="space-y-3 border border-black/20 bg-[var(--saic-paper)] p-3">
                  <label className="grid gap-1 text-xs font-bold uppercase">
                    Preset Template Terhubung (Khusus Kelas Dipilih)
                    <select value={mTemplateId} onChange={(e) => setMTemplateId(e.target.value)} className="border border-black/30 bg-white px-2.5 py-2 text-xs font-normal">
                      <option value="">Default Template Kelas</option>
                      {classTemplates.map((t) => <option key={t.id} value={t.id}>{t.nama}</option>)}
                    </select>
                  </label>
                  <label className="grid gap-1 text-xs font-bold uppercase">
                    Override JSON Template Khusus Materi Ini (Opsional)
                    <textarea rows={4} spellCheck={false} value={mOverrideRaw} onChange={(e) => setMOverrideRaw(e.target.value)} placeholder="Kosongkan jika memakai preset/default kelas" className="border border-black/30 bg-white p-2 font-mono text-[11px] font-normal" />
                  </label>
                </div>
              )}

              {/* Form Pertanyaan Builder */}
              <div className="space-y-3 border border-black/25 bg-[var(--saic-paper)] p-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-extrabold uppercase">Form Pertanyaan Materi ({mQuestions.length})</span>
                  <button
                    type="button"
                    onClick={() =>
                      setMQuestions((prev) => [
                        ...prev,
                        { id: `q${prev.length + 1}_${Date.now().toString().slice(-3)}`, type: "text", question: "", answer: "" },
                      ])
                    }
                    className="inline-flex items-center gap-1 border border-black bg-white px-2 py-1 text-[11px] font-bold"
                  >
                    <Plus className="h-3 w-3" /> Tambah Soal
                  </button>
                </div>
                {mQuestions.map((q, idx) => (
                  <div key={q.id} className="space-y-2 border border-black/20 bg-white p-2.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-bold">#{idx + 1}</span>
                      <select
                        value={q.type}
                        onChange={(e) => {
                          const nt = e.target.value as FormQuestion["type"];
                          setMQuestions((prev) => prev.map((it, i) => (i === idx ? { ...it, type: nt } : it)));
                        }}
                        className="border border-black/30 px-2 py-1"
                      >
                        <option value="text">Teks (Auto-Check)</option>
                        <option value="number">Angka (Auto-Check)</option>
                        <option value="choice">Pilihan Ganda (Auto-Check)</option>
                        <option value="essay">Esai (Cek Manual)</option>
                      </select>
                      <button
                        type="button"
                        onClick={() => setMQuestions((prev) => prev.filter((_, i) => i !== idx))}
                        className="text-rose-600"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <input
                      placeholder="Pertanyaan…"
                      value={q.question}
                      onChange={(e) => setMQuestions((prev) => prev.map((it, i) => (i === idx ? { ...it, question: e.target.value } : it)))}
                      className="w-full border border-black/30 px-2 py-1"
                    />
                    {q.type === "choice" && (
                      <input
                        placeholder="Opsi dipisah koma (mis: TCP, UDP, ICMP)"
                        value={(q.options || []).join(", ")}
                        onChange={(e) =>
                          setMQuestions((prev) =>
                            prev.map((it, i) =>
                              i === idx ? { ...it, options: e.target.value.split(",").map((s) => s.trim()).filter(Boolean) } : it,
                            ),
                          )
                        }
                        className="w-full border border-black/30 px-2 py-1"
                      />
                    )}
                    {q.type !== "essay" && (
                      <input
                        type={q.type === "number" ? "number" : "text"}
                        step={q.type === "number" ? "any" : undefined}
                        placeholder={q.type === "number" ? "Kunci angka (mis: 32)" : "Kunci jawaban (pisahkan alternatif dengan |)"}
                        value={String(q.answer ?? "")}
                        onChange={(e) =>
                          setMQuestions((prev) =>
                            prev.map((it, i) => (i === idx ? { ...it, answer: e.target.value } : it)),
                          )
                        }
                        className="w-full border border-black/30 px-2 py-1 font-mono"
                      />
                    )}
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap gap-4 text-xs font-bold">
                <label className="inline-flex items-center gap-1.5"><input type="checkbox" checked={mWajib} onChange={(e) => setMWajib(e.target.checked)} /> Materi Wajib</label>
                <label className="inline-flex items-center gap-1.5"><input type="checkbox" checked={mPublished} onChange={(e) => setMPublished(e.target.checked)} /> Publikasikan</label>
              </div>

              <button type="submit" className="w-full border-2 border-black bg-[var(--saic-cyan)] px-4 py-3 text-xs font-extrabold uppercase text-white hover:bg-black">
                {editingMateriId ? "Simpan Perubahan Materi" : "Buat Materi Video"}
              </button>
            </form>

            <div className="space-y-3 border-2 border-black bg-white p-5">
              <h2 className="font-display text-2xl font-extrabold uppercase">Daftar Materi ({materiList.length})</h2>
              <div className="max-h-[760px] space-y-2.5 overflow-auto">
                {materiList.map((m) => (
                  <div key={m.id} className="flex items-start justify-between gap-3 border border-black/25 bg-[var(--saic-paper)] p-3 text-xs">
                    <div>
                      <div className="flex flex-wrap gap-1.5 font-extrabold uppercase">
                        <span className="bg-black px-1.5 py-0.5 text-white">{m.kelas_nama}</span>
                        <span className="border border-black px-1.5 py-0.5">#{m.urutan} · {m.platform}</span>
                        <span className="border border-black bg-[var(--saic-yellow)] px-1.5 py-0.5">{m.mode_aktivitas}</span>
                      </div>
                      <p className="mt-1.5 text-sm font-bold">{m.judul}</p>
                      <p className="font-mono text-[11px] text-[var(--saic-slate)]">{m.video_url}</p>
                    </div>
                    <div className="flex shrink-0 gap-1.5">
                      <button type="button" onClick={() => loadMateriToEdit(m)} className="border border-black bg-white p-1.5 hover:bg-[var(--saic-yellow)]" title="Edit">
                        <Edit3 className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          runAction(() => adminDeleteMateri(session.token, m.id), "Materi dihapus.", "Gagal menghapus materi.")
                        }
                        className="border border-black bg-white p-1.5 text-rose-700 hover:bg-rose-50"
                        title="Hapus"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: TEMPLATE LAB CUSTOMIZER */}
        {tab === "templates" && (
          <div className="grid gap-6 lg:grid-cols-[1.2fr_1fr]">
            <form onSubmit={saveTemplateConfig} className="space-y-4 border-2 border-black bg-white p-5">
              <h2 className="font-display text-2xl font-extrabold uppercase">Kustomisasi Template Lab & Kunci Jawaban</h2>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="grid gap-1 text-xs font-bold uppercase">
                  Pilih Kelas
                  <select
                    value={tKelasId}
                    onChange={(e) => {
                      const kid = Number(e.target.value);
                      setTKelasId(kid);
                      setTMode("kelas_default");
                      setTPresetId(null);
                      const k = kelasList.find((x) => x.id === kid);
                      if (k) setTJson(JSON.stringify(k.default_template || {}, null, 2));
                    }}
                    className="border border-black/30 px-2.5 py-2 text-sm font-normal"
                  >
                    {kelasList.map((k) => <option key={k.id} value={k.id}>{k.nama} ({k.lab_type})</option>)}
                  </select>
                </label>
                <label className="grid gap-1 text-xs font-bold uppercase">
                  Target Penyimpanan
                  <select
                    value={tMode}
                    onChange={(e) => {
                      const nm = e.target.value as "kelas_default" | "preset";
                      setTMode(nm);
                      if (nm === "kelas_default" && currentTKelas) {
                        setTPresetId(null);
                        setTJson(JSON.stringify(currentTKelas.default_template || {}, null, 2));
                      }
                    }}
                    className="border border-black/30 px-2.5 py-2 text-sm font-normal"
                  >
                    <option value="kelas_default">Ubah Template Default Kelas</option>
                    <option value="preset">Buat / Edit Preset Template</option>
                  </select>
                </label>
              </div>

              {tMode === "preset" && (
                <label className="grid gap-1 text-xs font-bold uppercase">
                  Nama Preset Template
                  <input required value={tNama} onChange={(e) => setTNama(e.target.value)} placeholder="Mis: Paket Routing VLAN Dasar" className="border border-black/30 px-3 py-2 text-sm font-normal" />
                </label>
              )}

              <p className="border border-black/20 bg-[#EFF6FF] p-3 text-xs text-slate-700">
                Ubah nilai parameter di bawah: <strong>IT Network</strong> (`initial_nodes`, `initial_links`, `expected_config`), <strong>Cinematography</strong> (`camera_defaults`, `camera_target`, `starter_clips`, `timeline_target`), <strong>Programming</strong> (`include_bootstrap_css`, `starter_files`, `code_checks`), <strong>Graphic Design</strong> (`tool_policy`, `figma_template_url`, `canva_template_url`, `brief`, `wireframe_template`).
              </p>

              <label className="grid gap-1 text-xs font-bold uppercase">
                Konfigurasi JSON Template ({currentTKelas?.lab_type})
                <textarea
                  rows={18}
                  spellCheck={false}
                  value={tJson}
                  onChange={(e) => setTJson(e.target.value)}
                  className="border border-black/30 bg-[#0F172A] p-3 font-mono text-xs font-normal text-emerald-300"
                />
              </label>

              <button type="submit" className="w-full border-2 border-black bg-[var(--saic-yellow)] px-4 py-3 text-xs font-extrabold uppercase hover:bg-black hover:text-white">
                {tMode === "kelas_default" ? "Simpan Default Template Kelas" : tPresetId ? "Perbarui Preset Template" : "Simpan Preset Baru"}
              </button>
            </form>

            <div className="space-y-3 border-2 border-black bg-white p-5">
              <h2 className="font-display text-2xl font-extrabold uppercase">Daftar Preset Template ({templates.length})</h2>
              {templates.map((t) => (
                <div key={t.id} className="flex items-center justify-between gap-2 border border-black/25 bg-[var(--saic-paper)] p-3 text-xs">
                  <div>
                    <span className="border border-black bg-white px-1.5 py-0.5 font-mono text-[10px] uppercase">{t.lab_type}</span>
                    <p className="mt-1 font-bold">{t.nama}</p>
                  </div>
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setTKelasId(t.kelas_id);
                        setTMode("preset");
                        setTPresetId(t.id);
                        setTNama(t.nama);
                        setTJson(JSON.stringify(t.config, null, 2));
                      }}
                      className="border border-black bg-white px-2.5 py-1 font-bold hover:bg-[var(--saic-yellow)]"
                    >
                      Muat
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        runAction(() => adminDeleteTemplate(session.token, t.id), "Preset dihapus.", "Gagal menghapus preset.")
                      }
                      className="border border-black bg-white p-1.5 text-rose-700"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* TAB 3: AUDIT BUKTI LIKE */}
        {tab === "proofs" && (
          <section className="space-y-4 border-2 border-black bg-white p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="font-display text-2xl font-extrabold uppercase">Pemeriksaan Manual Screenshot Bukti Like ({proofs.length})</h2>
              <ListFilterPager
                ariaLabel="Filter status bukti"
                filterValue={proofFilter}
                onFilterChange={(v) => {
                  setProofFilter(v);
                  setProofPage(0);
                }}
                options={[
                  ["", "Semua Status"],
                  ["pending", "Pending"],
                  ["approved", "Approved"],
                  ["rejected", "Rejected"],
                ]}
                page={proofPage}
                onPageChange={setProofPage}
                itemCount={proofs.length}
              />
            </div>
            <div className="grid gap-4 md:grid-cols-2">
              {proofs.map((p) => (
                <article key={p.progress_id} className="space-y-3 border-2 border-black bg-[var(--saic-paper)] p-4 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-sm font-extrabold">{p.user_name} ({p.user_email})</p>
                      <p className="text-[var(--saic-slate)]">{p.kelas_nama} · {p.materi_judul} ({p.platform})</p>
                      {p.social_username && <p className="font-mono">Akun: {p.social_username}</p>}
                    </div>
                    <span className={`border border-black px-2 py-0.5 font-extrabold uppercase ${
                      p.proof_status === "approved" ? "bg-[#DCFCE7] text-[#166534]" : p.proof_status === "rejected" ? "bg-[#FEE2E2] text-[#991B1B]" : "bg-[var(--saic-yellow)]"
                    }`}>
                      {p.proof_status}
                    </span>
                  </div>
                  {p.like_proof_file_id && (
                    <AuthImage
                      url={`/api/admin/elearning/files/${p.like_proof_file_id}`}
                      token={session.token}
                      alt={`Bukti like ${p.user_name}`}
                      className="max-h-56 w-full border border-black bg-white object-contain"
                    />
                  )}
                  <input
                    value={auditNotes[p.progress_id] ?? p.audit_note}
                    onChange={(e) => setAuditNotes((prev) => ({ ...prev, [p.progress_id]: e.target.value }))}
                    placeholder="Catatan penolakan / persetujuan…"
                    className="w-full border border-black/30 bg-white px-2.5 py-1.5"
                  />
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => handleAuditProof(p.progress_id, "approved")}
                      className="inline-flex flex-1 items-center justify-center gap-1 border-2 border-black bg-[#DCFCE7] px-3 py-2 font-extrabold uppercase text-[#166534]"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" /> Setujui
                    </button>
                    <button
                      type="button"
                      onClick={() => handleAuditProof(p.progress_id, "rejected")}
                      className="inline-flex flex-1 items-center justify-center gap-1 border-2 border-black bg-[#FEE2E2] px-3 py-2 font-extrabold uppercase text-[#991B1B]"
                    >
                      <XCircle className="h-3.5 w-3.5" /> Tolak & Kunci
                    </button>
                  </div>
                </article>
              ))}
            </div>
          </section>
        )}

        {/* TAB 4: PENILAIAN SUBMISSION & CEK GAMBAR DESAIN */}
        {tab === "submissions" && (
          <section className="space-y-4 border-2 border-black bg-white p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="font-display text-2xl font-extrabold uppercase">Penilaian Jawaban & Karya Desain ({submissions.length})</h2>
              <ListFilterPager
                ariaLabel="Filter status submission"
                filterValue={subFilter}
                onFilterChange={(v) => {
                  setSubFilter(v);
                  setSubPage(0);
                }}
                options={[
                  ["", "Semua Status"],
                  ["dikirim", "Dikirim"],
                  ["lulus", "Lulus"],
                  ["revisi", "Revisi"],
                ]}
                page={subPage}
                onPageChange={setSubPage}
                itemCount={submissions.length}
              />
            </div>
            <div className="space-y-4">
              {submissions.map((s) => {
                const draft = gradeDrafts[s.id] || {
                  status: s.status === "revisi" ? "revisi" : "lulus",
                  final_score: String(s.final_score ?? s.auto_score ?? 100),
                  feedback: s.feedback || "",
                };
                return (
                  <article key={s.id} className="grid gap-4 border-2 border-black bg-[var(--saic-paper)] p-4 text-xs lg:grid-cols-[1.2fr_1fr]">
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="bg-black px-2 py-0.5 font-bold uppercase text-white">{s.kelas_nama}</span>
                        <span className="border border-black bg-white px-2 py-0.5 font-bold uppercase">{s.status}</span>
                        <span className="border border-black bg-[var(--saic-yellow)] px-2 py-0.5 font-mono font-bold">
                          Auto-Check: {s.auto_score ?? "Manual"}
                        </span>
                      </div>
                      <p className="text-sm font-extrabold">{s.user_name} — {s.materi_judul}</p>
                      {s.selected_tool && <p>Tool Desain: <b className="uppercase">{s.selected_tool}</b></p>}
                      {s.design_url && (
                        <p>
                          Link Desain:{" "}
                          <a href={s.design_url} target="_blank" rel="noopener noreferrer" className="font-mono text-blue-700 underline">
                            {s.design_url}
                          </a>
                        </p>
                      )}
                      {s.lampiran_file_id && (
                        <div>
                          <p className="mb-1 font-bold uppercase text-[var(--saic-slate)]">Gambar Hasil Desain Peserta:</p>
                          <AuthImage
                            url={`/api/admin/elearning/files/${s.lampiran_file_id}`}
                            token={session.token}
                            alt={`Desain ${s.user_name}`}
                            className="max-h-56 border border-black bg-white object-contain"
                          />
                        </div>
                      )}
                      <pre className="max-h-40 overflow-auto border border-black/20 bg-white p-2 font-mono text-[11px]">
                        {JSON.stringify(s.auto_check, null, 2)}
                      </pre>
                    </div>

                    <div className="space-y-3 border-t border-black/15 pt-3 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-4">
                      <p className="font-extrabold uppercase">Keputusan Akhir Admin</p>
                      <div className="grid grid-cols-2 gap-2">
                        <label className="grid gap-1 font-bold">
                          Status
                          <select
                            value={draft.status}
                            onChange={(e) =>
                              setGradeDrafts((prev) => ({
                                ...prev,
                                [s.id]: { ...draft, status: e.target.value as "lulus" | "revisi" },
                              }))
                            }
                            className="border border-black/30 bg-white px-2 py-1.5"
                          >
                            <option value="lulus">Lulus</option>
                            <option value="revisi">Revisi</option>
                          </select>
                        </label>
                        <label className="grid gap-1 font-bold">
                          Skor Final (0–100)
                          <input
                            type="number"
                            min={0}
                            max={100}
                            value={draft.final_score}
                            onChange={(e) =>
                              setGradeDrafts((prev) => ({
                                ...prev,
                                [s.id]: { ...draft, final_score: e.target.value },
                              }))
                            }
                            className="border border-black/30 bg-white px-2 py-1.5 font-mono"
                          />
                        </label>
                      </div>
                      <label className="grid gap-1 font-bold">
                        Feedback Pemateri / Admin
                        <textarea
                          rows={3}
                          value={draft.feedback}
                          onChange={(e) =>
                            setGradeDrafts((prev) => ({
                              ...prev,
                              [s.id]: { ...draft, feedback: e.target.value },
                            }))
                          }
                          className="border border-black/30 bg-white p-2"
                        />
                      </label>
                      <button
                        type="button"
                        onClick={() => handleGradeSubmission(s)}
                        className="w-full border-2 border-black bg-[var(--saic-cyan)] px-4 py-2 font-extrabold uppercase text-white hover:bg-black"
                      >
                        Simpan Penilaian
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          </section>
        )}

        {/* TAB 5: UPLOAD E-SERTIFIKAT & RESET KELAS */}
        {tab === "sertifikat" && (
          <div className="grid gap-6 lg:grid-cols-2">
            <form onSubmit={handleUploadCert} className="space-y-4 border-2 border-black bg-white p-5">
              <h2 className="font-display text-2xl font-extrabold uppercase">Upload Manual E-Sertifikat</h2>
              <label className="grid gap-1 text-xs font-bold uppercase">
                Peserta Terdaftar
                <select value={certUserId} onChange={(e) => setCertUserId(e.target.value)} className="border border-black/30 px-2.5 py-2 text-sm font-normal">
                  <option value="">-- Pilih Peserta --</option>
                  {enrollments.map((enr) => (
                    <option key={enr.user_id} value={enr.user_id}>
                      {enr.user_name} ({enr.kelas_nama} · {enr.lulus_count} lulus)
                    </option>
                  ))}
                </select>
              </label>
              <label className="grid gap-1 text-xs font-bold uppercase">
                Kode Sertifikat (Opsional, otomatis jika kosong)
                <input value={certKode} onChange={(e) => setCertKode(e.target.value)} placeholder="CERT-RISTI-2026-001" className="border border-black/30 px-3 py-2 font-mono text-sm font-normal" />
              </label>
              <label className="grid gap-1 text-xs font-bold uppercase">
                Catatan (Opsional)
                <input value={certCatatan} onChange={(e) => setCertCatatan(e.target.value)} className="border border-black/30 px-3 py-2 text-sm font-normal" />
              </label>
              <label className="grid gap-1 text-xs font-bold uppercase">
                File Sertifikat (PDF / PNG / JPG, maks 5 MB)
                <input type="file" required accept=".pdf,image/png,image/jpeg,image/jpg" onChange={(e) => setCertFile(e.target.files?.[0] || null)} className="border border-black/30 p-2 text-xs font-normal" />
              </label>
              <button type="submit" className="w-full border-2 border-black bg-[var(--saic-yellow)] px-4 py-3 text-xs font-extrabold uppercase hover:bg-black hover:text-white">
                Unggah & Terbitkan E-Sertifikat
              </button>
            </form>

            <div className="space-y-6">
              <section className="space-y-3 border-2 border-black bg-white p-5">
                <h2 className="font-display text-xl font-extrabold uppercase">Daftar Peserta & Reset Kunci 1 Kelas ({enrollments.length})</h2>
                {enrollments.map((enr) => (
                  <div key={enr.user_id} className="flex items-center justify-between gap-2 border border-black/20 bg-[var(--saic-paper)] p-3 text-xs">
                    <div>
                      <p className="font-bold">{enr.user_name} ({enr.user_email})</p>
                      <p className="text-[var(--saic-slate)]">Kelas: <b>{enr.kelas_nama}</b> · Lulus: {enr.lulus_count}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        runAction(
                          () => adminResetEnrollment(session.token, enr.user_id),
                          "Kunci kelas peserta di-reset.",
                          "Gagal me-reset kelas peserta.",
                        )
                      }
                      className="inline-flex items-center gap-1 border border-black bg-white px-2.5 py-1.5 font-bold hover:bg-rose-50"
                    >
                      <RotateCcw className="h-3 w-3" /> Reset Kelas
                    </button>
                  </div>
                ))}
              </section>

              <section className="space-y-3 border-2 border-black bg-white p-5">
                <h2 className="font-display text-xl font-extrabold uppercase">Sertifikat Terbit ({sertifikats.length})</h2>
                {sertifikats.map((c) => (
                  <div key={c.id} className="flex items-center justify-between gap-2 border border-black/20 bg-[#DCFCE7] p-3 text-xs">
                    <div>
                      <p className="font-mono font-extrabold">{c.kode}</p>
                      <p className="font-bold">{c.nama_peserta} · {c.nama_kelas}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        runAction(() => adminDeleteSertifikat(session.token, c.id), "Sertifikat dihapus.", "Gagal menghapus sertifikat.")
                      }
                      className="border border-black bg-white p-1.5 text-rose-700"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </section>
            </div>
          </div>
        )}
      </div>
    </main>
  );
}
