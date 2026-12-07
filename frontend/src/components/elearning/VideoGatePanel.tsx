"use client";

import { useEffect, useRef, useState } from "react";
import { CheckCircle2, ExternalLink, Heart, Lock, ShieldAlert, Upload } from "lucide-react";
import type { ProgressRecord, VideoPlatform } from "@/lib/elearning-types";
import { unlockMateriWithProof } from "@/lib/elearning-api";
import AuthImage from "./AuthImage";

function extractEmbedUrl(platform: VideoPlatform, rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl);
    if (platform === "instagram") {
      const m = parsed.pathname.match(/\/(p|reel|tv)\/([^/]+)/i);
      if (m) return `https://www.instagram.com/${m[1]}/${m[2]}/embed`;
    } else if (platform === "tiktok") {
      const m = parsed.pathname.match(/\/video\/(\d+)/i);
      if (m) return `https://www.tiktok.com/embed/v2/${m[1]}`;
    }
  } catch {
    return null;
  }
  return null;
}

export default function VideoGatePanel({
  materiId,
  token,
  platform,
  videoUrl,
  progress,
  onUnlocked,
}: {
  materiId: number;
  token: string;
  platform: VideoPlatform;
  videoUrl: string;
  progress: ProgressRecord | null;
  onUnlocked: (next: ProgressRecord) => void;
}) {
  const [socialUsername, setSocialUsername] = useState(progress?.social_username || "");
  const [file, setFile] = useState<File | null>(null);
  const [previewLocal, setPreviewLocal] = useState<string>("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [showEmbed, setShowEmbed] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!previewLocal) return;
    return () => URL.revokeObjectURL(previewLocal);
  }, [previewLocal]);

  const embedUrl = extractEmbedUrl(platform, videoUrl);
  const platformName = platform === "instagram" ? "Instagram" : "TikTok";
  const gateStatus = progress?.gate_status || "locked";
  const proofStatus = progress?.proof_status || "pending";

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!file) {
      setError("Pilih screenshot bukti like (PNG/JPG/JPEG) terlebih dahulu.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const updated = await unlockMateriWithProof(token, materiId, file, socialUsername);
      onUnlocked(updated);
      setFile(null);
      setPreviewLocal("");
      if (fileInputRef.current) fileInputRef.current.value = "";
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Gagal mengunggah bukti like.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="border-2 border-black bg-white p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-black/15 pb-4">
        <div>
          <p className="eyebrow-bar text-[var(--saic-cyan)]">Tahap 1 · Video {platformName} & Bukti Like</p>
          <h2 className="mt-2 font-display text-2xl font-extrabold uppercase">
            Tonton Video & Unggah Bukti Like
          </h2>
          <p className="mt-1 text-sm text-[var(--saic-slate)]">
            Buka materi melalui aplikasi/web resmi {platformName}, berikan <strong>Like</strong>, lalu unggah screenshot bukti like untuk mencatat absensi dan membuka tugas.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {gateStatus === "unlocked" && (
            <span className="inline-flex items-center gap-1.5 border border-black bg-[#DCFCE7] px-3 py-1.5 text-xs font-extrabold uppercase text-[#166534]">
              <CheckCircle2 className="h-4 w-4" />
              Terbuka · {proofStatus === "approved" ? "Bukti Disetujui Admin" : "Menunggu Cek Manual Admin"}
            </span>
          )}
          {gateStatus === "locked" && (
            <span className="inline-flex items-center gap-1.5 border border-black bg-[var(--saic-yellow)] px-3 py-1.5 text-xs font-extrabold uppercase">
              <Lock className="h-4 w-4" />
              Terkunci
            </span>
          )}
          {gateStatus === "rejected" && (
            <span className="inline-flex items-center gap-1.5 border border-black bg-[#FEE2E2] px-3 py-1.5 text-xs font-extrabold uppercase text-[#991B1B]">
              <ShieldAlert className="h-4 w-4" />
              Bukti Ditolak Admin
            </span>
          )}
        </div>
      </div>

      {gateStatus === "rejected" && progress?.audit_note && (
        <div role="alert" className="mt-4 border-2 border-[#991B1B] bg-[#FEF2F2] p-4 text-sm text-[#991B1B]">
          <strong>Catatan Admin:</strong> {progress.audit_note}. Silakan unggah ulang screenshot bukti like yang jelas.
        </div>
      )}

      <div className="mt-5 grid gap-6 lg:grid-cols-[1.1fr_1fr]">
        <div className="space-y-4">
          <div className="border-2 border-black bg-[var(--saic-paper)] p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-[var(--saic-slate)]">
                  Sumber Resmi ({platformName})
                </p>
                <p className="mt-1 break-all text-xs font-mono text-black/80">{videoUrl}</p>
              </div>
              <a
                href={videoUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 border-2 border-black bg-[var(--saic-yellow)] px-4 py-2.5 text-xs font-extrabold uppercase transition hover:bg-black hover:text-white"
              >
                <ExternalLink className="h-4 w-4" />
                Buka di {platformName} Resmi
              </a>
            </div>
            <p className="mt-3 text-xs leading-relaxed text-[var(--saic-slate)]">
              Sebagian browser atau akun {platformName} membatasi tampilan embed pihak ketiga. Anda disarankan membuka langsung di aplikasi/web resmi {platformName} agar tombol Like berfungsi normal.
            </p>
            {embedUrl && (
              <div className="mt-3">
                <button
                  type="button"
                  onClick={() => setShowEmbed((prev) => !prev)}
                  className="text-xs font-bold underline"
                >
                  {showEmbed ? "Sembunyikan pratinjau embed" : "Coba tampilkan embed ringan di sini"}
                </button>
                {showEmbed && (
                  <div className="mt-3 overflow-hidden border border-black bg-black">
                    <iframe
                      title={`Video ${platformName}`}
                      src={embedUrl}
                      className="h-[440px] w-full"
                      allow="encrypted-media"
                    />
                  </div>
                )}
              </div>
            )}
          </div>

          {progress?.absen_at && (
            <div className="border border-black/30 bg-white px-4 py-3 text-xs">
              <strong>Absensi Materi Tercatat:</strong>{" "}
              {new Date(progress.absen_at * 1000).toLocaleString("id-ID")}
            </div>
          )}
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 border-2 border-black bg-[var(--saic-paper)] p-4">
          <div className="flex items-center gap-2 text-sm font-extrabold uppercase">
            <Heart className="h-4 w-4 text-[var(--saic-vermilion)]" />
            Unggah Screenshot Bukti Like
          </div>

          <label className="grid gap-1 text-xs font-bold uppercase">
            Username {platformName} (Opsional)
            <input
              type="text"
              value={socialUsername}
              onChange={(e) => setSocialUsername(e.target.value)}
              placeholder="@username_anda"
              className="border border-black/30 bg-white px-3 py-2 text-sm font-normal"
            />
          </label>

          <label className="grid gap-1 text-xs font-bold uppercase">
            Screenshot Bukti Like (PNG / JPG, maks 2 MB)
            <input
              ref={fileInputRef}
              type="file"
              accept="image/png,image/jpeg,image/jpg"
              onChange={(e) => {
                const picked = e.target.files?.[0] || null;
                setFile(picked);
                setPreviewLocal(picked ? URL.createObjectURL(picked) : "");
              }}
              className="border border-black/30 bg-white p-2 text-xs font-normal"
            />
          </label>

          {previewLocal && (
            <div>
              <p className="mb-1 text-[11px] font-bold uppercase text-[var(--saic-slate)]">Pratinjau Unggahan Baru</p>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={previewLocal} alt="Pratinjau screenshot baru" className="max-h-48 border border-black object-contain" />
            </div>
          )}

          {!previewLocal && progress?.like_proof_file_id && (
            <div>
              <p className="mb-1 text-[11px] font-bold uppercase text-[var(--saic-slate)]">Bukti Terunggah Sebelumnya</p>
              <AuthImage
                url={`/api/elearning/files/${progress.like_proof_file_id}`}
                token={token}
                alt="Bukti like terunggah"
                className="max-h-48 border border-black object-contain"
              />
            </div>
          )}

          {error && (
            <p role="alert" className="text-xs font-bold text-[var(--saic-vermilion)]">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={busy}
            className="inline-flex w-full items-center justify-center gap-2 border-2 border-black bg-[var(--saic-cyan)] px-4 py-2.5 text-xs font-extrabold uppercase text-white transition hover:bg-black disabled:opacity-50"
          >
            <Upload className="h-4 w-4" />
            {busy ? "Mengunggah…" : gateStatus === "unlocked" ? "Perbarui Bukti Like" : "Kirim Bukti & Buka Materi"}
          </button>
        </form>
      </div>
    </section>
  );
}
