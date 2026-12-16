"use client";

import React, { use, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  faArrowLeft,
  faCalendarDays,
  faCheckCircle,
  faClipboardCheck,
  faClock,
  faLock,
  faSpinner,
  faUserCheck,
} from "@fortawesome/free-solid-svg-icons";
import { getPublicAbsenInfo, submitPublicAbsen } from "@/lib/api";
import type { AbsenItem, PublicAbsenInfo } from "@/lib/types";
import {
  BTN_MAROON,
  CARD_CLASS,
  FaIcon,
  FeedbackBanner,
  type FeedbackMessage,
  INPUT_CLASS,
  LABEL_CLASS,
  SELECT_CLASS,
  SkeletonBlock,
  StatusBadge,
  extractErrorMessage,
  formatDateId,
  formatEpochId,
} from "@/components/admin/AdminUI";

export default function PublicAbsenQrPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = use(params);

  const [loading, setLoading] = useState(true);
  const [info, setInfo] = useState<PublicAbsenInfo | null>(null);
  const [feedback, setFeedback] = useState<FeedbackMessage | null>(null);

  const [nama, setNama] = useState("");
  const [status, setStatus] = useState("hadir");
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState<AbsenItem | null>(null);

  const fetchInfo = useCallback(async () => {
    return getPublicAbsenInfo(token);
  }, [token]);

  async function handleRetry() {
    setLoading(true);
    setFeedback(null);
    try {
      const res = await fetchInfo();
      setInfo(res);
    } catch (err) {
      setFeedback({
        kind: "error",
        text: extractErrorMessage(
          err,
          "Tautan QR absensi tidak ditemukan atau sudah tidak berlaku.",
        ),
      });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let active = true;
    fetchInfo()
      .then((res) => {
        if (active) setInfo(res);
      })
      .catch((err: unknown) => {
        if (active) {
          setFeedback({
            kind: "error",
            text: extractErrorMessage(
              err,
              "Tautan QR absensi tidak ditemukan atau sudah tidak berlaku.",
            ),
          });
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [fetchInfo]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setFeedback(null);
    try {
      const created = await submitPublicAbsen(token, {
        nama: nama.trim(),
        status,
      });
      setSubmitted(created);
    } catch (err) {
      setFeedback({ kind: "error", text: extractErrorMessage(err) });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main
      id="main-content"
      className="admin-theme min-h-screen bg-stone-100 px-4 py-8 sm:py-14 flex items-center justify-center"
    >
      <div className="w-full max-w-md space-y-4">
        <div className={`${CARD_CLASS} overflow-hidden shadow-md`}>
          {/* Flat Solid Maroon Header (0 Gradients) */}
          <div className="border-b border-red-950 bg-red-900 px-5 py-5 text-white">
            <div className="flex items-center gap-2.5">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-red-950 text-red-50">
                <FaIcon icon={faClipboardCheck} className="h-4 w-4" />
              </span>
              <div>
                <p className="text-xs font-semibold tracking-wider text-red-200 uppercase">
                  Sekretariat Umum RisTI
                </p>
                <h1 className="text-base sm:text-lg font-bold">Presensi Kehadiran Mandiri</h1>
              </div>
            </div>
          </div>

          <div className="p-5 space-y-4">
            {loading ? (
              <div className="space-y-3" role="status" aria-label="Memuat informasi kegiatan">
                <SkeletonBlock className="h-5 w-3/4" />
                <SkeletonBlock className="h-4 w-1/2" />
                <SkeletonBlock className="h-16 w-full rounded-xl" />
                <SkeletonBlock className="h-10 w-full rounded-lg" />
                <SkeletonBlock className="h-10 w-full rounded-lg" />
              </div>
            ) : !info ? (
              <div className="space-y-4">
                <FeedbackBanner feedback={feedback} onRetry={() => void handleRetry()} />
                <Link
                  href="/"
                  className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-semibold text-red-900 hover:underline"
                >
                  <FaIcon icon={faArrowLeft} className="h-3.5 w-3.5" />
                  Kembali ke Beranda RisTI
                </Link>
              </div>
            ) : submitted ? (
              <div className="rounded-xl border border-emerald-300 bg-emerald-50 p-5 text-center space-y-2.5">
                <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-700 text-white">
                  <FaIcon icon={faCheckCircle} className="h-5 w-5" />
                </div>
                <h2 className="text-base sm:text-lg font-bold text-emerald-950">
                  Kehadiran Berhasil Tercatat
                </h2>
                <p className="text-xs sm:text-sm text-emerald-900">
                  Terima kasih, <strong>{submitted.nama}</strong>. Status kehadiran Anda tercatat
                  pada pukul <strong>{submitted.waktu} WIB</strong>.
                </p>
                <div className="pt-1">
                  <StatusBadge status={submitted.status} />
                </div>
              </div>
            ) : (
              <>
                <div className="rounded-xl border border-stone-200 bg-stone-50 p-3.5 space-y-1.5">
                  <div className="flex items-start justify-between gap-2">
                    <h2 className="text-sm sm:text-base font-bold text-stone-900">
                      {info.kegiatan_nama}
                    </h2>
                    <span
                      className={`shrink-0 rounded-md border px-2.5 py-0.5 text-xs font-semibold ${
                        info.terbuka
                          ? "border-emerald-300 bg-emerald-50 text-emerald-900"
                          : "border-stone-300 bg-stone-200 text-stone-700"
                      }`}
                    >
                      {info.terbuka ? "Dibuka" : "Ditutup"}
                    </span>
                  </div>
                  <p className="inline-flex items-center gap-1.5 text-xs sm:text-[13px] text-stone-700">
                    <FaIcon icon={faCalendarDays} className="h-3.5 w-3.5 text-red-900" />
                    {formatDateId(info.tanggal)}
                    {info.jam_mulai
                      ? ` · ${info.jam_mulai}${info.jam_selesai ? `–${info.jam_selesai}` : ""} WIB`
                      : ""}
                  </p>
                  <p className="block text-xs text-stone-600">
                    <FaIcon icon={faClock} className="mr-1.5 h-3 w-3 text-red-900" />
                    Batas presensi: {formatEpochId(info.berlaku_sampai_epoch)}
                  </p>
                </div>

                <FeedbackBanner feedback={feedback} onDismiss={() => setFeedback(null)} />

                {!info.terbuka ? (
                  <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-xs sm:text-sm text-amber-950 flex items-start gap-2.5">
                    <FaIcon icon={faLock} className="mt-0.5 h-4 w-4 text-amber-800" />
                    <div>
                      <p className="font-bold">Jendela Presensi Tidak Aktif</p>
                      <p className="mt-0.5 text-amber-900">
                        Presensi dibuka mulai {formatEpochId(info.dibuka_pada_epoch)} hingga{" "}
                        {formatEpochId(info.berlaku_sampai_epoch)}. Silakan hubungi Sekretaris
                        Umum bila memerlukan pencatatan susulan.
                      </p>
                    </div>
                  </div>
                ) : (
                  <form onSubmit={handleSubmit} className="space-y-3.5">
                    <div>
                      <label htmlFor="absen-qr-nama" className={LABEL_CLASS}>
                        Nama Lengkap Peserta *
                      </label>
                      <input
                        id="absen-qr-nama"
                        required
                        autoFocus
                        minLength={2}
                        maxLength={120}
                        value={nama}
                        onChange={(e) => setNama(e.target.value)}
                        placeholder="Masukkan nama lengkap sesuai daftar..."
                        className={INPUT_CLASS}
                      />
                      <p className="mt-1 text-xs text-stone-500">
                        Setiap nama hanya dapat dikirim satu kali pada kegiatan ini.
                      </p>
                    </div>
                    <div>
                      <label htmlFor="absen-qr-status" className={LABEL_CLASS}>
                        Keterangan Kehadiran
                      </label>
                      <select
                        id="absen-qr-status"
                        value={status}
                        onChange={(e) => setStatus(e.target.value)}
                        className={SELECT_CLASS}
                      >
                        <option value="hadir">Hadir</option>
                        <option value="izin">Izin</option>
                        <option value="sakit">Sakit</option>
                      </select>
                    </div>
                    <button
                      type="submit"
                      disabled={submitting}
                      className={`${BTN_MAROON} w-full`}
                    >
                      {submitting ? (
                        <FaIcon icon={faSpinner} spin className="h-4 w-4" />
                      ) : (
                        <FaIcon icon={faUserCheck} className="h-4 w-4" />
                      )}
                      Kirim Presensi Kehadiran
                    </button>
                  </form>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </main>
  );
}
