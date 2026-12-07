"use client";

import { useState } from "react";
import { CheckCircle2, Clock, Send, XCircle } from "lucide-react";
import type { FormQuestion, SubmissionRecord } from "@/lib/elearning-types";

export default function LessonSubmissionPanel({
  questions,
  submission,
  busy,
  error,
  onSubmit,
}: {
  questions: FormQuestion[];
  submission: SubmissionRecord | null;
  busy: boolean;
  error: string;
  onSubmit: (answers: Record<string, string | number>) => Promise<void>;
}) {
  const [answers, setAnswers] = useState<Record<string, string | number>>(
    () => submission?.form_answers || {},
  );

  const isLulus = submission?.status === "lulus";

  function setAnswer(qid: string, val: string | number) {
    setAnswers((prev) => ({ ...prev, [qid]: val }));
  }

  async function handleFormSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await onSubmit(answers);
  }

  return (
    <section className="border-2 border-black bg-white p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-black/15 pb-4">
        <div>
          <p className="eyebrow-bar text-[var(--saic-cyan)]">Tahap Akhir · Form Pertanyaan & Pengumpulan</p>
          <h2 className="mt-2 font-display text-2xl font-extrabold uppercase">
            Form Pertanyaan Materi
          </h2>
          <p className="mt-1 text-sm text-[var(--saic-slate)]">
            Jawaban teks, angka, dan pilihan ganda serta konfigurasi lab diverifikasi otomatis sebagai pratinjau nilai; keputusan kelulusan & cek gambar ditetapkan oleh admin.
          </p>
        </div>
        {submission && (
          <div className="flex flex-col items-end gap-1 text-right">
            <span
              className={`inline-flex items-center gap-1.5 border border-black px-3 py-1 text-xs font-extrabold uppercase ${
                submission.status === "lulus"
                  ? "bg-[#DCFCE7] text-[#166534]"
                  : submission.status === "revisi"
                    ? "bg-[#FEE2E2] text-[#991B1B]"
                    : "bg-[var(--saic-yellow)] text-black"
              }`}
            >
              {submission.status === "lulus" ? <CheckCircle2 className="h-3.5 w-3.5" /> : <Clock className="h-3.5 w-3.5" />}
              Status: {submission.status}
            </span>
            <span className="text-xs text-[var(--saic-slate)]">
              Skor Auto-Check: <b>{submission.auto_score ?? "Manual"}</b>
              {submission.final_score !== null && <> · Skor Final Admin: <b>{submission.final_score}</b></>}
            </span>
          </div>
        )}
      </div>

      {submission?.feedback && (
        <div className="mt-4 border-2 border-black bg-[var(--saic-paper)] p-4 text-sm">
          <strong>Feedback Admin:</strong> {submission.feedback}
        </div>
      )}

      <form onSubmit={handleFormSubmit} className="mt-5 space-y-5">
        {questions.length === 0 ? (
          <p className="border border-black/20 bg-[var(--saic-paper)] p-4 text-sm text-[var(--saic-slate)]">
            Tidak ada pertanyaan tambahan pada materi ini. Klik tombol kirim di bawah untuk mengumpulkan hasil lab / kehadiran Anda.
          </p>
        ) : (
          questions.map((q, idx) => (
            <div key={q.id} className="border border-black/20 bg-[var(--saic-paper)] p-4">
              <label className="block text-sm font-bold text-black">
                {idx + 1}. {q.question}{" "}
                <span className="ml-2 text-[11px] font-semibold uppercase text-[var(--saic-slate)]">
                  ({q.type})
                </span>
              </label>

              {q.type === "choice" && Array.isArray(q.options) ? (
                <div className="mt-3 grid gap-2 sm:grid-cols-2">
                  {q.options.map((opt) => (
                    <label
                      key={opt}
                      className={`flex cursor-pointer items-center gap-2 border px-3 py-2 text-sm ${
                        String(answers[q.id] ?? "") === opt
                          ? "border-black bg-[var(--saic-yellow)] font-bold"
                          : "border-black/25 bg-white"
                      }`}
                    >
                      <input
                        type="radio"
                        name={`q_${q.id}`}
                        value={opt}
                        disabled={isLulus}
                        checked={String(answers[q.id] ?? "") === opt}
                        onChange={() => setAnswer(q.id, opt)}
                      />
                      <span>{opt}</span>
                    </label>
                  ))}
                </div>
              ) : q.type === "number" ? (
                <input
                  type="number"
                  step="any"
                  required
                  disabled={isLulus}
                  value={answers[q.id] ?? ""}
                  onChange={(e) => setAnswer(q.id, e.target.value)}
                  placeholder="Masukkan angka"
                  className="mt-2 w-full max-w-xs border border-black/30 bg-white px-3 py-2 font-mono text-sm"
                />
              ) : q.type === "essay" ? (
                <textarea
                  rows={3}
                  required
                  disabled={isLulus}
                  value={String(answers[q.id] ?? "")}
                  onChange={(e) => setAnswer(q.id, e.target.value)}
                  placeholder="Tuliskan penjelasan Anda…"
                  className="mt-2 w-full border border-black/30 bg-white px-3 py-2 text-sm"
                />
              ) : (
                <input
                  type="text"
                  required
                  disabled={isLulus}
                  value={String(answers[q.id] ?? "")}
                  onChange={(e) => setAnswer(q.id, e.target.value)}
                  placeholder="Masukkan jawaban singkat"
                  className="mt-2 w-full border border-black/30 bg-white px-3 py-2 text-sm"
                />
              )}
            </div>
          ))
        )}

        {error && (
          <p role="alert" className="text-sm font-bold text-[var(--saic-vermilion)]">
            {error}
          </p>
        )}

        {!isLulus && (
          <button
            type="submit"
            disabled={busy}
            className="inline-flex items-center gap-2 border-2 border-black bg-[var(--saic-yellow)] px-6 py-3 text-sm font-extrabold uppercase transition hover:bg-black hover:text-white disabled:opacity-50"
          >
            <Send className="h-4 w-4" />
            {busy ? "Mengirim & Mengecek…" : submission ? "Kirim Ulang Jawaban & Lab" : "Kirim Jawaban & Lab"}
          </button>
        )}
      </form>

      {submission?.auto_check && (
        <div className="mt-6 border-t-2 border-black pt-5">
          <h3 className="text-xs font-extrabold uppercase tracking-wider text-[var(--saic-slate)]">
            Hasil Verifikasi Otomatis Terakhir ({submission.auto_check.auto_passed_count}/
            {submission.auto_check.auto_total_count} item otomatis lulus)
          </h3>
          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            {[...(submission.auto_check.lab_checks || []), ...(submission.auto_check.form_checks || [])].map((chk, idx) => (
              <div
                key={`${chk.id || chk.key || idx}`}
                className="flex items-start gap-2.5 border border-black/20 bg-[var(--saic-paper)] p-3 text-xs"
              >
                {chk.manual ? (
                  <Clock className="mt-0.5 h-4 w-4 shrink-0 text-[var(--saic-marigold)]" />
                ) : chk.passed ? (
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#15803D]" />
                ) : (
                  <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--saic-vermilion)]" />
                )}
                <div>
                  <p className="font-bold text-black">{chk.label || chk.question}</p>
                  <p className="mt-0.5 text-[var(--saic-slate)]">{chk.detail}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
