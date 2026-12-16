"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  faArrowRotateRight,
  faArrowUpRightFromSquare,
  faCheck,
  faClipboardCheck,
  faClock,
  faCopy,
  faDownload,
  faFileCsv,
  faLocationDot,
  faMagnifyingGlass,
  faPlus,
  faQrcode,
  faSpinner,
  faUserCheck,
} from "@fortawesome/free-solid-svg-icons";
import {
  BackendApiError,
  createAbsen,
  createAbsenQr,
  fetchAuthorizedBlobClient,
  getAbsenQr,
  getRekapAbsen,
  listAbsen,
  listAdminKegiatan,
  patchAbsen,
} from "@/lib/api";
import type { AbsenItem, AbsenLink, KegiatanItem, RekapAbsen } from "@/lib/types";
import {
  BTN_GHOST_MAROON,
  BTN_MAROON,
  BTN_SECONDARY,
  CARD_CLASS,
  ConfirmDialog,
  EmptyState,
  FaIcon,
  FeedbackBanner,
  type FeedbackMessage,
  INPUT_CLASS,
  LABEL_CLASS,
  SELECT_CLASS,
  SectionHeader,
  SkeletonBlock,
  StatCardsSkeleton,
  StatusBadge,
  TableSkeleton,
  extractErrorMessage,
  formatDateId,
  formatEpochId,
  getAdminCache,
  isUnauthorizedError,
  setAdminCache,
  triggerBlobDownload,
  useSearchShortcut,
} from "./AdminUI";

const ABSEN_STATUSES = ["hadir", "izin", "sakit", "alpa"] as const;

interface SekumAbsensiProps {
  token: string;
  canWrite: boolean;
  initialKegiatanId?: number | null;
  onUnauthorized: () => void;
}

