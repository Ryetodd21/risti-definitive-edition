"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  faArrowRotateRight,
  faBriefcase,
  faCalendarCheck,
  faCalendarPlus,
  faFilter,
  faLink,
  faLocationDot,
  faMagnifyingGlass,
  faPenToSquare,
  faPlus,
  faQrcode,
  faRotateLeft,
  faSpinner,
  faTrashCan,
  faUserCheck,
} from "@fortawesome/free-solid-svg-icons";
import {
  createAdminKegiatan,
  createAdminProker,
  deleteAdminKegiatan,
  deleteAdminProker,
  listAdminKegiatan,
  listAdminProker,
  patchAdminKegiatan,
  patchAdminProker,
} from "@/lib/api";
import type { KegiatanItem, ProkerItem } from "@/lib/types";
import {
  BTN_DANGER_OUTLINE,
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
  ModalDialog,
  SELECT_CLASS,
  SectionHeader,
  StatCardsSkeleton,
  StatusBadge,
  TableSkeleton,
  extractErrorMessage,
  formatDateId,
  getAdminCache,
  isUnauthorizedError,
  setAdminCache,
  todayIsoDate,
  useSearchShortcut,
} from "./AdminUI";

const PROKER_STATUS_OPTIONS = ["rencana", "berjalan", "selesai", "batal"] as const;
const KEGIATAN_STATUS_OPTIONS = ["rencana", "berjalan", "selesai", "batal"] as const;

interface ProkerKegiatanCache {
  prokerList: ProkerItem[];
  kegiatanList: KegiatanItem[];
}

interface SekumProkerKegiatanProps {
  token: string;
  canWrite: boolean;
  onUnauthorized: () => void;
  onOpenAbsensi: (kegiatanId: number) => void;
}

