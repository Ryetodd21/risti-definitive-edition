"use client";

import React, { useEffect, useState } from "react";
import type { IconDefinition } from "@fortawesome/free-solid-svg-icons";
import {
  faArrowRotateRight,
  faCheck,
  faCheckCircle,
  faCircleExclamation,
  faCircleInfo,
  faCopy,
  faFolderOpen,
  faSpinner,
  faTriangleExclamation,
  faXmark,
} from "@fortawesome/free-solid-svg-icons";
import { BackendApiError, fetchAuthorizedBlobClient } from "@/lib/api";

// ---------------------------------------------------------------------------
// FontAwesome Official SVG Renderer (0 emoji, 0 FOUC, React 19 safe)
// ---------------------------------------------------------------------------

export function FaIcon({
  icon,
  className = "h-4 w-4",
  spin = false,
  title,
}: {
  icon: IconDefinition;
  className?: string;
  spin?: boolean;
  title?: string;
}) {
  const [width, height, , , svgPathData] = icon.icon;
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox={`0 0 ${width} ${height}`}
      fill="currentColor"
      aria-hidden={title ? undefined : true}
      role={title ? "img" : undefined}
      className={`inline-block shrink-0 select-none ${spin ? "animate-spin" : ""} ${className}`}
    >
      {title ? <title>{title}</title> : null}
      {Array.isArray(svgPathData) ? (
        svgPathData.map((d, idx) => (
          <path key={idx} d={d} className={idx === 0 ? "opacity-40" : undefined} />
        ))
      ) : (
        <path d={svgPathData} />
      )}
    </svg>
  );
}

// ---------------------------------------------------------------------------
// Volatile In-Memory Cache (Stale-While-Revalidate for Instant Tab Switching)
// Wiped immediately on logout / idle lock / 401 for strict security.
// ---------------------------------------------------------------------------

const VOLATILE_CACHE = new Map<string, unknown>();

export function getAdminCache<T>(key: string): T | null {
  return (VOLATILE_CACHE.get(key) as T | undefined) ?? null;
}

export function setAdminCache<T>(key: string, value: T): void {
  VOLATILE_CACHE.set(key, value);
}

export function clearAdminCache(): void {
  VOLATILE_CACHE.clear();
}

// ---------------------------------------------------------------------------
// Keyboard Shortcut Hook (HCI Factor: Flexibility & Efficiency — "/" or Ctrl+K)
// ---------------------------------------------------------------------------

export function useSearchShortcut(inputRef: React.RefObject<HTMLInputElement | null>): void {
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable);

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        inputRef.current?.focus();
        return;
      }
      if (!isTyping && e.key === "/" && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        inputRef.current?.focus();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [inputRef]);
}

// ---------------------------------------------------------------------------
// Helpers (Formatting, Security Validation, HCI Error Diagnosis, Downloads)
// ---------------------------------------------------------------------------

export function todayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function currentYearMonth(): string {
  return todayIsoDate().slice(0, 7);
}

export function formatDateId(iso: string | null | undefined): string {
  if (!iso) return "—";
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso.trim());
  if (!match) return iso;
  const months = [
    "Jan",
    "Feb",
    "Mar",
    "Apr",
    "Mei",
    "Jun",
    "Jul",
    "Agu",
    "Sep",
    "Okt",
    "Nov",
    "Des",
  ];
  const mIdx = Number(match[2]) - 1;
  return `${Number(match[3])} ${months[mIdx] ?? match[2]} ${match[1]}`;
}