export function SekumAbsensiTab({
  token,
  canWrite,
  initialKegiatanId,
  onUnauthorized,
}: SekumAbsensiProps) {
  const kegCacheKey = `sekum:absen:keg:${token.slice(-12)}`;
  const cachedKegiatan = getAdminCache<KegiatanItem[]>(kegCacheKey);

  const [bootLoading, setBootLoading] = useState(!cachedKegiatan);
  const [detailLoading, setDetailLoading] = useState(false);
  const [feedback, setFeedback] = useState<FeedbackMessage | null>(null);

  const [kegiatanList, setKegiatanList] = useState<KegiatanItem[]>(cachedKegiatan ?? []);
  const [selectedKegiatanId, setSelectedKegiatanId] = useState<number | "">("");

  const [absenList, setAbsenList] = useState<AbsenItem[]>([]);
  const [rekap, setRekap] = useState<RekapAbsen | null>(null);
  const [qrLink, setQrLink] = useState<AbsenLink | null>(null);

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  useSearchShortcut(searchInputRef);

  // Manual attendance form
  const [namaInput, setNamaInput] = useState("");
  const [statusInput, setStatusInput] = useState<string>("hadir");
  const [waktuInput, setWaktuInput] = useState("");
  const [savingAbsen, setSavingAbsen] = useState(false);
  const [updatingRowId, setUpdatingRowId] = useState<number | null>(null);
  const [searchPeserta, setSearchPeserta] = useState("");

  // QR generator controls + regeneration confirmation (HCI Error Prevention)
  const [tutupSetelahJam, setTutupSetelahJam] = useState<number>(2);
  const [generatingQr, setGeneratingQr] = useState(false);
  const [regenConfirmOpen, setRegenConfirmOpen] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);

  const fetchKegiatanSnapshot = useCallback(
    async (kegiatanId: number) => {
      const [rows, rekapRes, qrRes] = await Promise.all([
        listAbsen(token, kegiatanId),
        getRekapAbsen(token, kegiatanId),
        getAbsenQr(token, kegiatanId).catch((err: unknown) => {
          if (err instanceof BackendApiError && err.status === 404) return null;
          throw err;
        }),
      ]);
      return { rows, rekapRes, qrRes };
    },
    [token],
  );

  async function loadKegiatanDetail(kegiatanId: number) {
    setDetailLoading(true);
    setFeedback(null);
    try {
      const { rows, rekapRes, qrRes } = await fetchKegiatanSnapshot(kegiatanId);
      setAbsenList(rows);
      setRekap(rekapRes);
      setQrLink(qrRes);
    } catch (err) {
      if (isUnauthorizedError(err)) {
        onUnauthorized();
        return;
      }
      setFeedback({ kind: "error", text: extractErrorMessage(err) });
    } finally {
      setDetailLoading(false);
    }
  }

  useEffect(() => {
    let active = true;
    async function boot() {
      try {
        const kList = await listAdminKegiatan(token);
        if (!active) return;
        setKegiatanList(kList);
        setAdminCache(kegCacheKey, kList);
        const preferred =
          initialKegiatanId && kList.some((k) => k.id === initialKegiatanId)
            ? initialKegiatanId
            : (kList[0]?.id ?? "");
        setSelectedKegiatanId(preferred);
        if (typeof preferred === "number") {
          setDetailLoading(true);
          const { rows, rekapRes, qrRes } = await fetchKegiatanSnapshot(preferred);
          if (!active) return;
          setAbsenList(rows);
          setRekap(rekapRes);
          setQrLink(qrRes);
          setDetailLoading(false);
        }
      } catch (err) {
        if (!active) return;
        if (isUnauthorizedError(err)) {
          onUnauthorized();
          return;
        }
        setFeedback({ kind: "error", text: extractErrorMessage(err) });
      } finally {
        if (active) {
          setBootLoading(false);
          setDetailLoading(false);
        }
      }
    }
    void boot();
    return () => {
      active = false;
    };
  }, [token, kegCacheKey, initialKegiatanId, fetchKegiatanSnapshot, onUnauthorized]);

  const selectedKegiatan = useMemo(
    () =>
      typeof selectedKegiatanId === "number"
        ? (kegiatanList.find((k) => k.id === selectedKegiatanId) ?? null)
        : null,
    [kegiatanList, selectedKegiatanId],
  );

  const filteredAbsen = useMemo(() => {
    const q = searchPeserta.trim().toLowerCase();
    if (!q) return absenList;
    return absenList.filter(
      (a) => a.nama.toLowerCase().includes(q) || a.status.toLowerCase().includes(q),
    );
  }, [absenList, searchPeserta]);

  async function handleSelectKegiatan(val: string) {
    if (!val) {
      setSelectedKegiatanId("");
      setAbsenList([]);
      setRekap(null);
      setQrLink(null);
      return;
    }
    const id = Number(val);
    setSelectedKegiatanId(id);
    await loadKegiatanDetail(id);
  }

  async function handleSubmitManualAbsen(e: React.FormEvent) {
    e.preventDefault();
    if (typeof selectedKegiatanId !== "number") return;
    setSavingAbsen(true);
    setFeedback(null);
    try {
      const nowTime = waktuInput.trim() || new Date().toTimeString().slice(0, 5);
      await createAbsen(token, selectedKegiatanId, {
        nama: namaInput.trim(),
        status: statusInput,
        waktu: nowTime,
      });
      setNamaInput("");
      const [rows, rekapRes] = await Promise.all([
        listAbsen(token, selectedKegiatanId),
        getRekapAbsen(token, selectedKegiatanId),
      ]);
      setAbsenList(rows);
      setRekap(rekapRes);
      setFeedback({ kind: "success", text: "Kehadiran peserta berhasil disimpan." });
    } catch (err) {
      if (isUnauthorizedError(err)) {
        onUnauthorized();
        return;
      }
      setFeedback({ kind: "error", text: extractErrorMessage(err) });
    } finally {
      setSavingAbsen(false);
    }
  }

  async function handleQuickChangeStatus(row: AbsenItem, nextStatus: string) {
    if (row.status === nextStatus || typeof selectedKegiatanId !== "number") return;
    setUpdatingRowId(row.id);
    try {
      const updated = await patchAbsen(token, row.id, { status: nextStatus });
      setAbsenList((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
      const rekapRes = await getRekapAbsen(token, selectedKegiatanId);
      setRekap(rekapRes);
    } catch (err) {
      if (isUnauthorizedError(err)) {
        onUnauthorized();
        return;
      }
      setFeedback({ kind: "error", text: extractErrorMessage(err) });
    } finally {
      setUpdatingRowId(null);
    }
  }

  async function handleGenerateQr(regenerate: boolean) {
    if (typeof selectedKegiatanId !== "number") return;
    setRegenConfirmOpen(false);
    setGeneratingQr(true);
    setFeedback(null);
    try {
      const link = await createAbsenQr(token, selectedKegiatanId, {
        tutup_setelah_jam: tutupSetelahJam,
        regenerate,
      });
      setQrLink(link);
      setFeedback({
        kind: "success",
        text: regenerate
          ? "Token & kode QR baru telah diterbitkan."
          : "Kode QR absensi kegiatan siap dibagikan kepada peserta.",
      });
    } catch (err) {
      if (isUnauthorizedError(err)) {
        onUnauthorized();
        return;
      }
      setFeedback({ kind: "error", text: extractErrorMessage(err) });
    } finally {
      setGeneratingQr(false);
    }
  }

  async function handleDownloadCsv() {
    if (typeof selectedKegiatanId !== "number") return;
    try {
      const { blob } = await fetchAuthorizedBlobClient(
        `/api/admin/kegiatan/${selectedKegiatanId}/absen.csv`,
        token,
      );
      triggerBlobDownload(blob, `daftar-hadir-kegiatan-${selectedKegiatanId}.csv`);
    } catch (err) {
      if (isUnauthorizedError(err)) {
        onUnauthorized();
        return;
      }
      setFeedback({ kind: "error", text: extractErrorMessage(err) });
    }
  }

  function handleDownloadQrSvg() {
    if (!qrLink?.qr_svg) return;
    const blob = new Blob([qrLink.qr_svg], { type: "image/svg+xml;charset=utf-8" });
    triggerBlobDownload(blob, `qr-absen-kegiatan-${qrLink.kegiatan_id}.svg`);
  }

  function publicFormUrl(absenToken: string): string {
    if (typeof window !== "undefined") {
      return `${window.location.origin}/absen/${absenToken}`;
    }
    return `/absen/${absenToken}`;
  }

  async function handleCopyFormLink() {
    if (!qrLink) return;
    try {
      await navigator.clipboard.writeText(publicFormUrl(qrLink.token));
      setCopiedUrl(true);
      setTimeout(() => setCopiedUrl(false), 2000);
    } catch {
      setFeedback({
        kind: "info",
        text: `Salin manual tautan ini: ${publicFormUrl(qrLink.token)}`,
      });
    }
  }

  if (bootLoading) {
    return (
      <div className="space-y-5">
        <StatCardsSkeleton count={4} />
        <TableSkeleton rows={5} cols={4} />
      </div>
    );
  }

  const qrSvgDataUri = qrLink?.qr_svg
    ? `data:image/svg+xml;utf8,${encodeURIComponent(qrLink.qr_svg)}`
    : "";

  const hadirPercent =
    rekap && rekap.total > 0 ? Math.round((rekap.hadir / rekap.total) * 100) : 0;

  return (
    <div className="space-y-5">
      <SectionHeader
        icon={faClipboardCheck}
        title="Absensi Kegiatan & QR Mandiri"
        description="Catat kehadiran pengurus/peserta, unduh laporan CSV untuk SPJ, atau terbitkan kode QR berbatas waktu WIB."
        refreshing={detailLoading}
        actions={
          typeof selectedKegiatanId === "number" ? (
            <>
              <button
                type="button"
                disabled={detailLoading}
                onClick={() => void loadKegiatanDetail(selectedKegiatanId)}
                className={BTN_SECONDARY}
              >
                <FaIcon icon={faArrowRotateRight} spin={detailLoading} className="h-3.5 w-3.5" />
                Segarkan
              </button>
              <button type="button" onClick={() => void handleDownloadCsv()} className={BTN_MAROON}>
                <FaIcon icon={faFileCsv} className="h-4 w-4" />
                Unduh Rekap CSV
              </button>
            </>
          ) : undefined
        }
      />

      <FeedbackBanner
        feedback={feedback}
        onDismiss={() => setFeedback(null)}
        onRetry={
          typeof selectedKegiatanId === "number"
            ? () => void loadKegiatanDetail(selectedKegiatanId)
            : undefined
        }
      />

      {/* Pemilih Kegiatan */}
      <div className={`${CARD_CLASS} p-4`}>
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-12 lg:items-center">
          <div className="lg:col-span-6">
            <label htmlFor="absen-select-kegiatan" className={LABEL_CLASS}>
              Pilih Kegiatan Aktif
            </label>
            <select
              id="absen-select-kegiatan"
              value={selectedKegiatanId}
              onChange={(e) => void handleSelectKegiatan(e.target.value)}
              className={SELECT_CLASS}
            >
              {kegiatanList.length === 0 ? (
                <option value="">— Belum ada kegiatan terjadwal —</option>
              ) : null}
              {kegiatanList.map((k) => (
                <option key={k.id} value={k.id}>
                  {formatDateId(k.tanggal)} · {k.nama} ({k.status})
                </option>
              ))}
            </select>
          </div>
          {selectedKegiatan ? (
            <div className="flex flex-wrap items-center gap-3 rounded-xl border border-stone-200 bg-stone-50 px-3.5 py-2.5 text-xs sm:text-sm lg:col-span-6">
              <StatusBadge status={selectedKegiatan.status} />
              <span className="inline-flex items-center gap-1.5 font-medium text-stone-800">
                <FaIcon icon={faClock} className="h-3.5 w-3.5 text-red-900" />
                {selectedKegiatan.jam_mulai
                  ? `${selectedKegiatan.jam_mulai}${selectedKegiatan.jam_selesai ? `–${selectedKegiatan.jam_selesai}` : ""} WIB`
                  : "Jam fleksibel"}
              </span>
              <span className="inline-flex items-center gap-1.5 font-medium text-stone-800">
                <FaIcon icon={faLocationDot} className="h-3.5 w-3.5 text-red-900" />
                {selectedKegiatan.lokasi || "Lokasi belum diatur"}
              </span>
            </div>
          ) : null}
        </div>
      </div>

      {!selectedKegiatan ? (
        <EmptyState
          icon={faClipboardCheck}
          title="Belum ada kegiatan yang dipilih"
          description="Tambahkan jadwal kegiatan pada menu Program Kerja & Kegiatan terlebih dahulu."
        />
      ) : detailLoading ? (
        <div className="space-y-4">
          <StatCardsSkeleton count={4} />
          <TableSkeleton rows={5} cols={4} />
        </div>
      ) : (
        <>
          {/* Kartu Rekapitulasi Kehadiran (Flat Solid) */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            <div className={`${CARD_CLASS} col-span-2 border-l-4 border-l-red-900 p-3.5 sm:col-span-1`}>
              <p className="text-xs font-semibold text-stone-600">Total Tercatat</p>
              <p className="mt-1 text-xl sm:text-2xl font-extrabold text-stone-900">
                {rekap?.total ?? 0}
              </p>
              <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-stone-200">
                <div
                  className="h-full bg-red-900"
                  style={{ width: `${hadirPercent}%` }}
                />
              </div>
              <p className="mt-1 text-xs font-semibold text-red-900">{hadirPercent}% hadir</p>
            </div>
            <div className={`${CARD_CLASS} p-3.5`}>
              <p className="text-xs font-semibold text-emerald-800">Hadir</p>
              <p className="mt-1 text-xl sm:text-2xl font-extrabold text-emerald-900">
                {rekap?.hadir ?? 0}
              </p>
            </div>
            <div className={`${CARD_CLASS} p-3.5`}>
              <p className="text-xs font-semibold text-sky-800">Izin</p>
              <p className="mt-1 text-xl sm:text-2xl font-extrabold text-sky-900">
                {rekap?.izin ?? 0}
              </p>
            </div>
            <div className={`${CARD_CLASS} p-3.5`}>
              <p className="text-xs font-semibold text-amber-800">Sakit</p>
              <p className="mt-1 text-xl sm:text-2xl font-extrabold text-amber-900">
                {rekap?.sakit ?? 0}
              </p>
            </div>
            <div className={`${CARD_CLASS} p-3.5`}>
              <p className="text-xs font-semibold text-rose-800">Alpa</p>
              <p className="mt-1 text-xl sm:text-2xl font-extrabold text-rose-900">
                {rekap?.alpa ?? 0}
              </p>
            </div>
          </div>

          {/* Workspace 2 Kolom: Daftar Hadir + Panel QR Mandiri */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            {/* Kiri: Input Manual & Tabel Daftar Hadir */}
            <div className="space-y-4 lg:col-span-7">
              {canWrite ? (
                <form onSubmit={handleSubmitManualAbsen} className={`${CARD_CLASS} space-y-3 p-4`}>
                  <div className="flex flex-wrap items-center justify-between gap-1">
                    <h3 className="text-sm sm:text-base font-bold text-stone-900">
                      Input / Perbarui Kehadiran Peserta
                    </h3>
                    <span className="text-xs text-stone-600">
                      Nama sama otomatis memperbarui status
                    </span>
                  </div>
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-12">
                    <div className="sm:col-span-5">
                      <input
                        required
                        minLength={2}
                        maxLength={120}
                        value={namaInput}
                        onChange={(e) => setNamaInput(e.target.value)}
                        placeholder="Nama lengkap peserta..."
                        className={INPUT_CLASS}
                      />
                    </div>
                    <div className="sm:col-span-3">
                      <select
                        value={statusInput}
                        onChange={(e) => setStatusInput(e.target.value)}
                        aria-label="Status kehadiran"
                        className={SELECT_CLASS}
                      >
                        {ABSEN_STATUSES.map((st) => (
                          <option key={st} value={st}>
                            {st.toUpperCase()}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="sm:col-span-2">
                      <input
                        type="time"
                        value={waktuInput}
                        onChange={(e) => setWaktuInput(e.target.value)}
                        aria-label="Waktu hadir"
                        className={INPUT_CLASS}
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <button
                        type="submit"
                        disabled={savingAbsen}
                        className={`${BTN_MAROON} w-full`}
                      >
                        {savingAbsen ? (
                          <FaIcon icon={faSpinner} spin className="h-4 w-4" />
                        ) : (
                          <FaIcon icon={faPlus} className="h-3.5 w-3.5" />
                        )}
                        Catat
                      </button>
                    </div>
                  </div>
                </form>
              ) : null}

              <div className={`${CARD_CLASS} overflow-hidden`}>
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-200 bg-stone-50 px-4 py-3">
                  <h3 className="text-sm sm:text-base font-bold text-stone-900">
                    Daftar Kehadiran ({filteredAbsen.length})
                  </h3>
                  <div className="relative w-full sm:w-56">
                    <FaIcon
                      icon={faMagnifyingGlass}
                      className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-stone-400"
                    />
                    <input
                      ref={searchInputRef}
                      type="search"
                      value={searchPeserta}
                      onChange={(e) => setSearchPeserta(e.target.value)}
                      placeholder="Cari peserta... ( / )"
                      className={`${INPUT_CLASS} pl-8 text-xs sm:text-sm`}
                    />
                  </div>
                </div>

                {filteredAbsen.length === 0 ? (
                  <div className="p-6 text-center text-xs sm:text-sm text-stone-600">
                    Belum ada peserta tercatat pada kegiatan ini.
                  </div>
                ) : (
                  <div className="admin-scroll max-h-[440px] divide-y divide-stone-200 overflow-y-auto">
                    {filteredAbsen.map((row) => (
                      <div
                        key={row.id}
                        className="flex flex-col gap-2 px-4 py-3 transition-colors hover:bg-stone-50 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div>
                          <p className="text-sm sm:text-[15px] font-bold text-stone-900">
                            {row.nama}
                          </p>
                          <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-stone-600">
                            <span>Waktu: {row.waktu || "—"}</span>
                            <span>·</span>
                            <span className="inline-flex items-center gap-1 font-medium text-stone-700">
                              <FaIcon
                                icon={row.dicatat_oleh === 0 ? faQrcode : faUserCheck}
                                className="h-3 w-3 text-red-900"
                              />
                              {row.dicatat_oleh === 0 ? "QR Mandiri" : "Dicatat Pengurus"}
                            </span>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-1">
                          {canWrite ? (
                            ABSEN_STATUSES.map((st) => {
                              const active = row.status === st;
                              return (
                                <button
                                  key={st}
                                  type="button"
                                  disabled={updatingRowId === row.id}
                                  onClick={() => void handleQuickChangeStatus(row, st)}
                                  className={`min-h-8 rounded-md border px-2.5 py-1 text-xs font-semibold capitalize transition-colors ${
                                    active
                                      ? "border-red-900 bg-red-900 text-white"
                                      : "border-stone-300 bg-white text-stone-700 hover:border-red-900 hover:text-red-900"
                                  }`}
                                >
                                  {st}
                                </button>
                              );
                            })
                          ) : (
                            <StatusBadge status={row.status} />
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Kanan: Panel QR Absensi Mandiri */}
            <div className="lg:col-span-5">
              <div className={`${CARD_CLASS} space-y-4 p-4 sm:p-5`}>
                <div className="flex items-start gap-2.5">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-red-900 text-white">
                    <FaIcon icon={faQrcode} className="h-4 w-4" />
                  </span>
                  <div>
                    <h3 className="text-base sm:text-lg font-bold text-stone-900">
                      QR & Tautan Absensi Mandiri
                    </h3>
                    <p className="text-xs sm:text-[13px] text-stone-600">
                      Peserta cukup memindai QR atau membuka tautan publik tanpa perlu akun login.
                    </p>
                  </div>
                </div>

                {selectedKegiatan.status === "batal" ? (
                  <div className="rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-xs sm:text-sm text-amber-950">
                    Kegiatan ini berstatus <strong>batal</strong>. Sesuai aturan integritas sistem,
                    tautan QR absensi tidak dapat diterbitkan untuk kegiatan yang dibatalkan.
                  </div>
                ) : (
                  <>
                    {qrLink ? (
                      <div className="space-y-3.5">
                        <div className="flex flex-col items-center rounded-xl border border-stone-200 bg-stone-50 p-4">
                          {qrSvgDataUri ? (
                            /* eslint-disable-next-line @next/next/no-img-element */
                            <img
                              src={qrSvgDataUri}
                              alt={`Kode QR Absensi ${selectedKegiatan.nama}`}
                              className="h-48 w-48 rounded-lg border border-stone-200 bg-white p-2"
                            />
                          ) : (
                            <SkeletonBlock className="h-48 w-48 rounded-lg" />
                          )}
                          <p className="mt-2.5 text-center text-xs font-semibold text-stone-800">
                            Dibuka: {formatEpochId(qrLink.dibuka_pada_epoch)}
                          </p>
                          <p className="text-center text-xs text-stone-600">
                            Ditutup: {formatEpochId(qrLink.berlaku_sampai_epoch)}
                          </p>
                        </div>

                        <div className="space-y-2 rounded-xl border border-red-200 bg-red-50 p-3">
                          <p className="text-xs font-bold text-red-950">
                            Tautan Form Kehadiran Peserta (Web HP):
                          </p>
                          <div className="flex items-center gap-1.5">
                            <input
                              readOnly
                              value={publicFormUrl(qrLink.token)}
                              aria-label="Tautan publik presensi peserta"
                              className={`${INPUT_CLASS} font-mono text-xs`}
                            />
                            <button
                              type="button"
                              onClick={() => void handleCopyFormLink()}
                              className={BTN_MAROON}
                            >
                              <FaIcon
                                icon={copiedUrl ? faCheck : faCopy}
                                className="h-3.5 w-3.5"
                              />
                              {copiedUrl ? "Tersalin" : "Salin"}
                            </button>
                          </div>
                          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                            <a
                              href={`/absen/${qrLink.token}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className={BTN_GHOST_MAROON}
                            >
                              <FaIcon icon={faArrowUpRightFromSquare} className="h-3 w-3" />
                              Buka Form Peserta
                            </a>
                            <button
                              type="button"
                              onClick={handleDownloadQrSvg}
                              className={BTN_GHOST_MAROON}
                            >
                              <FaIcon icon={faDownload} className="h-3.5 w-3.5" />
                              Unduh Gambar QR (.svg)
                            </button>
                          </div>
                        </div>
                      </div>
                    ) : (
                      <div className="rounded-xl border border-dashed border-stone-300 bg-stone-50 p-5 text-center text-xs sm:text-sm text-stone-600">
                        Belum ada tautan QR aktif untuk kegiatan ini.
                      </div>
                    )}

                    {canWrite ? (
                      <div className="space-y-3 border-t border-stone-200 pt-3.5">
                        <div>
                          <label htmlFor="absen-tutup-jam" className={LABEL_CLASS}>
                            Batas Tutup Otomatis Setelah Jam Selesai (0–72 jam)
                          </label>
                          <input
                            id="absen-tutup-jam"
                            type="number"
                            min={0}
                            max={72}
                            step={0.5}
                            value={tutupSetelahJam}
                            onChange={(e) => setTutupSetelahJam(Number(e.target.value) || 0)}
                            className={INPUT_CLASS}
                          />
                        </div>
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            disabled={generatingQr}
                            onClick={() => void handleGenerateQr(false)}
                            className={`${BTN_MAROON} flex-1`}
                          >
                            {generatingQr ? (
                              <FaIcon icon={faSpinner} spin className="h-4 w-4" />
                            ) : (
                              <FaIcon icon={faQrcode} className="h-4 w-4" />
                            )}
                            {qrLink ? "Segarkan QR Aktif" : "Terbitkan QR Absensi"}
                          </button>
                          {qrLink ? (
                            <button
                              type="button"
                              disabled={generatingQr}
                              onClick={() => setRegenConfirmOpen(true)}
                              className={BTN_SECONDARY}
                            >
                              Token Baru
                            </button>
                          ) : null}
                        </div>
                      </div>
                    ) : null}
                  </>
                )}
              </div>
            </div>
          </div>
        </>
      )}

      {/* HCI Error Prevention: Konfirmasi sebelum menerbitkan token QR baru */}
      <ConfirmDialog
        open={regenConfirmOpen}
        title="Terbitkan Token QR Baru?"
        description="Menerbitkan token QR baru akan membuat gambar QR atau tautan baru untuk kegiatan ini. Pastikan peserta memindai QR terbaru yang ditampilkan."
        confirmLabel="Ya, Buat Token Baru"
        busy={generatingQr}
        danger={false}
        onConfirm={() => void handleGenerateQr(true)}
        onCancel={() => setRegenConfirmOpen(false)}
      />
    </div>
  );
}
