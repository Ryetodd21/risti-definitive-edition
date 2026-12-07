"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowLeft, Award, Download, Search, ShieldCheck } from "lucide-react";
import type { SertifikatRecord } from "@/lib/elearning-types";
import {
  ElearningApiError,
  fetchAuthorizedBlob,
  getLearnerSertifikat,
  saveElearningSession,
  useElearningSession,
  verifyPublicSertifikat,
} from "@/lib/elearning-api";

export default function ElearningSertifikatPage() {
  const session = useElearningSession();
  const [sertifikat, setSertifikat] = useState<SertifikatRecord | null>(null);
  const [downloading, setDownloading] = useState(false);
  const [dlError, setDlError] = useState("");

  const [kodeQuery, setKodeQuery] = useState("");
  const [verifyBusy, setVerifyBusy] = useState(false);
  const [verifyResult, setVerifyResult] = useState<{
    valid: boolean;
    kode: string;
    nama_peserta: string;
    nama_kelas: string;
    catatan: string;
    issued_at: number;
  } | null>(null);
  const [verifyError, setVerifyError] = useState("");

  useEffect(() => {
    if (!session) return;
    let active = true;
    getLearnerSertifikat(session.token)
      .then((res) => {
        if (active) setSertifikat(res.sertifikat);
      })
      .catch((cause) => {
        if (!active) return;
        if (cause instanceof ElearningApiError && cause.status === 401) {
          saveElearningSession(null);
          setDlError("Sesi login Anda berakhir, silakan masuk kembali melalui halaman E-Learning.");
        } else {
          setDlError(cause instanceof Error ? cause.message : "Gagal memuat E-Sertifikat.");
        }
      });
    return () => {
      active = false;
    };
  }, [session]);

  async function handleDownload() {
    if (!session) return;
    setDownloading(true);
    setDlError("");
    try {
      const { blob, filename } = await fetchAuthorizedBlob("/api/elearning/sertifikat/unduh", session.token);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (cause) {
      if (cause instanceof ElearningApiError && cause.status === 401) {
        saveElearningSession(null);
        setDlError("Sesi login Anda berakhir, silakan masuk kembali melalui halaman E-Learning.");
      } else {
        setDlError(cause instanceof Error ? cause.message : "Gagal mengunduh E-Sertifikat.");
      }
    } finally {
      setDownloading(false);
    }
  }

  async function handleVerify(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!kodeQuery.trim()) return;
    setVerifyBusy(true);
    setVerifyError("");
    setVerifyResult(null);
    try {
      const res = await verifyPublicSertifikat(kodeQuery);
      setVerifyResult(res);
    } catch (cause) {
      setVerifyError(cause instanceof Error ? cause.message : "Sertifikat tidak ditemukan.");
    } finally {
      setVerifyBusy(false);
    }
  }

  return (
    <main id="main-content" className="min-h-screen bg-[var(--saic-paper)] px-5 py-10 sm:px-8">
      <div className="mx-auto max-w-4xl space-y-8">
        <header className="border-b-2 border-black bg-white p-6">
          <Link href="/elearning" className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase text-[var(--saic-cyan)] hover:underline">
            <ArrowLeft className="h-4 w-4" /> Kembali ke E-Learning
          </Link>
          <h1 className="mt-2 font-display text-3xl font-extrabold uppercase">E-Sertifikat Kelulusan</h1>
          <p className="mt-1 text-sm text-[var(--saic-slate)]">
            E-Sertifikat diterbitkan dan diunggah oleh admin setelah seluruh materi wajib dan evaluasi Anda dinyatakan lulus.
          </p>
        </header>

        {dlError && (
          <div role="alert" className="border-2 border-[var(--saic-vermilion)] bg-[#FEF2F2] p-4 text-xs font-bold text-[var(--saic-vermilion)]">
            {dlError}{" "}
            <Link href="/elearning" className="ml-2 underline">
              Masuk kembali
            </Link>
          </div>
        )}

        {session && (
          <section className="border-2 border-black bg-white p-6">
            <h2 className="font-display text-xl font-extrabold uppercase">Sertifikat Anda ({session.user.name})</h2>
            {sertifikat ? (
              <div className="mt-4 flex flex-wrap items-center justify-between gap-4 border-2 border-black bg-[#DCFCE7] p-5">
                <div className="space-y-1">
                  <div className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase text-[#166534]">
                    <Award className="h-4 w-4" /> Diterbitkan · {sertifikat.kode}
                  </div>
                  <p className="text-lg font-extrabold">{sertifikat.nama_peserta}</p>
                  <p className="text-xs font-semibold text-black/80">
                    Kelas: {sertifikat.nama_kelas} · Tanggal: {new Date(sertifikat.issued_at * 1000).toLocaleDateString("id-ID")}
                  </p>
                  {sertifikat.catatan && <p className="text-xs text-black/70">{sertifikat.catatan}</p>}
                </div>
                <button
                  type="button"
                  disabled={downloading}
                  onClick={handleDownload}
                  className="inline-flex items-center gap-2 border-2 border-black bg-[var(--saic-yellow)] px-5 py-3 text-xs font-extrabold uppercase hover:bg-black hover:text-white disabled:opacity-50"
                >
                  <Download className="h-4 w-4" /> {downloading ? "Mengunduh…" : "Unduh E-Sertifikat"}
                </button>
              </div>
            ) : (
              <p className="mt-3 border border-black/20 bg-[var(--saic-paper)] p-4 text-sm text-[var(--saic-slate)]">
                Admin belum mengunggah E-Sertifikat untuk akun Anda. Selesaikan seluruh materi wajib dan tunggu verifikasi admin.
              </p>
            )}
          </section>
        )}

        <section className="border-2 border-black bg-white p-6">
          <p className="eyebrow-bar text-[var(--saic-cyan)]">Verifikasi Publik</p>
          <h2 className="mt-2 font-display text-2xl font-extrabold uppercase">Cek Keaslian Kode Sertifikat</h2>
          <form onSubmit={handleVerify} className="mt-4 flex flex-wrap gap-3">
            <input
              required
              value={kodeQuery}
              onChange={(e) => setKodeQuery(e.target.value)}
              placeholder="Contoh: CERT-RISTI-ABCD1234"
              className="flex-1 border-2 border-black px-3 py-2.5 font-mono text-sm"
            />
            <button
              type="submit"
              disabled={verifyBusy}
              className="inline-flex items-center gap-2 border-2 border-black bg-[var(--saic-cyan)] px-5 py-2.5 text-xs font-extrabold uppercase text-white hover:bg-black disabled:opacity-50"
            >
              <Search className="h-4 w-4" /> {verifyBusy ? "Mengecek…" : "Cek Kode"}
            </button>
          </form>

          {verifyError && <p role="alert" className="mt-4 text-sm font-bold text-[var(--saic-vermilion)]">{verifyError}</p>}

          {verifyResult && (
            <div className="mt-4 border-2 border-black bg-[#EFF6FF] p-4 text-sm">
              <div className="flex items-center gap-2 font-extrabold text-[#1E40AF] uppercase">
                <ShieldCheck className="h-5 w-5" /> Sertifikat Terverifikasi Sah
              </div>
              <dl className="mt-3 grid gap-2 sm:grid-cols-2">
                <div><dt className="text-xs text-[var(--saic-slate)]">Kode</dt><dd className="font-mono font-bold">{verifyResult.kode}</dd></div>
                <div><dt className="text-xs text-[var(--saic-slate)]">Nama Peserta</dt><dd className="font-bold">{verifyResult.nama_peserta}</dd></div>
                <div><dt className="text-xs text-[var(--saic-slate)]">Kelas</dt><dd className="font-bold">{verifyResult.nama_kelas}</dd></div>
                <div><dt className="text-xs text-[var(--saic-slate)]">Tanggal Terbit</dt><dd className="font-bold">{new Date(verifyResult.issued_at * 1000).toLocaleDateString("id-ID")}</dd></div>
              </dl>
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
