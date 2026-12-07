"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowLeft, Lock } from "lucide-react";
import type { LearnerMateriDetail } from "@/lib/elearning-types";
import {
  ElearningApiError,
  getLearnerMateri,
  saveElearningSession,
  submitMateriWork,
  useElearningSession,
} from "@/lib/elearning-api";
import { buildDefaultLabPayload } from "@/lib/elearning-lab-helpers";
import LabHost from "./LabHost";
import LessonSubmissionPanel from "./LessonSubmissionPanel";
import VideoGatePanel from "./VideoGatePanel";

export default function MateriWorkspace({ materiId }: { materiId: number }) {
  const session = useElearningSession();
  const [detail, setDetail] = useState<LearnerMateriDetail | null>(null);
  const [loadError, setLoadError] = useState("");
  const [refreshTick, setRefreshTick] = useState(0);

  const [labPayload, setLabPayload] = useState<Record<string, unknown>>({});
  const [selectedTool, setSelectedTool] = useState<string>("");
  const [designUrl, setDesignUrl] = useState<string>("");
  const [lampiranFileId, setLampiranFileId] = useState<number | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState("");

  useEffect(() => {
    if (!session) return;
    let active = true;
    getLearnerMateri(session.token, materiId)
      .then((d) => {
        if (!active) return;
        setDetail(d);
        const policy = String((d.template_config as { tool_policy?: string }).tool_policy || "choice");
        const fallbackTool =
          d.mode_aktivitas === "lab_and_form" && d.kelas.lab_type === "design"
            ? policy === "canva"
              ? "canva"
              : "figma"
            : "";
        if (d.submission) {
          const existing = d.submission.lab_payload || {};
          setLabPayload(
            d.mode_aktivitas === "lab_and_form" && Object.keys(existing).length === 0
              ? buildDefaultLabPayload(d.kelas.lab_type, d.template_config)
              : existing,
          );
          setSelectedTool(d.submission.selected_tool || fallbackTool);
          setDesignUrl(d.submission.design_url || "");
          setLampiranFileId(d.submission.lampiran_file_id ?? null);
        } else if (d.mode_aktivitas === "lab_and_form") {
          setLabPayload(buildDefaultLabPayload(d.kelas.lab_type, d.template_config));
          setSelectedTool(fallbackTool);
        }
      })
      .catch((cause) => {
        if (!active) return;
        if (cause instanceof ElearningApiError && cause.status === 401) {
          saveElearningSession(null);
          return;
        }
        setLoadError(cause instanceof Error ? cause.message : "Gagal memuat materi.");
      });
    return () => {
      active = false;
    };
  }, [session, materiId, refreshTick]);

  async function handleSubmit(answers: Record<string, string | number>) {
    if (!session || !detail) return;
    setSubmitting(true);
    setSubmitError("");
    try {
      const saved = await submitMateriWork(session.token, detail.id, {
        form_answers: answers,
        lab_payload: detail.mode_aktivitas === "lab_and_form" ? labPayload : {},
        selected_tool: selectedTool,
        design_url: designUrl,
        lampiran_file_id: lampiranFileId,
      });
      setDetail((prev) => (prev ? { ...prev, submission: saved } : prev));
    } catch (cause) {
      if (cause instanceof ElearningApiError && cause.status === 401) {
        saveElearningSession(null);
        return;
      }
      setSubmitError(cause instanceof Error ? cause.message : "Gagal mengirim jawaban.");
    } finally {
      setSubmitting(false);
    }
  }

  if (!session) {
    return (
      <main id="main-content" className="min-h-screen bg-[var(--saic-paper)] px-5 py-16">
        <div className="mx-auto max-w-lg border-2 border-black bg-white p-8">
          <h1 className="font-display text-2xl font-extrabold uppercase">Sesi Login Diperlukan</h1>
          <p className="mt-2 text-sm text-[var(--saic-slate)]">Silakan login di halaman utama E-Learning terlebih dahulu.</p>
          <Link href="/elearning" className="mt-5 inline-block border-2 border-black bg-[var(--saic-yellow)] px-4 py-2 text-xs font-extrabold uppercase">
            Ke Halaman Login E-Learning
          </Link>
        </div>
      </main>
    );
  }

  const isAdmin = session?.user.role === "admin";
  const gateOpened = detail?.progress?.gate_status === "unlocked" || isAdmin;

  return (
    <main id="main-content" className="min-h-screen bg-[var(--saic-paper)] px-4 py-8 sm:px-8">
      <div className="mx-auto max-w-[1440px] space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b-2 border-black bg-white p-5">
          <div>
            <Link
              href={detail ? `/elearning?kelas_id=${detail.kelas.id}` : "/elearning"}
              className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase text-[var(--saic-cyan)] hover:underline"
            >
              <ArrowLeft className="h-4 w-4" /> Kembali ke Daftar Materi
            </Link>
            <h1 className="mt-2 font-display text-3xl font-extrabold uppercase">
              {detail ? `${detail.kelas.nama} · #${detail.urutan} ${detail.judul}` : "Memuat Materi…"}
            </h1>
            {detail?.ringkasan && <p className="mt-1 text-sm text-[var(--saic-slate)]">{detail.ringkasan}</p>}
          </div>
          {detail && (
            <span className="border-2 border-black bg-[var(--saic-yellow)] px-3 py-1.5 text-xs font-extrabold uppercase">
              {detail.mode_aktivitas === "form_only" ? "Mode: Hanya Form Pertanyaan" : `Mode: Lab ${detail.kelas.nama} + Form`}
            </span>
          )}
        </div>

        {loadError && (
          <div role="alert" className="border-2 border-[var(--saic-vermilion)] bg-[#FEF2F2] p-4 text-sm font-bold text-[var(--saic-vermilion)]">
            {loadError}
          </div>
        )}

        {detail && (
          <>
            <VideoGatePanel
              materiId={detail.id}
              token={session.token}
              platform={detail.platform}
              videoUrl={detail.video_url}
              progress={detail.progress}
              onUnlocked={() => setRefreshTick((t) => t + 1)}
            />

            {!gateOpened ? (
              <section className="flex items-center gap-4 border-2 border-dashed border-black bg-white p-8 text-sm">
                <Lock className="h-8 w-8 shrink-0 text-[var(--saic-marigold)]" />
                <div>
                  <h2 className="font-display text-xl font-extrabold uppercase">
                    {detail.mode_aktivitas === "form_only" ? "Form Pertanyaan Terkunci" : "Lab Interaktif & Form Pertanyaan Terkunci"}
                  </h2>
                  <p className="mt-1 text-[var(--saic-slate)]">
                    Tonton video {detail.platform} lewat tombol di atas, berikan Like, dan unggah screenshot bukti like untuk membuka tahap berikutnya.
                  </p>
                </div>
              </section>
            ) : (
              <>
                {isAdmin && detail.progress?.gate_status !== "unlocked" && (
                  <div className="border-2 border-black bg-[#EFF6FF] px-4 py-3 text-xs font-bold text-[#1E3A8A]">
                    Mode Admin: Lab Interaktif dan Form Evaluasi langsung terbuka tanpa perlu unggah bukti like (form bukti like di atas tetap dapat diuji jika diperlukan).
                  </div>
                )}
                {detail.mode_aktivitas === "lab_and_form" && (
                  <section className="space-y-3">
                    <div className="flex items-center justify-between">
                      <p className="text-xs font-extrabold tracking-wider uppercase text-[var(--saic-slate)]">
                        Tahap 2 · Workspace Praktikum Interaktif ({detail.kelas.nama})
                      </p>
                    </div>
                    <LabHost
                      labType={detail.kelas.lab_type}
                      materiId={detail.id}
                      token={session.token}
                      templateConfig={detail.template_config}
                      initialPayload={detail.submission?.lab_payload}
                      initialTool={detail.submission?.selected_tool}
                      initialDesignUrl={detail.submission?.design_url}
                      initialLampiranId={detail.submission?.lampiran_file_id}
                      onLabPayloadChange={setLabPayload}
                      onDesignStateChange={(next) => {
                        setLabPayload(next.lab_payload);
                        setSelectedTool(next.selected_tool);
                        setDesignUrl(next.design_url);
                        setLampiranFileId(next.lampiran_file_id);
                      }}
                    />
                  </section>
                )}

                <LessonSubmissionPanel
                  questions={detail.form_schema}
                  submission={detail.submission}
                  busy={submitting}
                  error={submitError}
                  onSubmit={handleSubmit}
                />
              </>
            )}
          </>
        )}
      </div>
    </main>
  );
}