export function formatEpochId(epochSeconds: number | null | undefined): string {
  if (!epochSeconds) return "—";
  try {
    return new Date(epochSeconds * 1000).toLocaleString("id-ID", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return "—";
  }
}

const DEFAULT_ALLOWED_UPLOAD_EXTS = [
  "pdf",
  "png",
  "jpg",
  "jpeg",
  "webp",
  "docx",
  "xlsx",
  "csv",
];

export function validateUploadFile(
  file: File | null,
  maxMb = 10,
  allowedExts: string[] = DEFAULT_ALLOWED_UPLOAD_EXTS,
): string | null {
  if (!file) return null;
  if (file.size <= 0) {
    return "Berkas kosong (0 byte). Pilih berkas yang valid.";
  }
  const maxBytes = maxMb * 1024 * 1024;
  if (file.size > maxBytes) {
    return `Ukuran berkas melebihi batas maksimum ${maxMb} MB.`;
  }
  const ext = file.name.split(".").pop()?.trim().toLowerCase() ?? "";
  if (!ext || !allowedExts.includes(ext)) {
    return `Format berkas .${ext || "?"} tidak diizinkan. Gunakan: ${allowedExts.join(", ").toUpperCase()}.`;
  }
  return null;
}

export function extractErrorMessage(
  err: unknown,
  fallback = "Terjadi kesalahan saat memproses permintaan.",
): string {
  if (err instanceof BackendApiError) {
    if (err.status === 502 || err.status === 503) {
      return "Layanan server belum terhubung (502/503). Pastikan backend Rust aktif dan coba lagi.";
    }
    if (err.status === 413) {
      return "Ukuran data atau berkas melampaui batas keamanan server (maksimum 10 MB).";
    }
    if (err.status === 429) {
      return "Terlalu banyak permintaan dalam waktu singkat. Tunggu beberapa saat sebelum mencoba lagi.";
    }
    if (err.status === 403) {
      return "Akses ditolak: peran akun Anda tidak memiliki izin untuk tindakan ini.";
    }
    const fieldNote =
      err.fields && err.fields.length > 0 ? ` (Periksa kolom: ${err.fields.join(", ")})` : "";
    return `${err.message}${fieldNote}`;
  }
  if (err instanceof Error && err.message) return err.message;
  return fallback;
}

export function isUnauthorizedError(err: unknown): boolean {
  return err instanceof BackendApiError && err.status === 401;
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export async function downloadProtectedAdminFile(
  token: string,
  fileId: number,
  fallbackName = `berkas-${fileId}`,
): Promise<void> {
  const { blob, filename } = await fetchAuthorizedBlobClient(`/api/admin/files/${fileId}`, token);
  triggerBlobDownload(blob, filename === "berkas" ? fallbackName : filename);
}

export function extractTemplateVariables(isi: string): string[] {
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

// ---------------------------------------------------------------------------
// Flat Solid Maroon Red Design System (0 Gradients, HCI 40px Touch Targets)
// ---------------------------------------------------------------------------

export const INPUT_CLASS =
  "min-h-10 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm sm:text-[15px] text-stone-900 placeholder:text-stone-400 transition-colors focus:border-red-900 focus:outline-none focus:ring-2 focus:ring-red-900/20 disabled:cursor-not-allowed disabled:bg-stone-100 disabled:text-stone-500";

export const SELECT_CLASS =
  "min-h-10 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm sm:text-[15px] text-stone-900 transition-colors focus:border-red-900 focus:outline-none focus:ring-2 focus:ring-red-900/20 disabled:cursor-not-allowed disabled:bg-stone-100";

export const LABEL_CLASS =
  "block text-xs sm:text-[13px] font-semibold text-stone-800 mb-1";

export const BTN_MAROON =
  "inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-red-900 bg-red-900 px-3.5 py-2 text-sm sm:text-[15px] font-semibold text-white transition-colors hover:bg-red-800 active:bg-red-950 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-900 disabled:cursor-not-allowed disabled:opacity-55";

export const BTN_SECONDARY =
  "inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-stone-300 bg-white px-3.5 py-2 text-sm sm:text-[15px] font-semibold text-stone-800 transition-colors hover:border-red-900 hover:bg-red-50 hover:text-red-950 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-900 disabled:cursor-not-allowed disabled:opacity-55";

export const BTN_GHOST_MAROON =
  "inline-flex min-h-8 items-center justify-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs sm:text-[13px] font-semibold text-red-900 transition-colors hover:bg-red-50 active:bg-red-100 focus-visible:outline-2 focus-visible:outline-red-900 disabled:cursor-not-allowed disabled:opacity-50";

export const BTN_DANGER_OUTLINE =
  "inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg border border-rose-300 bg-rose-50 px-3 py-1.5 text-xs sm:text-[13px] font-semibold text-rose-900 transition-colors hover:bg-rose-100 focus-visible:outline-2 focus-visible:outline-rose-800 disabled:cursor-not-allowed disabled:opacity-50";

export const CARD_CLASS =
  "rounded-xl border border-stone-200 bg-white";

// ---------------------------------------------------------------------------
// 1-Click Copy Badge (HCI Efficiency for Letter & Agenda Numbers)
// ---------------------------------------------------------------------------

export function CopyCodeBadge({ code }: { code: string }) {
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // Clipboard API unavailable in non-secure context; ignore silently.
    }
  }

  return (
    <button
      type="button"
      onClick={() => void handleCopy()}
      title="Klik untuk menyalin nomor"
      className="inline-flex items-center gap-1.5 rounded-md border border-red-200 bg-red-50 px-2 py-0.5 font-mono text-xs sm:text-[13px] font-bold text-red-900 transition-colors hover:border-red-900 hover:bg-red-100"
    >
      <span>{code}</span>
      <FaIcon icon={copied ? faCheck : faCopy} className="h-3 w-3" />
    </button>
  );
}

// ---------------------------------------------------------------------------
// Status Badges (Flat Solid Semantic Colors, High Contrast)
// ---------------------------------------------------------------------------

const STATUS_TONE_MAP: Record<string, string> = {
  // Proker & Kegiatan
  rencana: "border-amber-300 bg-amber-50 text-amber-900",
  berjalan: "border-red-300 bg-red-50 text-red-900",
  selesai: "border-emerald-300 bg-emerald-50 text-emerald-900",
  batal: "border-stone-300 bg-stone-100 text-stone-700",
  // Surat Masuk & Keluar
  baru: "border-red-300 bg-red-50 text-red-900",
  diproses: "border-amber-300 bg-amber-50 text-amber-900",
  diarsipkan: "border-stone-300 bg-stone-100 text-stone-700",
  draf: "border-amber-300 bg-amber-50 text-amber-900",
  terkirim: "border-emerald-300 bg-emerald-50 text-emerald-900",
  // Absensi
  hadir: "border-emerald-300 bg-emerald-50 text-emerald-900",
  izin: "border-sky-300 bg-sky-50 text-sky-900",
  sakit: "border-amber-300 bg-amber-50 text-amber-900",
  alpa: "border-rose-300 bg-rose-50 text-rose-900",
  // Inventaris & Pedoman
  baik: "border-emerald-300 bg-emerald-50 text-emerald-900",
  rusak: "border-amber-300 bg-amber-50 text-amber-900",
  hilang: "border-rose-300 bg-rose-50 text-rose-900",
  berlaku: "border-red-300 bg-red-50 text-red-900",
  arsip: "border-stone-300 bg-stone-100 text-stone-700",
  // Mutasi inventaris
  tambah: "border-emerald-300 bg-emerald-50 text-emerald-900",
  pinjam: "border-red-300 bg-red-50 text-red-900",
  kembali: "border-sky-300 bg-sky-50 text-sky-900",
  ubah_kondisi: "border-amber-300 bg-amber-50 text-amber-900",
};

export function StatusBadge({
  status,
  label,
}: {
  status: string;
  label?: string;
}) {
  const key = status.trim().toLowerCase();
  const tone = STATUS_TONE_MAP[key] ?? "border-stone-300 bg-stone-100 text-stone-800";
  const text = label ?? key.replace(/_/g, " ");
  return (
    <span
      className={`inline-flex items-center rounded-md border px-2.5 py-0.5 text-xs sm:text-[13px] font-semibold capitalize ${tone}`}
    >
      {text}
    </span>
  );
}

// ---------------------------------------------------------------------------
// Feedback Banner (HCI Factor #9: Clear Diagnosis + Optional Retry Recovery)
// ---------------------------------------------------------------------------

export interface FeedbackMessage {
  kind: "success" | "error" | "info" | "warning";
  text: string;
}

export function FeedbackBanner({
  feedback,
  onDismiss,
  onRetry,
}: {
  feedback: FeedbackMessage | null;
  onDismiss?: () => void;
  onRetry?: () => void;
}) {
  if (!feedback) return null;
  const styles = {
    success: {
      box: "border-emerald-300 bg-emerald-50 text-emerald-950",
      icon: faCheckCircle,
      iconColor: "text-emerald-700",
    },
    error: {
      box: "border-rose-300 bg-rose-50 text-rose-950",
      icon: faCircleExclamation,
      iconColor: "text-rose-800",
    },
    warning: {
      box: "border-amber-300 bg-amber-50 text-amber-950",
      icon: faTriangleExclamation,
      iconColor: "text-amber-800",
    },
    info: {
      box: "border-red-200 bg-red-50 text-red-950",
      icon: faCircleInfo,
      iconColor: "text-red-900",
    },
  }[feedback.kind];

  return (
    <div
      role={feedback.kind === "error" ? "alert" : "status"}
      className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 text-sm sm:text-[15px] ${styles.box}`}
    >
      <div className="flex items-start gap-2.5">
        <FaIcon icon={styles.icon} className={`mt-0.5 h-4 w-4 ${styles.iconColor}`} />
        <p className="font-medium leading-snug">{feedback.text}</p>
      </div>
      <div className="flex items-center gap-2">
        {onRetry && feedback.kind === "error" ? (
          <button
            type="button"
            onClick={onRetry}
            className="inline-flex items-center gap-1.5 rounded-md border border-rose-400 bg-white px-2.5 py-1 text-xs font-bold text-rose-900 hover:bg-rose-100"
          >
            <FaIcon icon={faArrowRotateRight} className="h-3 w-3" />
            Coba Lagi
          </button>
        ) : null}
        {onDismiss ? (
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Tutup pesan"
            className="rounded-md p-1.5 opacity-75 transition-colors hover:bg-black/5 hover:opacity-100"
          >
            <FaIcon icon={faXmark} className="h-3.5 w-3.5" />
          </button>
        ) : null}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Empty State & Section Header (HCI Visibility of System Status)
// ---------------------------------------------------------------------------

export function SectionHeader({
  icon,
  title,
  description,
  refreshing = false,
  actions,
}: {
  icon: IconDefinition;
  title: string;
  description: string;
  refreshing?: boolean;
  actions?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex items-start gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-red-900 text-white">
          <FaIcon icon={icon} className="h-4 w-4 sm:h-5 sm:w-5" />
        </div>
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-lg sm:text-xl lg:text-2xl font-bold tracking-tight text-stone-900">
              {title}
            </h2>
            {refreshing ? (
              <span className="inline-flex items-center gap-1.5 rounded-md border border-red-200 bg-red-50 px-2 py-0.5 text-xs font-semibold text-red-900">
                <FaIcon icon={faSpinner} spin className="h-3 w-3" />
                Menyinkronkan...
              </span>
            ) : null}
          </div>
          <p className="mt-0.5 text-xs sm:text-sm text-stone-600">{description}</p>
        </div>
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}

export function EmptyState({
  icon = faFolderOpen,
  title,
  description,
  action,
}: {
  icon?: IconDefinition;
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-stone-300 bg-stone-50 px-5 py-10 text-center">
      <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-red-50 text-red-900 border border-red-200">
        <FaIcon icon={icon} className="h-5 w-5" />
      </div>
      <h3 className="mt-3 text-sm sm:text-base font-bold text-stone-900">{title}</h3>
      <p className="mt-1 max-w-md text-xs sm:text-sm text-stone-600">{description}</p>
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Accessible Modal Dialog & Confirmation Modal (Flat Solid Maroon Header)
// ---------------------------------------------------------------------------

export function ModalDialog({
  open,
  title,
  subtitle,
  icon,
  maxWidthClass = "max-w-xl",
  onClose,
  children,
}: {
  open: boolean;
  title: string;
  subtitle?: string;
  icon?: IconDefinition;
  maxWidthClass?: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="admin-theme fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-stone-950/60 p-3 sm:p-5 overscroll-contain"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={`my-auto flex max-h-[88vh] w-full ${maxWidthClass} flex-col overflow-hidden rounded-2xl border border-stone-300 bg-white shadow-xl`}
      >
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-red-950 bg-red-900 px-4 py-3.5 sm:px-5 text-white">
          <div className="flex items-center gap-2.5">
            {icon ? (
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-red-950 text-red-50">
                <FaIcon icon={icon} className="h-4 w-4" />
              </span>
            ) : null}
            <div>
              <h3 className="text-base sm:text-lg font-bold leading-snug">{title}</h3>
              {subtitle ? (
                <p className="text-xs sm:text-[13px] text-red-100">{subtitle}</p>
              ) : null}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup jendela (Esc)"
            className="rounded-lg p-1.5 text-red-100 transition-colors hover:bg-red-800 hover:text-white"
          >
            <FaIcon icon={faXmark} className="h-4 w-4" />
          </button>
        </div>
        <div className="admin-scroll overflow-y-auto overscroll-contain p-4 sm:p-5">
          {children}
        </div>
      </div>
    </div>
  );
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = "Ya, Lanjutkan",
  busy = false,
  danger = true,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  busy?: boolean;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <ModalDialog
      open={open}
      title={title}
      icon={faTriangleExclamation}
      maxWidthClass="max-w-md"
      onClose={busy ? () => {} : onCancel}
    >
      <p className="text-sm sm:text-[15px] leading-relaxed text-stone-700">{description}</p>
      <div className="mt-5 flex flex-wrap items-center justify-end gap-2.5">
        <button type="button" disabled={busy} onClick={onCancel} className={BTN_SECONDARY}>
          Batal
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={onConfirm}
          className={
            danger
              ? "inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-rose-800 bg-rose-700 px-4 py-2 text-sm sm:text-[15px] font-semibold text-white transition-colors hover:bg-rose-800 disabled:opacity-55"
              : BTN_MAROON
          }
        >
          {busy ? <FaIcon icon={faSpinner} spin className="h-4 w-4" /> : null}
          {confirmLabel}
        </button>
      </div>
    </ModalDialog>
  );
}

// ---------------------------------------------------------------------------
// Flat Solid Skeleton Loading Components (0 Gradients)
// ---------------------------------------------------------------------------

export function SkeletonBlock({ className = "h-4 w-full" }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={`animate-pulse rounded-md bg-stone-200 ${className}`}
    />
  );
}

export function StatCardsSkeleton({ count = 4 }: { count?: number }) {
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {Array.from({ length: count }).map((_, idx) => (
        <div key={idx} className={`${CARD_CLASS} p-4`}>
          <div className="flex items-center justify-between">
            <SkeletonBlock className="h-3.5 w-28" />
            <SkeletonBlock className="h-9 w-9 rounded-lg" />
          </div>
          <SkeletonBlock className="mt-3 h-7 w-20" />
          <SkeletonBlock className="mt-2.5 h-3 w-36" />
        </div>
      ))}
    </div>
  );
}

export function TableSkeleton({
  rows = 5,
  cols = 5,
}: {
  rows?: number;
  cols?: number;
}) {
  return (
    <div className={`${CARD_CLASS} overflow-hidden`} role="status" aria-label="Memuat data tabel">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-stone-200 bg-stone-50 px-4 py-3">
        <SkeletonBlock className="h-10 w-full sm:w-64 rounded-lg" />
        <div className="flex gap-2">
          <SkeletonBlock className="h-10 w-28 rounded-lg" />
          <SkeletonBlock className="h-10 w-28 rounded-lg" />
        </div>
      </div>
      <div className="divide-y divide-stone-100 p-4 space-y-3">
        {Array.from({ length: rows }).map((_, rIdx) => (
          <div
            key={rIdx}
            className="grid gap-3 pt-3 first:pt-0"
            style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}
          >
            {Array.from({ length: cols }).map((__, cIdx) => (
              <SkeletonBlock
                key={cIdx}
                className={`h-4 ${cIdx === 0 ? "w-4/5" : cIdx === cols - 1 ? "w-1/2 ml-auto" : "w-3/4"}`}
              />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

export function OverviewSkeleton() {
  return (
    <div className="space-y-5" role="status" aria-label="Memuat ringkasan dashboard">
      <StatCardsSkeleton count={4} />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className={`${CARD_CLASS} p-4 sm:p-5 lg:col-span-2 space-y-4`}>
          <div className="flex items-center justify-between">
            <SkeletonBlock className="h-5 w-44" />
            <SkeletonBlock className="h-9 w-36 rounded-lg" />
          </div>
          <div className="grid grid-cols-7 gap-2">
            {Array.from({ length: 28 }).map((_, i) => (
              <SkeletonBlock key={i} className="h-14 rounded-lg" />
            ))}
          </div>
        </div>
        <div className={`${CARD_CLASS} p-4 sm:p-5 space-y-3.5`}>
          <SkeletonBlock className="h-5 w-40" />
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="rounded-lg border border-stone-100 p-3 space-y-2">
              <SkeletonBlock className="h-4 w-3/4" />
              <SkeletonBlock className="h-3 w-1/2" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function AdminShellSkeleton() {
  return (
    <div
      className="admin-theme flex min-h-screen bg-stone-100"
      role="status"
      aria-label="Memuat Dashboard Administrasi RisTI"
    >
      <aside className="hidden w-64 shrink-0 flex-col bg-red-950 p-4 lg:flex">
        <div className="flex items-center gap-3 pb-6">
          <div className="h-10 w-10 animate-pulse rounded-xl bg-red-900" />
          <div className="space-y-2 flex-1">
            <div className="h-4 w-28 animate-pulse rounded bg-red-900" />
            <div className="h-3 w-20 animate-pulse rounded bg-red-900" />
          </div>
        </div>
        <div className="space-y-2.5">
          {Array.from({ length: 6 }).map((_, idx) => (
            <div key={idx} className="h-10 w-full animate-pulse rounded-xl bg-red-900" />
          ))}
        </div>
      </aside>
      <div className="flex flex-1 flex-col">
        <header className="flex h-16 items-center justify-between border-b border-stone-200 bg-white px-4 sm:px-6">
          <SkeletonBlock className="h-5 w-48" />
          <div className="flex items-center gap-3">
            <SkeletonBlock className="h-8 w-28 rounded-md" />
            <SkeletonBlock className="h-9 w-9 rounded-lg" />
          </div>
        </header>
        <main className="flex-1 p-4 sm:p-6 lg:p-7">
          <OverviewSkeleton />
        </main>
      </div>
    </div>
  );
}