export function SekumProkerKegiatanTab({
  token,
  canWrite,
  onUnauthorized,
  onOpenAbsensi,
}: SekumProkerKegiatanProps) {
  const cacheKey = `sekum:proker-kegiatan:${token.slice(-12)}`;
  const cached = getAdminCache<ProkerKegiatanCache>(cacheKey);

  const [loading, setLoading] = useState(!cached);
  const [syncing, setSyncing] = useState(false);
  const [feedback, setFeedback] = useState<FeedbackMessage | null>(null);

  const [prokerList, setProkerList] = useState<ProkerItem[]>(cached?.prokerList ?? []);
  const [kegiatanList, setKegiatanList] = useState<KegiatanItem[]>(
    cached?.kegiatanList ?? [],
  );

  const [viewSection, setViewSection] = useState<"proker" | "kegiatan">("proker");
  const [searchQ, setSearchQ] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [prokerFilterId, setProkerFilterId] = useState<number | "">("");

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  useSearchShortcut(searchInputRef);

  // Proker Modal
  const [prokerModalOpen, setProkerModalOpen] = useState(false);
  const [editingProker, setEditingProker] = useState<ProkerItem | null>(null);
  const [pNama, setPNama] = useState("");
  const [pPeriode, setPPeriode] = useState("2026/2027");
  const [pPj, setPPj] = useState("");
  const [pStatus, setPStatus] = useState("rencana");
  const [pDeskripsi, setPDeskripsi] = useState("");
  const [savingProker, setSavingProker] = useState(false);

  // Kegiatan Modal
  const [kegiatanModalOpen, setKegiatanModalOpen] = useState(false);
  const [editingKegiatan, setEditingKegiatan] = useState<KegiatanItem | null>(null);
  const [kProkerId, setKProkerId] = useState<number | "">("");
  const [kNama, setKNama] = useState("");
  const [kTanggal, setKTanggal] = useState(todayIsoDate);
  const [kJamMulai, setKJamMulai] = useState("09:00");
  const [kJamSelesai, setKJamSelesai] = useState("12:00");
  const [kLokasi, setKLokasi] = useState("");
  const [kPj, setKPj] = useState("");
  const [kStatus, setKStatus] = useState("rencana");
  const [kDeskripsi, setKDeskripsi] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [savingKegiatan, setSavingKegiatan] = useState(false);

  // Delete Confirmation
  const [deleteTarget, setDeleteTarget] = useState<
    | { kind: "proker"; item: ProkerItem; linkedCount: number }
    | { kind: "kegiatan"; item: KegiatanItem }
    | null
  >(null);
  const [deleting, setDeleting] = useState(false);

  const persistCache = useCallback(
    (nextProker: ProkerItem[], nextKegiatan: KegiatanItem[]) => {
      setAdminCache(cacheKey, { prokerList: nextProker, kegiatanList: nextKegiatan });
    },
    [cacheKey],
  );

  const fetchProkerAndKegiatan = useCallback(async () => {
    const [pRes, kRes] = await Promise.all([
      listAdminProker(token),
      listAdminKegiatan(token),
    ]);
    return { pRes, kRes };
  }, [token]);

  async function loadData() {
    setSyncing(true);
    setFeedback(null);
    try {
      const { pRes, kRes } = await fetchProkerAndKegiatan();
      setProkerList(pRes);
      setKegiatanList(kRes);
      persistCache(pRes, kRes);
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
    fetchProkerAndKegiatan()
      .then(({ pRes, kRes }) => {
        if (!active) return;
        setProkerList(pRes);
        setKegiatanList(kRes);
        persistCache(pRes, kRes);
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
  }, [fetchProkerAndKegiatan, persistCache, onUnauthorized]);

  const prokerMap = useMemo(() => {
    const map = new Map<number, ProkerItem>();
    for (const p of prokerList) map.set(p.id, p);
    return map;
  }, [prokerList]);

  const kegiatanCountByProker = useMemo(() => {
    const counts = new Map<number, number>();
    for (const k of kegiatanList) {
      if (k.proker_id) {
        counts.set(k.proker_id, (counts.get(k.proker_id) ?? 0) + 1);
      }
    }
    return counts;
  }, [kegiatanList]);

  const filteredProker = useMemo(() => {
    const q = searchQ.trim().toLowerCase();
    return prokerList.filter((p) => {
      if (statusFilter && p.status !== statusFilter) return false;
      if (
        q &&
        !p.nama.toLowerCase().includes(q) &&
        !p.penanggung_jawab.toLowerCase().includes(q) &&
        !p.periode.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [prokerList, searchQ, statusFilter]);

  const filteredKegiatan = useMemo(() => {
    const q = searchQ.trim().toLowerCase();
    return kegiatanList.filter((k) => {
      if (statusFilter && k.status !== statusFilter) return false;
      if (prokerFilterId !== "" && k.proker_id !== prokerFilterId) return false;
      if (
        q &&
        !k.nama.toLowerCase().includes(q) &&
        !k.lokasi.toLowerCase().includes(q) &&
        !k.penanggung_jawab.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [kegiatanList, searchQ, statusFilter, prokerFilterId]);

  const hasActiveFilter =
    Boolean(searchQ.trim()) || Boolean(statusFilter) || prokerFilterId !== "";

  function resetAllFilters() {
    setSearchQ("");
    setStatusFilter("");
    setProkerFilterId("");
  }

  function openNewProker() {
    setEditingProker(null);
    setPNama("");
    setPPeriode("2026/2027");
    setPPj("");
    setPStatus("rencana");
    setPDeskripsi("");
    setProkerModalOpen(true);
  }

  function openEditProker(item: ProkerItem) {
    setEditingProker(item);
    setPNama(item.nama);
    setPPeriode(item.periode || "2026/2027");
    setPPj(item.penanggung_jawab);
    setPStatus(item.status);
    setPDeskripsi(item.deskripsi);
    setProkerModalOpen(true);
  }

  function openNewKegiatan(defaultProkerId: number | "" = prokerFilterId) {
    setEditingKegiatan(null);
    setFormError(null);
    setKProkerId(defaultProkerId);
    setKNama("");
    setKTanggal(todayIsoDate());
    setKJamMulai("09:00");
    setKJamSelesai("12:00");
    setKLokasi("");
    setKPj(
      defaultProkerId !== "" ? (prokerMap.get(defaultProkerId)?.penanggung_jawab ?? "") : "",
    );
    setKStatus("rencana");
    setKDeskripsi("");
    setKegiatanModalOpen(true);
  }

  function openEditKegiatan(item: KegiatanItem) {
    setEditingKegiatan(item);
    setFormError(null);
    setKProkerId(item.proker_id ?? "");
    setKNama(item.nama);
    setKTanggal(item.tanggal);
    setKJamMulai(item.jam_mulai);
    setKJamSelesai(item.jam_selesai);
    setKLokasi(item.lokasi);
    setKPj(item.penanggung_jawab);
    setKStatus(item.status);
    setKDeskripsi(item.deskripsi);
    setKegiatanModalOpen(true);
  }

  async function handleSaveProker(e: React.FormEvent) {
    e.preventDefault();
    setSavingProker(true);
    setFeedback(null);
    try {
      if (editingProker) {
        const updated = await patchAdminProker(token, editingProker.id, {
          nama: pNama.trim(),
          periode: pPeriode.trim(),
          penanggung_jawab: pPj.trim(),
          status: pStatus,
          deskripsi: pDeskripsi.trim(),
        });
        const nextList = prokerList.map((x) => (x.id === updated.id ? updated : x));
        setProkerList(nextList);
        persistCache(nextList, kegiatanList);
        setFeedback({ kind: "success", text: `Program kerja "${updated.nama}" berhasil diperbarui.` });
      } else {
        const created = await createAdminProker(token, {
          nama: pNama.trim(),
          periode: pPeriode.trim(),
          penanggung_jawab: pPj.trim(),
          status: pStatus,
          deskripsi: pDeskripsi.trim(),
        });
        const nextList = [created, ...prokerList];
        setProkerList(nextList);
        persistCache(nextList, kegiatanList);
        setFeedback({ kind: "success", text: `Program kerja "${created.nama}" berhasil ditambahkan.` });
      }
      setProkerModalOpen(false);
    } catch (err) {
      if (isUnauthorizedError(err)) {
        onUnauthorized();
        return;
      }
      setFeedback({ kind: "error", text: extractErrorMessage(err) });
    } finally {
      setSavingProker(false);
    }
  }

  async function handleSaveKegiatan(e: React.FormEvent) {
    e.preventDefault();
    // HCI Factor #5: Error Prevention — validate WIB time ordering before submit
    if (kJamMulai && kJamSelesai && kJamSelesai <= kJamMulai) {
      setFormError("Jam selesai kegiatan harus lebih akhir dari jam mulai (WIB).");
      return;
    }
    setFormError(null);
    setSavingKegiatan(true);
    setFeedback(null);
    try {
      const payload = {
        proker_id: kProkerId === "" ? null : Number(kProkerId),
        nama: kNama.trim(),
        tanggal: kTanggal,
        jam_mulai: kJamMulai.trim(),
        jam_selesai: kJamSelesai.trim(),
        lokasi: kLokasi.trim(),
        penanggung_jawab: kPj.trim(),
        status: kStatus,
        deskripsi: kDeskripsi.trim(),
      };
      if (editingKegiatan) {
        const updated = await patchAdminKegiatan(token, editingKegiatan.id, payload);
        const nextKeg = kegiatanList.map((x) => (x.id === updated.id ? updated : x));
        setKegiatanList(nextKeg);
        persistCache(prokerList, nextKeg);
        setFeedback({ kind: "success", text: `Kegiatan "${updated.nama}" berhasil diperbarui.` });
      } else {
        const created = await createAdminKegiatan(token, payload);
        const nextKeg = [...kegiatanList, created].sort((a, b) =>
          `${a.tanggal} ${a.jam_mulai}`.localeCompare(`${b.tanggal} ${b.jam_mulai}`),
        );
        setKegiatanList(nextKeg);
        persistCache(prokerList, nextKeg);
        setFeedback({ kind: "success", text: `Kegiatan "${created.nama}" berhasil dijadwalkan.` });
      }
      setKegiatanModalOpen(false);
    } catch (err) {
      if (isUnauthorizedError(err)) {
        onUnauthorized();
        return;
      }
      setFeedback({ kind: "error", text: extractErrorMessage(err) });
    } finally {
      setSavingKegiatan(false);
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    setFeedback(null);
    try {
      if (deleteTarget.kind === "proker") {
        await deleteAdminProker(token, deleteTarget.item.id);
        const nextProker = prokerList.filter((p) => p.id !== deleteTarget.item.id);
        setProkerList(nextProker);
        persistCache(nextProker, kegiatanList);
        setFeedback({
          kind: "success",
          text: `Program kerja "${deleteTarget.item.nama}" telah dihapus.`,
        });
      } else {
        await deleteAdminKegiatan(token, deleteTarget.item.id);
        const nextKeg = kegiatanList.filter((k) => k.id !== deleteTarget.item.id);
        setKegiatanList(nextKeg);
        persistCache(prokerList, nextKeg);
        setFeedback({
          kind: "success",
          text: `Agenda kegiatan "${deleteTarget.item.nama}" telah dihapus.`,
        });
      }
      setDeleteTarget(null);
    } catch (err) {
      if (isUnauthorizedError(err)) {
        onUnauthorized();
        return;
      }
      setDeleteTarget(null);
      setFeedback({
        kind: "error",
        text: extractErrorMessage(
          err,
          "Data tidak dapat dihapus karena masih berelasi dengan kegiatan, absensi, RAB, atau transaksi kas.",
        ),
      });
    } finally {
      setDeleting(false);
    }
  }

  if (loading) {
    return (
      <div className="space-y-5">
        <StatCardsSkeleton count={3} />
        <TableSkeleton rows={5} cols={5} />
      </div>
    );
  }

  const shownCount =
    viewSection === "proker" ? filteredProker.length : filteredKegiatan.length;
  const totalCount = viewSection === "proker" ? prokerList.length : kegiatanList.length;

  return (
    <div className="space-y-5">
      <SectionHeader
        icon={faBriefcase}
        title="Program Kerja & Agenda Kegiatan"
        description="Fondasi perencanaan terpadu yang menghubungkan jadwal kegiatan Sekum, absensi QR, serta RAB & SPJ Bendahara."
        refreshing={syncing}
        actions={
          <>
            <button
              type="button"
              disabled={syncing}
              onClick={() => void loadData()}
              className={BTN_SECONDARY}
            >
              <FaIcon icon={faArrowRotateRight} spin={syncing} className="h-3.5 w-3.5" />
              Segarkan
            </button>
            {canWrite ? (
              <>
                <button type="button" onClick={openNewProker} className={BTN_SECONDARY}>
                  <FaIcon icon={faPlus} className="h-3.5 w-3.5 text-red-900" />
                  Proker Baru
                </button>
                <button type="button" onClick={() => openNewKegiatan()} className={BTN_MAROON}>
                  <FaIcon icon={faCalendarPlus} className="h-3.5 w-3.5" />
                  Jadwalkan Kegiatan
                </button>
              </>
            ) : null}
          </>
        }
      />

      <FeedbackBanner
        feedback={feedback}
        onDismiss={() => setFeedback(null)}
        onRetry={() => void loadData()}
      />

      {/* Sub-Navigasi & Filter Bar */}
      <div className={`${CARD_CLASS} space-y-3 p-3.5 sm:p-4`}>
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div className="inline-flex rounded-xl border border-stone-200 bg-stone-100 p-1">
            <button
              type="button"
              onClick={() => setViewSection("proker")}
              className={`inline-flex min-h-9 items-center gap-2 rounded-lg px-3.5 py-1.5 text-xs sm:text-sm font-bold transition-colors ${
                viewSection === "proker"
                  ? "bg-red-900 text-white"
                  : "text-stone-700 hover:text-red-900"
              }`}
            >
              <FaIcon icon={faBriefcase} className="h-3.5 w-3.5" />
              Program Kerja ({prokerList.length})
            </button>
            <button
              type="button"
              onClick={() => setViewSection("kegiatan")}
              className={`inline-flex min-h-9 items-center gap-2 rounded-lg px-3.5 py-1.5 text-xs sm:text-sm font-bold transition-colors ${
                viewSection === "kegiatan"
                  ? "bg-red-900 text-white"
                  : "text-stone-700 hover:text-red-900"
              }`}
            >
              <FaIcon icon={faCalendarCheck} className="h-3.5 w-3.5" />
              Agenda Kegiatan ({kegiatanList.length})
            </button>
          </div>

          <div className="flex flex-1 flex-col gap-2 sm:flex-row sm:items-center sm:justify-end">
            <div className="relative w-full sm:max-w-xs">
              <FaIcon
                icon={faMagnifyingGlass}
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-stone-400"
              />
              <input
                ref={searchInputRef}
                type="search"
                value={searchQ}
                onChange={(e) => setSearchQ(e.target.value)}
                placeholder={
                  viewSection === "proker"
                    ? "Cari proker / PJ... ( / )"
                    : "Cari kegiatan / lokasi... ( / )"
                }
                className={`${INPUT_CLASS} pl-9`}
              />
            </div>

            {viewSection === "kegiatan" ? (
              <select
                value={prokerFilterId}
                onChange={(e) =>
                  setProkerFilterId(e.target.value === "" ? "" : Number(e.target.value))
                }
                aria-label="Filter berdasarkan program kerja"
                className={`${SELECT_CLASS} sm:w-48`}
              >
                <option value="">Semua Proker</option>
                {prokerList.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.nama}
                  </option>
                ))}
              </select>
            ) : null}

            <div className="relative sm:w-40">
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                aria-label="Filter status"
                className={SELECT_CLASS}
              >
                <option value="">Semua Status</option>
                {PROKER_STATUS_OPTIONS.map((st) => (
                  <option key={st} value={st}>
                    Status: {st}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {/* HCI Visibility of System Status & User Control (Reset Filter) */}
        {hasActiveFilter ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs sm:text-[13px] text-red-950">
            <span className="inline-flex items-center gap-1.5 font-medium">
              <FaIcon icon={faFilter} className="h-3.5 w-3.5 text-red-900" />
              Menampilkan <strong>{shownCount}</strong> dari <strong>{totalCount}</strong> data
              {viewSection === "kegiatan" && prokerFilterId !== ""
                ? ` pada proker "${prokerMap.get(prokerFilterId)?.nama ?? `#${prokerFilterId}`}"`
                : ""}
            </span>
            <button
              type="button"
              onClick={resetAllFilters}
              className="inline-flex items-center gap-1 font-bold text-red-900 hover:underline"
            >
              <FaIcon icon={faRotateLeft} className="h-3 w-3" />
              Reset Filter
            </button>
          </div>
        ) : null}
      </div>

      {/* Daftar Program Kerja */}
      {viewSection === "proker" ? (
        filteredProker.length === 0 ? (
          <EmptyState
            icon={faBriefcase}
            title="Belum ada Program Kerja ditemukan"
            description="Buat Program Kerja terlebih dahulu sebagai induk kegiatan operasional serta anggaran RAB & SPJ Bendahara."
            action={
              canWrite ? (
                <button type="button" onClick={openNewProker} className={BTN_MAROON}>
                  <FaIcon icon={faPlus} className="h-3.5 w-3.5" />
                  Tambah Program Kerja
                </button>
              ) : undefined
            }
          />
        ) : (
          <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
            {filteredProker.map((item) => {
              const linkedKegiatan = kegiatanCountByProker.get(item.id) ?? 0;
              return (
                <article
                  key={item.id}
                  className={`${CARD_CLASS} flex flex-col justify-between p-4 sm:p-5 transition-colors hover:border-red-900`}
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span className="text-xs font-semibold text-red-900">
                          Periode {item.periode || "Aktif"}
                        </span>
                        <h3 className="mt-0.5 text-base sm:text-lg font-bold text-stone-900">
                          {item.nama}
                        </h3>
                      </div>
                      <StatusBadge status={item.status} />
                    </div>
                    <p className="mt-2 line-clamp-2 text-xs sm:text-sm text-stone-600">
                      {item.deskripsi || "Belum ada deskripsi rincian program kerja."}
                    </p>
                    <div className="mt-3 flex flex-wrap items-center gap-3 text-xs sm:text-[13px] text-stone-700">
                      <span className="inline-flex items-center gap-1.5 font-medium">
                        <FaIcon icon={faUserCheck} className="h-3.5 w-3.5 text-red-900" />
                        PJ: <strong className="text-stone-900">{item.penanggung_jawab || "—"}</strong>
                      </span>
                      <span className="inline-flex items-center gap-1.5 font-medium">
                        <FaIcon icon={faLink} className="h-3.5 w-3.5 text-red-900" />
                        <strong>{linkedKegiatan}</strong> kegiatan terkait
                      </span>
                    </div>
                  </div>

                  <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-stone-200 pt-3">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setProkerFilterId(item.id);
                          setViewSection("kegiatan");
                        }}
                        className={BTN_GHOST_MAROON}
                      >
                        <FaIcon icon={faCalendarCheck} className="h-3.5 w-3.5" />
                        Lihat Kegiatan ({linkedKegiatan})
                      </button>
                      {canWrite ? (
                        <button
                          type="button"
                          onClick={() => {
                            setProkerFilterId(item.id);
                            setViewSection("kegiatan");
                            openNewKegiatan(item.id);
                          }}
                          className={BTN_GHOST_MAROON}
                        >
                          <FaIcon icon={faPlus} className="h-3 w-3" />
                          Tambah Kegiatan
                        </button>
                      ) : null}
                    </div>

                    {canWrite ? (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openEditProker(item)}
                          className={BTN_SECONDARY}
                        >
                          <FaIcon icon={faPenToSquare} className="h-3.5 w-3.5 text-red-900" />
                          Ubah
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setDeleteTarget({
                              kind: "proker",
                              item,
                              linkedCount: linkedKegiatan,
                            })
                          }
                          aria-label={`Hapus proker ${item.nama}`}
                          className={BTN_DANGER_OUTLINE}
                        >
                          <FaIcon icon={faTrashCan} className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ) : null}
                  </div>
                </article>
              );
            })}
          </div>
        )
      ) : /* Daftar Agenda Kegiatan */
      filteredKegiatan.length === 0 ? (
        <EmptyState
          icon={faCalendarCheck}
          title="Belum ada Agenda Kegiatan ditemukan"
          description="Jadwalkan kegiatan baru agar daftar hadir peserta dan kode QR absensi mandiri dapat diterbitkan."
          action={
            canWrite ? (
              <button type="button" onClick={() => openNewKegiatan()} className={BTN_MAROON}>
                <FaIcon icon={faCalendarPlus} className="h-3.5 w-3.5" />
                Jadwalkan Kegiatan
              </button>
            ) : undefined
          }
        />
      ) : (
        <div className={`${CARD_CLASS} overflow-hidden`}>
          <div className="admin-table-scroll">
            <table className="min-w-full divide-y divide-stone-200 text-left text-sm sm:text-[15px]">
              <thead className="bg-stone-50 text-xs sm:text-[13px] font-bold text-stone-700 uppercase">
                <tr>
                  <th className="px-4 py-3">Kegiatan & Proker</th>
                  <th className="px-4 py-3">Jadwal (WIB)</th>
                  <th className="px-4 py-3">Lokasi & PJ</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Aksi Terpadu</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-200">
                {filteredKegiatan.map((item) => {
                  const parentProker = item.proker_id ? prokerMap.get(item.proker_id) : null;
                  return (
                    <tr key={item.id} className="transition-colors hover:bg-stone-50">
                      <td className="px-4 py-3.5 align-top">
                        <p className="font-bold text-stone-900">{item.nama}</p>
                        {parentProker ? (
                          <span className="mt-1 inline-flex items-center gap-1 rounded-md border border-red-200 bg-red-50 px-2 py-0.5 text-xs font-semibold text-red-900">
                            <FaIcon icon={faBriefcase} className="h-3 w-3" />
                            {parentProker.nama}
                          </span>
                        ) : (
                          <span className="mt-1 inline-block text-xs text-stone-500">
                            Kegiatan Non-Proker / Rutin
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3.5 align-top whitespace-nowrap">
                        <p className="font-semibold text-stone-900">{formatDateId(item.tanggal)}</p>
                        <p className="text-xs sm:text-[13px] text-stone-600">
                          {item.jam_mulai
                            ? `${item.jam_mulai}${item.jam_selesai ? ` – ${item.jam_selesai}` : ""} WIB`
                            : "Jam fleksibel"}
                        </p>
                      </td>
                      <td className="px-4 py-3.5 align-top">
                        <p className="inline-flex items-center gap-1.5 text-xs sm:text-sm text-stone-800">
                          <FaIcon icon={faLocationDot} className="h-3.5 w-3.5 text-red-900" />
                          {item.lokasi || "—"}
                        </p>
                        <p className="mt-0.5 text-xs text-stone-600">
                          PJ: {item.penanggung_jawab || "—"}
                        </p>
                      </td>
                      <td className="px-4 py-3.5 align-top">
                        <StatusBadge status={item.status} />
                      </td>
                      <td className="px-4 py-3.5 align-top">
                        <div className="flex flex-wrap items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => onOpenAbsensi(item.id)}
                            className={BTN_GHOST_MAROON}
                          >
                            <FaIcon icon={faQrcode} className="h-3.5 w-3.5" />
                            Absensi & QR
                          </button>
                          {canWrite ? (
                            <>
                              <button
                                type="button"
                                onClick={() => openEditKegiatan(item)}
                                className={BTN_SECONDARY}
                              >
                                <FaIcon icon={faPenToSquare} className="h-3.5 w-3.5 text-red-900" />
                                Ubah
                              </button>
                              <button
                                type="button"
                                onClick={() => setDeleteTarget({ kind: "kegiatan", item })}
                                aria-label={`Hapus kegiatan ${item.nama}`}
                                className={BTN_DANGER_OUTLINE}
                              >
                                <FaIcon icon={faTrashCan} className="h-3.5 w-3.5" />
                              </button>
                            </>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Modal Tambah/Ubah Program Kerja */}
      <ModalDialog
        open={prokerModalOpen}
        title={editingProker ? "Ubah Program Kerja" : "Tambah Program Kerja Baru"}
        subtitle="Program kerja digunakan bersama oleh Sekretaris Umum (Kegiatan) dan Bendahara Umum (RAB & SPJ)."
        icon={faBriefcase}
        onClose={() => (savingProker ? undefined : setProkerModalOpen(false))}
      >
        <form onSubmit={handleSaveProker} className="space-y-4">
          <div>
            <label className={LABEL_CLASS}>Nama Program Kerja *</label>
            <input
              required
              autoFocus
              minLength={2}
              maxLength={120}
              value={pNama}
              onChange={(e) => setPNama(e.target.value)}
              placeholder="Contoh: Musyawarah Besar RisTI 2026"
              className={INPUT_CLASS}
            />
          </div>
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
            <div>
              <label className={LABEL_CLASS}>Periode</label>
              <input
                maxLength={60}
                value={pPeriode}
                onChange={(e) => setPPeriode(e.target.value)}
                placeholder="2026/2027"
                className={INPUT_CLASS}
              />
            </div>
            <div>
              <label className={LABEL_CLASS}>Penanggung Jawab</label>
              <input
                maxLength={120}
                value={pPj}
                onChange={(e) => setPPj(e.target.value)}
                placeholder="Nama Ketua Panitia / Kabid"
                className={INPUT_CLASS}
              />
            </div>
            <div>
              <label className={LABEL_CLASS}>Status</label>
              <select
                value={pStatus}
                onChange={(e) => setPStatus(e.target.value)}
                className={SELECT_CLASS}
              >
                {PROKER_STATUS_OPTIONS.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div>
            <label className={LABEL_CLASS}>Deskripsi & Sasaran</label>
            <textarea
              rows={3}
              maxLength={2000}
              value={pDeskripsi}
              onChange={(e) => setPDeskripsi(e.target.value)}
              placeholder="Ringkasan tujuan, sasaran peserta, atau catatan koordinasi..."
              className={INPUT_CLASS}
            />
          </div>
          <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2">
            <button
              type="button"
              disabled={savingProker}
              onClick={() => setProkerModalOpen(false)}
              className={BTN_SECONDARY}
            >
              Batal
            </button>
            <button type="submit" disabled={savingProker} className={BTN_MAROON}>
              {savingProker ? <FaIcon icon={faSpinner} spin className="h-4 w-4" /> : null}
              {editingProker ? "Simpan Perubahan" : "Simpan Proker"}
            </button>
          </div>
        </form>
      </ModalDialog>

      {/* Modal Tambah/Ubah Kegiatan */}
      <ModalDialog
        open={kegiatanModalOpen}
        title={editingKegiatan ? "Ubah Agenda Kegiatan" : "Jadwalkan Kegiatan Baru"}
        subtitle="Jam kegiatan menggunakan zona waktu WIB (UTC+7) sebagai acuan jendela buka-tutup QR Absensi."
        icon={faCalendarPlus}
        onClose={() => (savingKegiatan ? undefined : setKegiatanModalOpen(false))}
      >
        <form onSubmit={handleSaveKegiatan} className="space-y-4">
          {formError ? (
            <FeedbackBanner
              feedback={{ kind: "error", text: formError }}
              onDismiss={() => setFormError(null)}
            />
          ) : null}
          <div>
            <label className={LABEL_CLASS}>Tautkan ke Program Kerja (Opsional)</label>
            <select
              value={kProkerId}
              onChange={(e) => {
                const val = e.target.value === "" ? "" : Number(e.target.value);
                setKProkerId(val);
                if (!editingKegiatan && val !== "" && !kPj) {
                  setKPj(prokerMap.get(val)?.penanggung_jawab ?? "");
                }
              }}
              className={SELECT_CLASS}
            >
              <option value="">— Tanpa Proker (Rapat / Agenda Rutin) —</option>
              {prokerList.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.nama} ({p.status})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className={LABEL_CLASS}>Nama Kegiatan *</label>
            <input
              required
              autoFocus
              minLength={2}
              maxLength={200}
              value={kNama}
              onChange={(e) => setKNama(e.target.value)}
              placeholder="Contoh: Rapat Pleno Evaluasi Tengah Periode"
              className={INPUT_CLASS}
            />
          </div>
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
            <div>
              <label className={LABEL_CLASS}>Tanggal *</label>
              <input
                required
                type="date"
                value={kTanggal}
                onChange={(e) => setKTanggal(e.target.value)}
                className={INPUT_CLASS}
              />
            </div>
            <div>
              <label className={LABEL_CLASS}>Jam Mulai (WIB)</label>
              <input
                type="time"
                value={kJamMulai}
                onChange={(e) => setKJamMulai(e.target.value)}
                className={INPUT_CLASS}
              />
            </div>
            <div>
              <label className={LABEL_CLASS}>Jam Selesai (WIB)</label>
              <input
                type="time"
                value={kJamSelesai}
                onChange={(e) => setKJamSelesai(e.target.value)}
                className={INPUT_CLASS}
              />
            </div>
          </div>
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
            <div>
              <label className={LABEL_CLASS}>Lokasi</label>
              <input
                maxLength={200}
                value={kLokasi}
                onChange={(e) => setKLokasi(e.target.value)}
                placeholder="Sekretariat / Ruang Sidang"
                className={INPUT_CLASS}
              />
            </div>
            <div>
              <label className={LABEL_CLASS}>Penanggung Jawab</label>
              <input
                maxLength={120}
                value={kPj}
                onChange={(e) => setKPj(e.target.value)}
                placeholder="Nama Koordinator"
                className={INPUT_CLASS}
              />
            </div>
            <div>
              <label className={LABEL_CLASS}>Status Kegiatan</label>
              <select
                value={kStatus}
                onChange={(e) => setKStatus(e.target.value)}
                className={SELECT_CLASS}
              >
                {KEGIATAN_STATUS_OPTIONS.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div>
            <label className={LABEL_CLASS}>Catatan / Agenda Pembahasan</label>
            <textarea
              rows={2}
              maxLength={2000}
              value={kDeskripsi}
              onChange={(e) => setKDeskripsi(e.target.value)}
              placeholder="Pokok bahasan atau perlengkapan peserta..."
              className={INPUT_CLASS}
            />
          </div>
          <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2">
            <button
              type="button"
              disabled={savingKegiatan}
              onClick={() => setKegiatanModalOpen(false)}
              className={BTN_SECONDARY}
            >
              Batal
            </button>
            <button type="submit" disabled={savingKegiatan} className={BTN_MAROON}>
              {savingKegiatan ? <FaIcon icon={faSpinner} spin className="h-4 w-4" /> : null}
              {editingKegiatan ? "Simpan Perubahan" : "Jadwalkan Kegiatan"}
            </button>
          </div>
        </form>
      </ModalDialog>

      {/* Konfirmasi Hapus Berintegritas */}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title={
          deleteTarget?.kind === "proker"
            ? "Hapus Program Kerja?"
            : "Hapus Agenda Kegiatan?"
        }
        description={
          deleteTarget?.kind === "proker"
            ? deleteTarget.linkedCount > 0
              ? `Program kerja "${deleteTarget.item.nama}" masih memiliki ${deleteTarget.linkedCount} kegiatan terkait. Sistem menjaga integritas data dan akan menolak penghapusan sebelum relasinya dilepas.`
              : `Apakah Anda yakin ingin menghapus program kerja "${deleteTarget.item.nama}"? Tindakan ini hanya berhasil bila belum ada RAB atau transaksi kas Bendahara yang tertaut.`
            : `Apakah Anda yakin ingin menghapus kegiatan "${deleteTarget?.item.nama ?? ""}"? Kegiatan yang sudah memiliki rekap absensi dilindungi otomatis agar arsip kehadiran tidak hilang.`
        }
        confirmLabel="Hapus Data"
        busy={deleting}
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
