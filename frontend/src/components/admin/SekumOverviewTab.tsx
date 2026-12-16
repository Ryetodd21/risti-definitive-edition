"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  faArrowRight,
  faArrowRotateRight,
  faBoxesStacked,
  faBriefcase,
  faCalendarCheck,
  faCalendarDays,
  faChevronLeft,
  faChevronRight,
  faEnvelopeOpenText,
  faFileSignature,
  faLocationDot,
  faQrcode,
  faUsers,
} from "@fortawesome/free-solid-svg-icons";
import {
  getAdminDashboard,
  getAdminKalender,
  getRingkasanOrganisasi,
  listAdminProker,
  listInventaris,
  listPedoman,
  listSuratKeluar,
  listSuratMasuk,
} from "@/lib/api";
import type {
  AdminDashboardSummary,
  InventarisItem,
  KegiatanItem,
  PedomanItem,
  ProkerItem,
  RingkasanOrganisasi,
  SuratKeluarItem,
  SuratMasukItem,
} from "@/lib/types";
import {
  BTN_GHOST_MAROON,
  BTN_MAROON,
  BTN_SECONDARY,
  CARD_CLASS,
  EmptyState,
  FaIcon,
  FeedbackBanner,
  type FeedbackMessage,
  OverviewSkeleton,
  SectionHeader,
  SkeletonBlock,
  StatusBadge,
  currentYearMonth,
  extractErrorMessage,
  formatDateId,
  getAdminCache,
  isUnauthorizedError,
  setAdminCache,
  todayIsoDate,
} from "./AdminUI";

export type SekumTabKey =
  | "ringkasan"
  | "proker-kegiatan"
  | "persuratan"
  | "absensi"
  | "inventaris-pedoman";

interface OverviewCacheSnapshot {
  dashboard: AdminDashboardSummary;
  proker: ProkerItem[];
  suratMasuk: SuratMasukItem[];
  suratKeluar: SuratKeluarItem[];
  inventaris: InventarisItem[];
  pedoman: PedomanItem[];
  kalenderItems: KegiatanItem[];
  orgSummary: RingkasanOrganisasi | null;
  bulan: string;
}

interface SekumOverviewProps {
  token: string;
  canWrite: boolean;
  onUnauthorized: () => void;
  onNavigate: (tab: SekumTabKey, options?: { kegiatanId?: number; subTab?: string }) => void;
}

function shiftMonth(ym: string, delta: number): string {
  const [yStr, mStr] = ym.split("-");
  const d = new Date(Number(yStr) || 2026, (Number(mStr) || 1) - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

function formatMonthLabel(ym: string): string {
  const [yStr, mStr] = ym.split("-");
  const names = [
    "Januari",
    "Februari",
    "Maret",
    "April",
    "Mei",
    "Juni",
    "Juli",
    "Agustus",
    "September",
    "Oktober",
    "November",
    "Desember",
  ];
  const m = (Number(mStr) || 1) - 1;
  return `${names[m] ?? mStr} ${yStr}`;
}

export function SekumOverviewTab({
  token,
  canWrite,
  onUnauthorized,
  onNavigate,
}: SekumOverviewProps) {
  const cacheKey = `sekum:overview:${token.slice(-12)}`;
  const cached = getAdminCache<OverviewCacheSnapshot>(cacheKey);

  const [loading, setLoading] = useState(!cached);
  const [syncing, setSyncing] = useState(false);
  const [calendarLoading, setCalendarLoading] = useState(false);
  const [feedback, setFeedback] = useState<FeedbackMessage | null>(null);

  const [dashboard, setDashboard] = useState<AdminDashboardSummary | null>(
    cached?.dashboard ?? null,
  );
  const [proker, setProker] = useState<ProkerItem[]>(cached?.proker ?? []);
  const [suratMasuk, setSuratMasuk] = useState<SuratMasukItem[]>(cached?.suratMasuk ?? []);
  const [suratKeluar, setSuratKeluar] = useState<SuratKeluarItem[]>(cached?.suratKeluar ?? []);
  const [inventaris, setInventaris] = useState<InventarisItem[]>(cached?.inventaris ?? []);
  const [pedoman, setPedoman] = useState<PedomanItem[]>(cached?.pedoman ?? []);
  const [orgSummary, setOrgSummary] = useState<RingkasanOrganisasi | null>(
    cached?.orgSummary ?? null,
  );

  const [bulan, setBulan] = useState<string>(cached?.bulan ?? currentYearMonth());
  const [kalenderItems, setKalenderItems] = useState<KegiatanItem[]>(
    cached?.kalenderItems ?? [],
  );
  const [selectedDate, setSelectedDate] = useState<string>("");

  const fetchOverviewData = useCallback(
    async (targetBulan: string): Promise<OverviewCacheSnapshot> => {
      const [dashRes, prokerRes, smRes, skRes, invRes, pedRes, kalRes, orgRes] =
        await Promise.all([
          getAdminDashboard(token),
          listAdminProker(token),
          listSuratMasuk(token),
          listSuratKeluar(token),
          listInventaris(token),
          listPedoman(token),
          getAdminKalender(token, targetBulan),
          getRingkasanOrganisasi(token).catch(() => null),
        ]);
      return {
        dashboard: dashRes,
        proker: prokerRes,
        suratMasuk: smRes,
        suratKeluar: skRes,
        inventaris: invRes,
        pedoman: pedRes,
        kalenderItems: kalRes,
        orgSummary: orgRes,
        bulan: targetBulan,
      };
    },
    [token],
  );

  const applyOverviewData = useCallback(
    (snap: OverviewCacheSnapshot) => {
      setDashboard(snap.dashboard);
      setProker(snap.proker);
      setSuratMasuk(snap.suratMasuk);
      setSuratKeluar(snap.suratKeluar);
      setInventaris(snap.inventaris);
      setPedoman(snap.pedoman);
      setKalenderItems(snap.kalenderItems);
      setOrgSummary(snap.orgSummary);
      setAdminCache(cacheKey, snap);
    },
    [cacheKey],
  );

  async function handleManualRefresh() {
    setSyncing(true);
    setFeedback(null);
    try {
      const snap = await fetchOverviewData(bulan);
      applyOverviewData(snap);
    } catch (err) {
      if (isUnauthorizedError(err)) {
        onUnauthorized();
        return;
      }
      setFeedback({ kind: "error", text: extractErrorMessage(err) });
    } finally {
      setLoading(false);
      setSyncing(false);
    }
  }

  useEffect(() => {
    let active = true;
    const initialMonth = getAdminCache<OverviewCacheSnapshot>(cacheKey)?.bulan ?? currentYearMonth();
    fetchOverviewData(initialMonth)
      .then((snap) => {
        if (active) applyOverviewData(snap);
      })
      .catch((err: unknown) => {
        if (!active) return;
        if (isUnauthorizedError(err)) {
          onUnauthorized();
          return;
        }
        setFeedback({ kind: "error", text: extractErrorMessage(err) });
      })
      .finally(() => {
        if (active) {
          setLoading(false);
          setSyncing(false);
        }
      });
    return () => {
      active = false;
    };
  }, [cacheKey, fetchOverviewData, applyOverviewData, onUnauthorized]);

  async function handleChangeMonth(nextMonth: string) {
    setBulan(nextMonth);
    setSelectedDate("");
    setCalendarLoading(true);
    try {
      const items = await getAdminKalender(token, nextMonth);
      setKalenderItems(items);
    } catch (err) {
      if (isUnauthorizedError(err)) {
        onUnauthorized();
        return;
      }
      setFeedback({ kind: "error", text: extractErrorMessage(err) });
    } finally {
      setCalendarLoading(false);
    }
  }

  const stats = useMemo(() => {
    const suratBaru = suratMasuk.filter((s) => s.status === "baru" || s.status === "diproses").length;
    const suratDraf = suratKeluar.filter((s) => s.status === "draf").length;
    const totalUnit = inventaris.reduce((acc, i) => acc + i.jumlah, 0);
    const totalDipinjam = inventaris.reduce((acc, i) => acc + i.dipinjam, 0);
    const pedomanBerlaku = pedoman.filter((p) => p.berlaku).length;
    return {
      prokerAktif: dashboard?.proker_aktif ?? proker.filter((p) => p.status === "berjalan").length,
      totalProker: proker.length,
      kegiatanMendatang: dashboard?.kegiatan_mendatang.length ?? 0,
      totalSurat: suratMasuk.length + suratKeluar.length,
      suratPerluTindakan: suratBaru + suratDraf,
      unitTersedia: totalUnit - totalDipinjam,
      totalDipinjam,
      pedomanBerlaku,
    };
  }, [dashboard, proker, suratMasuk, suratKeluar, inventaris, pedoman]);

  const calendarCells = useMemo(() => {
    const [yStr, mStr] = bulan.split("-");
    const year = Number(yStr) || 2026;
    const monthIdx = (Number(mStr) || 1) - 1;
    const firstDay = new Date(year, monthIdx, 1);
    const startOffset = (firstDay.getDay() + 6) % 7; // Senin = 0
    const daysInMonth = new Date(year, monthIdx + 1, 0).getDate();

    const byDate = new Map<string, KegiatanItem[]>();
    for (const item of kalenderItems) {
      const list = byDate.get(item.tanggal) ?? [];
      list.push(item);
      byDate.set(item.tanggal, list);
    }

    const cells: Array<{ iso: string | null; day: number | null; items: KegiatanItem[] }> = [];
    for (let i = 0; i < startOffset; i += 1) {
      cells.push({ iso: null, day: null, items: [] });
    }
    for (let day = 1; day <= daysInMonth; day += 1) {
      const iso = `${year}-${String(monthIdx + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
      cells.push({ iso, day, items: byDate.get(iso) ?? [] });
    }
    return cells;
  }, [bulan, kalenderItems]);

  const visibleAgenda = useMemo(() => {
    if (selectedDate) {
      return kalenderItems.filter((k) => k.tanggal === selectedDate);
    }
    if (kalenderItems.length > 0) return kalenderItems;
    return dashboard?.kegiatan_mendatang ?? [];
  }, [selectedDate, kalenderItems, dashboard]);

  if (loading) {
    return <OverviewSkeleton />;
  }

  const today = todayIsoDate();

  return (
    <div className="space-y-6">
      <SectionHeader
        icon={faBriefcase}
        title="Ringkasan Sekretariat Umum"
        description="Pusat kendali administrasi, agenda program kerja, persuratan, absensi QR, serta aset & pedoman organisasi."
        refreshing={syncing}
        actions={
          <button
            type="button"
            disabled={syncing}
            onClick={() => void handleManualRefresh()}
            className={BTN_SECONDARY}
          >
            <FaIcon icon={faArrowRotateRight} spin={syncing} className="h-3.5 w-3.5" />
            Muat Ulang
          </button>
        }
      />

      <FeedbackBanner
        feedback={feedback}
        onDismiss={() => setFeedback(null)}
        onRetry={() => void handleManualRefresh()}
      />

      {/* 4 Kartu KPI Utama Sekum (Flat Solid Surface) */}
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
        <button
          type="button"
          onClick={() => onNavigate("proker-kegiatan")}
          className={`${CARD_CLASS} group p-4 text-left transition-colors hover:border-red-900`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs sm:text-[13px] font-semibold text-stone-600">
              Program Kerja Aktif
            </span>
            <span className="flex h-9 w-9 items-center justify-center rounded-lg border border-red-200 bg-red-50 text-red-900 transition-colors group-hover:border-red-900 group-hover:bg-red-900 group-hover:text-white">
              <FaIcon icon={faBriefcase} className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-2.5 text-xl sm:text-2xl lg:text-[28px] font-extrabold text-stone-900">
            {stats.prokerAktif}
            <span className="ml-1.5 text-xs sm:text-sm font-medium text-stone-500">
              / {stats.totalProker} proker
            </span>
          </p>
          <p className="mt-1.5 inline-flex items-center gap-1 text-xs sm:text-[13px] font-semibold text-red-900">
            Kelola proker & kegiatan <FaIcon icon={faArrowRight} className="h-3 w-3" />
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate("absensi")}
          className={`${CARD_CLASS} group p-4 text-left transition-colors hover:border-red-900`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs sm:text-[13px] font-semibold text-stone-600">
              Agenda Mendatang
            </span>
            <span className="flex h-9 w-9 items-center justify-center rounded-lg border border-red-200 bg-red-50 text-red-900 transition-colors group-hover:border-red-900 group-hover:bg-red-900 group-hover:text-white">
              <FaIcon icon={faCalendarCheck} className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-2.5 text-xl sm:text-2xl lg:text-[28px] font-extrabold text-stone-900">
            {stats.kegiatanMendatang}
            <span className="ml-1.5 text-xs sm:text-sm font-medium text-stone-500">
              kegiatan terjadwal
            </span>
          </p>
          <p className="mt-1.5 inline-flex items-center gap-1 text-xs sm:text-[13px] font-semibold text-red-900">
            Siapkan absensi & QR <FaIcon icon={faArrowRight} className="h-3 w-3" />
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate("persuratan")}
          className={`${CARD_CLASS} group p-4 text-left transition-colors hover:border-red-900`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs sm:text-[13px] font-semibold text-stone-600">
              Arsip Persuratan
            </span>
            <span className="flex h-9 w-9 items-center justify-center rounded-lg border border-red-200 bg-red-50 text-red-900 transition-colors group-hover:border-red-900 group-hover:bg-red-900 group-hover:text-white">
              <FaIcon icon={faEnvelopeOpenText} className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-2.5 text-xl sm:text-2xl lg:text-[28px] font-extrabold text-stone-900">
            {stats.totalSurat}
            <span className="ml-1.5 text-xs sm:text-sm font-medium text-stone-500">
              ({suratMasuk.length} masuk · {suratKeluar.length} keluar)
            </span>
          </p>
          <p className="mt-1.5 text-xs sm:text-[13px] font-semibold text-amber-900">
            {stats.suratPerluTindakan > 0
              ? `${stats.suratPerluTindakan} surat perlu tindak lanjut / draf`
              : "Seluruh surat telah tertangani"}
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate("inventaris-pedoman")}
          className={`${CARD_CLASS} group p-4 text-left transition-colors hover:border-red-900`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs sm:text-[13px] font-semibold text-stone-600">
              Inventaris & Pedoman
            </span>
            <span className="flex h-9 w-9 items-center justify-center rounded-lg border border-red-200 bg-red-50 text-red-900 transition-colors group-hover:border-red-900 group-hover:bg-red-900 group-hover:text-white">
              <FaIcon icon={faBoxesStacked} className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-2.5 text-xl sm:text-2xl lg:text-[28px] font-extrabold text-stone-900">
            {stats.unitTersedia}
            <span className="ml-1.5 text-xs sm:text-sm font-medium text-stone-500">
              unit tersedia ({stats.totalDipinjam} dipinjam)
            </span>
          </p>
          <p className="mt-1.5 text-xs sm:text-[13px] font-medium text-stone-600">
            {stats.pedomanBerlaku} dokumen pedoman aktif berlaku
          </p>
        </button>
      </div>

      {/* Pintasan Alur Kerja Sekum */}
      {canWrite ? (
        <div className={`${CARD_CLASS} border-l-4 border-l-red-900 p-4`}>
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div>
              <h3 className="text-sm sm:text-base font-bold text-stone-900">
                Pintasan Operasional Cepat
              </h3>
              <p className="text-xs sm:text-[13px] text-stone-600">
                Mulai tugas utama dengan 1 klik (atau gunakan tombol pintas Alt+1 s.d. Alt+5).
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => onNavigate("persuratan", { subTab: "masuk" })}
                className={BTN_MAROON}
              >
                <FaIcon icon={faEnvelopeOpenText} className="h-3.5 w-3.5" />
                Catat Surat Masuk
              </button>
              <button
                type="button"
                onClick={() => onNavigate("persuratan", { subTab: "template" })}
                className={BTN_SECONDARY}
              >
                <FaIcon icon={faFileSignature} className="h-3.5 w-3.5 text-red-900" />
                Buat dari Template
              </button>
              <button
                type="button"
                onClick={() => onNavigate("absensi")}
                className={BTN_SECONDARY}
              >
                <FaIcon icon={faQrcode} className="h-3.5 w-3.5 text-red-900" />
                QR Absensi Kegiatan
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* Kalender Bulanan & Daftar Agenda Terintegrasi */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <section className={`${CARD_CLASS} p-4 sm:p-5 lg:col-span-7`}>
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-200 pb-3.5">
            <div className="flex items-center gap-2">
              <FaIcon icon={faCalendarDays} className="h-4 w-4 text-red-900" />
              <h3 className="text-base sm:text-lg font-bold text-stone-900">
                Kalender Kegiatan · {formatMonthLabel(bulan)}
              </h3>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => void handleChangeMonth(shiftMonth(bulan, -1))}
                aria-label="Bulan sebelumnya"
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-stone-300 text-stone-700 hover:border-red-900 hover:bg-red-50 hover:text-red-900"
              >
                <FaIcon icon={faChevronLeft} className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => void handleChangeMonth(currentYearMonth())}
                className="inline-flex h-9 items-center rounded-lg border border-stone-300 px-3 text-xs sm:text-[13px] font-semibold text-stone-700 hover:border-red-900 hover:bg-red-50 hover:text-red-900"
              >
                Bulan Ini
              </button>
              <button
                type="button"
                onClick={() => void handleChangeMonth(shiftMonth(bulan, 1))}
                aria-label="Bulan berikutnya"
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-stone-300 text-stone-700 hover:border-red-900 hover:bg-red-50 hover:text-red-900"
              >
                <FaIcon icon={faChevronRight} className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {calendarLoading ? (
            <div className="mt-4 grid grid-cols-7 gap-2">
              {Array.from({ length: 28 }).map((_, i) => (
                <SkeletonBlock key={i} className="h-14 rounded-lg" />
              ))}
            </div>
          ) : (
            <div className="mt-3">
              <div className="grid grid-cols-7 gap-1.5 pb-2 text-center text-xs font-semibold text-stone-600">
                {["Sen", "Sel", "Rab", "Kam", "Jum", "Sab", "Min"].map((d) => (
                  <div key={d}>{d}</div>
                ))}
              </div>
              <div className="grid grid-cols-7 gap-1.5">
                {calendarCells.map((cell, idx) => {
                  if (!cell.iso || !cell.day) {
                    return <div key={`empty-${idx}`} className="h-12 sm:h-14 rounded-lg bg-stone-50" />;
                  }
                  const isToday = cell.iso === today;
                  const isSelected = cell.iso === selectedDate;
                  const count = cell.items.length;
                  return (
                    <button
                      key={cell.iso}
                      type="button"
                      onClick={() =>
                        setSelectedDate((prev) => (prev === cell.iso ? "" : cell.iso ?? ""))
                      }
                      className={`flex h-12 sm:h-14 flex-col items-start justify-between rounded-lg border p-1.5 text-left transition-colors ${
                        isSelected
                          ? "border-red-900 bg-red-900 text-white"
                          : isToday
                            ? "border-red-900 bg-red-50 text-red-950"
                            : count > 0
                              ? "border-red-200 bg-red-50 text-stone-900 hover:border-red-900"
                              : "border-stone-200 bg-white text-stone-800 hover:bg-stone-50"
                      }`}
                    >
                      <span className="text-xs sm:text-[13px] font-bold leading-none">
                        {cell.day}
                      </span>
                      {count > 0 ? (
                        <span
                          className={`inline-flex items-center rounded px-1.5 py-0.5 text-[11px] font-semibold leading-none ${
                            isSelected ? "bg-red-950 text-white" : "bg-red-900 text-white"
                          }`}
                        >
                          {count} agd
                        </span>
                      ) : null}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </section>

        <section className={`${CARD_CLASS} flex flex-col p-4 sm:p-5 lg:col-span-5`}>
          <div className="flex items-center justify-between gap-2 border-b border-stone-200 pb-3.5">
            <div>
              <h3 className="text-base sm:text-lg font-bold text-stone-900">
                {selectedDate ? `Agenda ${formatDateId(selectedDate)}` : "Daftar Agenda Kegiatan"}
              </h3>
              <p className="text-xs text-stone-600">
                {selectedDate
                  ? "Menampilkan kegiatan pada tanggal terpilih"
                  : `${kalenderItems.length} kegiatan pada ${formatMonthLabel(bulan)}`}
              </p>
            </div>
            {selectedDate ? (
              <button
                type="button"
                onClick={() => setSelectedDate("")}
                className={BTN_GHOST_MAROON}
              >
                Semua Tanggal
              </button>
            ) : null}
          </div>

          <div className="admin-scroll mt-3 max-h-80 flex-1 space-y-2.5 overflow-y-auto pr-1.5">
            {visibleAgenda.length === 0 ? (
              <EmptyState
                icon={faCalendarDays}
                title="Belum ada agenda pada periode ini"
                description="Tambahkan jadwal kegiatan baru yang terhubung dengan Program Kerja organisasi."
                action={
                  canWrite ? (
                    <button
                      type="button"
                      onClick={() => onNavigate("proker-kegiatan")}
                      className={BTN_MAROON}
                    >
                      Kelola Kegiatan
                    </button>
                  ) : undefined
                }
              />
            ) : (
              visibleAgenda.map((item) => (
                <div
                  key={item.id}
                  className="rounded-xl border border-stone-200 bg-stone-50 p-3 transition-colors hover:border-red-900 hover:bg-white"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-sm sm:text-[15px] font-bold text-stone-900">
                        {item.nama}
                      </p>
                      <p className="mt-0.5 text-xs sm:text-[13px] text-stone-600">
                        {formatDateId(item.tanggal)}
                        {item.jam_mulai
                          ? ` · ${item.jam_mulai}${item.jam_selesai ? `–${item.jam_selesai}` : ""} WIB`
                          : ""}
                      </p>
                    </div>
                    <StatusBadge status={item.status} />
                  </div>
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-stone-200 pt-2">
                    <span className="inline-flex items-center gap-1 text-xs text-stone-700">
                      <FaIcon icon={faLocationDot} className="h-3 w-3 text-red-900" />
                      {item.lokasi || "Lokasi belum diisi"}
                    </span>
                    <button
                      type="button"
                      onClick={() => onNavigate("absensi", { kegiatanId: item.id })}
                      className={BTN_GHOST_MAROON}
                    >
                      <FaIcon icon={faQrcode} className="h-3.5 w-3.5" />
                      Absensi & QR
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </section>
      </div>

      {/* Ringkasan Kelembagaan */}
      {orgSummary ? (
        <section className={`${CARD_CLASS} p-4 sm:p-5`}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <span className="flex h-9 w-9 items-center justify-center rounded-lg border border-red-200 bg-red-50 text-red-900">
                <FaIcon icon={faUsers} className="h-4 w-4" />
              </span>
              <div>
                <h3 className="text-sm sm:text-base font-bold text-stone-900">
                  Status Kelembagaan & Keanggotaan Terkini
                </h3>
                <p className="text-xs text-stone-600">
                  Data terintegrasi dengan basis data pengurus, publikasi artikel, dan open recruitment.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2.5 text-xs sm:text-[13px]">
              <span className="rounded-lg border border-stone-200 bg-stone-50 px-3 py-1.5 font-semibold text-stone-800">
                Pengurus: <strong>{orgSummary.total_pengurus}</strong>
              </span>
              <span className="rounded-lg border border-stone-200 bg-stone-50 px-3 py-1.5 font-semibold text-stone-800">
                Artikel CMS: <strong>{orgSummary.total_artikel}</strong>
              </span>
              <span className="rounded-lg border border-stone-200 bg-stone-50 px-3 py-1.5 font-semibold text-stone-800">
                Pendaftar Oprec: <strong>{orgSummary.total_pendaftar}</strong> ({orgSummary.pendaftar_diproses} diproses)
              </span>
              <span
                className={`rounded-lg border px-3 py-1.5 font-semibold ${
                  orgSummary.pendaftaran_buka
                    ? "border-emerald-300 bg-emerald-50 text-emerald-900"
                    : "border-stone-300 bg-stone-100 text-stone-700"
                }`}
              >
                Oprec: {orgSummary.pendaftaran_buka ? "Dibuka" : "Ditutup"}
              </span>
            </div>
          </div>
        </section>
      ) : null}
    </div>
  );
}
