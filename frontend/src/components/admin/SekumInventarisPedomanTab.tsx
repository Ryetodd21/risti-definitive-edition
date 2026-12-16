"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  faArrowRotateRight,
  faBook,
  faBoxesStacked,
  faClockRotateLeft,
  faDownload,
  faFileShield,
  faFilter,
  faHandHolding,
  faLayerGroup,
  faMagnifyingGlass,
  faPenToSquare,
  faPlus,
  faRotateLeft,
  faSpinner,
  faUpload,
  faWarehouse,
} from "@fortawesome/free-solid-svg-icons";
import {
  createInventaris,
  createPedoman,
  kembaliInventaris,
  listInventaris,
  listPedoman,
  patchInventaris,
  patchPedoman,
  pinjamInventaris,
  riwayatInventaris,
  uploadAdminFile,
  versiBaruPedoman,
} from "@/lib/api";
import type {
  InventarisItem,
  InventarisRiwayatItem,
  PedomanItem,
} from "@/lib/types";
import {
  BTN_GHOST_MAROON,
  BTN_MAROON,
  BTN_SECONDARY,
  CARD_CLASS,
  CopyCodeBadge,
  EmptyState,
  FaIcon,
  FeedbackBanner,
  type FeedbackMessage,
  INPUT_CLASS,
  LABEL_CLASS,
  ModalDialog,
  SELECT_CLASS,
  SectionHeader,
  SkeletonBlock,
  StatCardsSkeleton,
  StatusBadge,
  TableSkeleton,
  downloadProtectedAdminFile,
  extractErrorMessage,
  formatDateId,
  formatEpochId,
  getAdminCache,
  isUnauthorizedError,
  setAdminCache,
  todayIsoDate,
  useSearchShortcut,
  validateUploadFile,
} from "./AdminUI";

const KONDISI_OPTIONS = ["baik", "rusak", "hilang"] as const;
const KATEGORI_INV_SUGGESTIONS = [
  "elektronik",
  "peralatan",
  "atribut",
  "inventaris ruang",
  "dokumen",
] as const;
const KATEGORI_PEDOMAN_SUGGESTIONS = [
  "AD/ART",
  "GBHO",
  "SOP Organisasi",
  "Tata Naskah",
  "Panduan Teknis",
] as const;

interface InvPedomanCache {
  inv: InventarisItem[];
  ped: PedomanItem[];
}

interface SekumInventarisPedomanProps {
  token: string;
  canWrite: boolean;
  onUnauthorized: () => void;
}

export function SekumInventarisPedomanTab({
  token,
  canWrite,
  onUnauthorized,
}: SekumInventarisPedomanProps) {
  const cacheKey = `sekum:inv-pedoman:${token.slice(-12)}`;
  const cached = getAdminCache<InvPedomanCache>(cacheKey);

  const [loading, setLoading] = useState(!cached);
  const [syncing, setSyncing] = useState(false);
  const [feedback, setFeedback] = useState<FeedbackMessage | null>(null);

  const [subTab, setSubTab] = useState<"inventaris" | "pedoman">("inventaris");
  const [inventarisList, setInventarisList] = useState<InventarisItem[]>(cached?.inv ?? []);
  const [pedomanList, setPedomanList] = useState<PedomanItem[]>(cached?.ped ?? []);

  const [searchQ, setSearchQ] = useState("");
  const [kondisiFilter, setKondisiFilter] = useState("");
  const [pedomanFilter, setPedomanFilter] = useState<"all" | "berlaku" | "arsip">("all");

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  useSearchShortcut(searchInputRef);

  // Inventaris Create / Edit Modal
  const [invModalOpen, setInvModalOpen] = useState(false);
  const [editingInv, setEditingInv] = useState<InventarisItem | null>(null);
  const [invKode, setInvKode] = useState("");
  const [invNama, setInvNama] = useState("");
  const [invKategori, setInvKategori] = useState("peralatan");
  const [invJumlah, setInvJumlah] = useState<number>(1);
  const [invKondisi, setInvKondisi] = useState<string>("baik");
  const [invLokasi, setInvLokasi] = useState("Sekretariat RisTI");
  const [invTanggal, setInvTanggal] = useState(todayIsoDate);
  const [invSumberDana, setInvSumberDana] = useState("");
  const [savingInv, setSavingInv] = useState(false);

  // Pinjam / Kembali Modal
  const [mutasiModal, setMutasiModal] = useState<{
    mode: "pinjam" | "kembali";
    item: InventarisItem;
  } | null>(null);
  const [mutasiJumlah, setMutasiJumlah] = useState<number>(1);
  const [mutasiKeterangan, setMutasiKeterangan] = useState("");
  const [savingMutasi, setSavingMutasi] = useState(false);

  // Riwayat Inventaris Modal
  const [riwayatTarget, setRiwayatTarget] = useState<InventarisItem | null>(null);
  const [riwayatRows, setRiwayatRows] = useState<InventarisRiwayatItem[]>([]);
  const [loadingRiwayat, setLoadingRiwayat] = useState(false);

  // Pedoman Create / Edit / Versi Baru Modal
  const [pedModalMode, setPedModalMode] = useState<"create" | "edit" | "versi-baru" | null>(null);
  const [activePedoman, setActivePedoman] = useState<PedomanItem | null>(null);
  const [pedJudul, setPedJudul] = useState("");
  const [pedKategori, setPedKategori] = useState("SOP Organisasi");
  const [pedTanggal, setPedTanggal] = useState(todayIsoDate);
  const [pedFile, setPedFile] = useState<File | null>(null);
  const [pedFileError, setPedFileError] = useState<string | null>(null);
  const [savingPed, setSavingPed] = useState(false);

  const persistCache = useCallback(
    (inv: InventarisItem[], ped: PedomanItem[]) => {
      setAdminCache(cacheKey, { inv, ped });
    },
    [cacheKey],
  );

  const fetchInvAndPedoman = useCallback(async (): Promise<InvPedomanCache> => {
    const [inv, ped] = await Promise.all([
      listInventaris(token),
      listPedoman(token),
    ]);
    return { inv, ped };
  }, [token]);

  async function loadAll() {
    setSyncing(true);
    setFeedback(null);
    try {
      const { inv, ped } = await fetchInvAndPedoman();
      setInventarisList(inv);
      setPedomanList(ped);
      persistCache(inv, ped);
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
    fetchInvAndPedoman()
      .then(({ inv, ped }) => {
        if (!active) return;
        setInventarisList(inv);
        setPedomanList(ped);
        persistCache(inv, ped);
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
  }, [fetchInvAndPedoman, persistCache, onUnauthorized]);

  const invStats = useMemo(() => {
    const totalJenis = inventarisList.length;
    const unitTersedia = inventarisList.reduce((acc, i) => acc + i.tersedia, 0);
    const unitDipinjam = inventarisList.reduce((acc, i) => acc + i.dipinjam, 0);
    const perhatian = inventarisList.filter((i) => i.kondisi !== "baik").length;
    return { totalJenis, unitTersedia, unitDipinjam, perhatian };
  }, [inventarisList]);

  const filteredInventaris = useMemo(() => {
    const q = searchQ.trim().toLowerCase();
    return inventarisList.filter((item) => {
      if (kondisiFilter && item.kondisi !== kondisiFilter) return false;
      if (
        q &&
        !item.kode.toLowerCase().includes(q) &&
        !item.nama.toLowerCase().includes(q) &&
        !item.kategori.toLowerCase().includes(q) &&
        !item.lokasi.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [inventarisList, searchQ, kondisiFilter]);

  const filteredPedoman = useMemo(() => {
    const q = searchQ.trim().toLowerCase();
    return pedomanList.filter((p) => {
      if (pedomanFilter === "berlaku" && !p.berlaku) return false;
      if (pedomanFilter === "arsip" && p.berlaku) return false;
      if (
        q &&
        !p.judul.toLowerCase().includes(q) &&
        !p.kategori.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [pedomanList, searchQ, pedomanFilter]);

  // --- Handlers: Inventaris ---
  function openCreateInv() {
    setEditingInv(null);
    setInvKode("");
    setInvNama("");
    setInvKategori("peralatan");
    setInvJumlah(1);
    setInvKondisi("baik");
    setInvLokasi("Sekretariat RisTI");
    setInvTanggal(todayIsoDate());
    setInvSumberDana("");
    setInvModalOpen(true);
  }

  function openEditInv(item: InventarisItem) {
    setEditingInv(item);
    setInvKode(item.kode);
    setInvNama(item.nama);
    setInvKategori(item.kategori);
    setInvJumlah(item.jumlah);
    setInvKondisi(item.kondisi);
    setInvLokasi(item.lokasi);
    setInvTanggal(item.tanggal_perolehan || todayIsoDate());
    setInvSumberDana(item.sumber_dana);
    setInvModalOpen(true);
  }

  async function handleSaveInv(e: React.FormEvent) {
    e.preventDefault();
    setSavingInv(true);
    setFeedback(null);
    try {
      if (editingInv) {
        const updated = await patchInventaris(token, editingInv.id, {
          nama: invNama.trim(),
          kategori: invKategori.trim(),
          jumlah: invJumlah,
          kondisi: invKondisi,
          lokasi: invLokasi.trim(),
        });
        const nextInv = inventarisList.map((x) => (x.id === updated.id ? updated : x));
        setInventarisList(nextInv);
        persistCache(nextInv, pedomanList);
        setFeedback({ kind: "success", text: `Inventaris "${updated.nama}" berhasil diperbarui.` });
      } else {
        const created = await createInventaris(token, {
          kode: invKode.trim().toUpperCase(),
          nama: invNama.trim(),
          kategori: invKategori.trim(),
          jumlah: invJumlah,
          kondisi: invKondisi,
          lokasi: invLokasi.trim(),
          tanggal_perolehan: invTanggal,
          sumber_dana: invSumberDana.trim(),
        });
        const nextInv = [...inventarisList, created].sort((a, b) =>
          a.nama.localeCompare(b.nama),
        );
        setInventarisList(nextInv);
        persistCache(nextInv, pedomanList);
        setFeedback({
          kind: "success",
          text: `Barang "${created.nama}" (${created.kode}) berhasil didaftarkan ke inventaris.`,
        });
      }
      setInvModalOpen(false);
    } catch (err) {
      if (isUnauthorizedError(err)) {
        onUnauthorized();
        return;
      }
      setFeedback({ kind: "error", text: extractErrorMessage(err) });
    } finally {
      setSavingInv(false);
    }
  }

  function openMutasi(mode: "pinjam" | "kembali", item: InventarisItem) {
    setMutasiModal({ mode, item });
    setMutasiJumlah(1);
    setMutasiKeterangan("");
  }

  async function handleSaveMutasi(e: React.FormEvent) {
    e.preventDefault();
    if (!mutasiModal) return;
    setSavingMutasi(true);
    setFeedback(null);
    try {
      const updated =
        mutasiModal.mode === "pinjam"
          ? await pinjamInventaris(
              token,
              mutasiModal.item.id,
              mutasiJumlah,
              mutasiKeterangan.trim(),
            )
          : await kembaliInventaris(
              token,
              mutasiModal.item.id,
              mutasiJumlah,
              mutasiKeterangan.trim(),
            );
      const nextInv = inventarisList.map((x) => (x.id === updated.id ? updated : x));
      setInventarisList(nextInv);
      persistCache(nextInv, pedomanList);
      setFeedback({
        kind: "success",
        text:
          mutasiModal.mode === "pinjam"
            ? `Peminjaman ${mutasiJumlah} unit "${updated.nama}" berhasil dicatat.`
            : `Pengembalian ${mutasiJumlah} unit "${updated.nama}" berhasil dicatat.`,
      });
      setMutasiModal(null);
    } catch (err) {
      if (isUnauthorizedError(err)) {
        onUnauthorized();
        return;
      }
      setFeedback({ kind: "error", text: extractErrorMessage(err) });
    } finally {
      setSavingMutasi(false);
    }
  }

  async function openRiwayat(item: InventarisItem) {
    setRiwayatTarget(item);
    setLoadingRiwayat(true);
    try {
      const rows = await riwayatInventaris(token, item.id);
      setRiwayatRows(rows);
    } catch (err) {
      if (isUnauthorizedError(err)) {
        onUnauthorized();
        return;
      }
      setFeedback({ kind: "error", text: extractErrorMessage(err) });
    } finally {
      setLoadingRiwayat(false);
    }
  }

  // --- Handlers: Pedoman ---
  function openCreatePed() {
    setActivePedoman(null);
    setPedJudul("");
    setPedKategori("SOP Organisasi");
    setPedTanggal(todayIsoDate());
    setPedFile(null);
    setPedFileError(null);
    setPedModalMode("create");
  }

  function openEditPed(item: PedomanItem) {
    setActivePedoman(item);
    setPedJudul(item.judul);
    setPedKategori(item.kategori);
    setPedTanggal(item.tanggal_berlaku || todayIsoDate());
    setPedFile(null);
    setPedFileError(null);
    setPedModalMode("edit");
  }

  function openVersiBaruPed(item: PedomanItem) {
    setActivePedoman(item);
    setPedJudul(item.judul);
    setPedKategori(item.kategori);
    setPedTanggal(todayIsoDate());
    setPedFile(null);
    setPedFileError(null);
    setPedModalMode("versi-baru");
  }

  async function handleSavePedoman(e: React.FormEvent) {
    e.preventDefault();
    if (!pedModalMode) return;
    const invalidMsg = validateUploadFile(pedFile, 10, ["pdf", "docx", "png", "jpg"]);
    if (invalidMsg) {
      setPedFileError(invalidMsg);
      return;
    }
    setPedFileError(null);
    setSavingPed(true);
    setFeedback(null);
    try {
      let uploadedFileId: number | null | undefined = activePedoman?.file_id;
      if (pedFile) {
        const uploaded = await uploadAdminFile(token, {
          file: pedFile,
          visibility: "umum",
          entity_type: "pedoman",
          entity_id: activePedoman?.id ?? 0,
        });
        uploadedFileId = uploaded.id;
      }

      if (pedModalMode === "create") {
        const created = await createPedoman(token, {
          judul: pedJudul.trim(),
          kategori: pedKategori.trim(),
          tanggal_berlaku: pedTanggal,
          file_id: uploadedFileId ?? null,
        });
        const nextPed = [created, ...pedomanList];
        setPedomanList(nextPed);
        persistCache(inventarisList, nextPed);
        setFeedback({
          kind: "success",
          text: `Pedoman "${created.judul}" (v${created.versi}) berhasil diterbitkan.`,
        });
      } else if (pedModalMode === "edit" && activePedoman) {
        const updated = await patchPedoman(token, activePedoman.id, {
          judul: pedJudul.trim(),
          kategori: pedKategori.trim(),
          tanggal_berlaku: pedTanggal,
          ...(uploadedFileId ? { file_id: uploadedFileId } : {}),
        });
        const nextPed = pedomanList.map((p) => (p.id === updated.id ? updated : p));
        setPedomanList(nextPed);
        persistCache(inventarisList, nextPed);
        setFeedback({ kind: "success", text: `Data pedoman "${updated.judul}" diperbarui.` });
      } else if (pedModalMode === "versi-baru" && activePedoman) {
        const createdNew = await versiBaruPedoman(token, activePedoman.id, {
          judul: pedJudul.trim(),
          kategori: pedKategori.trim(),
          tanggal_berlaku: pedTanggal,
          file_id: uploadedFileId ?? null,
        });
        const refreshed = await listPedoman(token);
        setPedomanList(refreshed);
        persistCache(inventarisList, refreshed);
        setFeedback({
          kind: "success",
          text: `Versi baru v${createdNew.versi} untuk "${createdNew.judul}" kini berlaku aktif (versi lama otomatis diarsipkan).`,
        });
      }
      setPedModalMode(null);
    } catch (err) {
      if (isUnauthorizedError(err)) {
        onUnauthorized();
        return;
      }
      setFeedback({ kind: "error", text: extractErrorMessage(err) });
    } finally {
      setSavingPed(false);
    }
  }

  async function handleDownloadFile(fileId: number, fallback: string) {
    try {
      await downloadProtectedAdminFile(token, fileId, fallback);
    } catch (err) {
      if (isUnauthorizedError(err)) {
        onUnauthorized();
        return;
      }
      setFeedback({ kind: "error", text: extractErrorMessage(err) });
    }
  }

  if (loading) {
    return (
      <div className="space-y-5">
        <StatCardsSkeleton count={4} />
        <TableSkeleton rows={5} cols={5} />
      </div>
    );
  }

  const hasFilter =
    Boolean(searchQ.trim()) ||
    (subTab === "inventaris" ? Boolean(kondisiFilter) : pedomanFilter !== "all");
  const shownCount =
    subTab === "inventaris" ? filteredInventaris.length : filteredPedoman.length;
  const totalCount =
    subTab === "inventaris" ? inventarisList.length : pedomanList.length;

  return (
    <div className="space-y-5">
      <SectionHeader
        icon={faBoxesStacked}
        title="Inventaris Aset & Dokumen Pedoman"
        description="Kendalikan stok peminjaman barang sekretariat beserta riwayat mutasi dan versi dokumen pedoman resmi."
        refreshing={syncing}
        actions={
          <>
            <button
              type="button"
              disabled={syncing}
              onClick={() => void loadAll()}
              className={BTN_SECONDARY}
            >
              <FaIcon icon={faArrowRotateRight} spin={syncing} className="h-3.5 w-3.5" />
              Segarkan
            </button>
            {canWrite ? (
              subTab === "inventaris" ? (
                <button type="button" onClick={openCreateInv} className={BTN_MAROON}>
                  <FaIcon icon={faPlus} className="h-3.5 w-3.5" />
                  Tambah Inventaris
                </button>
              ) : (
                <button type="button" onClick={openCreatePed} className={BTN_MAROON}>
                  <FaIcon icon={faPlus} className="h-3.5 w-3.5" />
                  Terbitkan Pedoman
                </button>
              )
            ) : null}
          </>
        }
      />

      <FeedbackBanner
        feedback={feedback}
        onDismiss={() => setFeedback(null)}
        onRetry={() => void loadAll()}
      />

      {/* Sub-Navigasi & Pencarian */}
      <div className={`${CARD_CLASS} space-y-3 p-3.5 sm:p-4`}>
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div className="inline-flex rounded-xl border border-stone-200 bg-stone-100 p-1">
            <button
              type="button"
              onClick={() => setSubTab("inventaris")}
              className={`inline-flex min-h-9 items-center gap-2 rounded-lg px-3.5 py-1.5 text-xs sm:text-sm font-bold transition-colors ${
                subTab === "inventaris"
                  ? "bg-red-900 text-white"
                  : "text-stone-700 hover:text-red-900"
              }`}
            >
              <FaIcon icon={faWarehouse} className="h-3.5 w-3.5" />
              Inventaris Barang ({inventarisList.length})
            </button>
            <button
              type="button"
              onClick={() => setSubTab("pedoman")}
              className={`inline-flex min-h-9 items-center gap-2 rounded-lg px-3.5 py-1.5 text-xs sm:text-sm font-bold transition-colors ${
                subTab === "pedoman"
                  ? "bg-red-900 text-white"
                  : "text-stone-700 hover:text-red-900"
              }`}
            >
              <FaIcon icon={faBook} className="h-3.5 w-3.5" />
              Pedoman Berversi ({pedomanList.length})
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
                  subTab === "inventaris"
                    ? "Cari kode, nama barang, lokasi... ( / )"
                    : "Cari judul / kategori pedoman... ( / )"
                }
                className={`${INPUT_CLASS} pl-9`}
              />
            </div>

            {subTab === "inventaris" ? (
              <select
                value={kondisiFilter}
                onChange={(e) => setKondisiFilter(e.target.value)}
                aria-label="Filter kondisi barang"
                className={`${SELECT_CLASS} sm:w-44`}
              >
                <option value="">Semua Kondisi</option>
                {KONDISI_OPTIONS.map((k) => (
                  <option key={k} value={k}>
                    Kondisi: {k}
                  </option>
                ))}
              </select>
            ) : (
              <select
                value={pedomanFilter}
                onChange={(e) =>
                  setPedomanFilter(e.target.value as "all" | "berlaku" | "arsip")
                }
                aria-label="Filter status pedoman"
                className={`${SELECT_CLASS} sm:w-44`}
              >
                <option value="all">Semua Versi</option>
                <option value="berlaku">Berlaku Aktif</option>
                <option value="arsip">Arsip Versi Lama</option>
              </select>
            )}
          </div>
        </div>

        {hasFilter ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs sm:text-[13px] text-red-950">
            <span className="inline-flex items-center gap-1.5 font-medium">
              <FaIcon icon={faFilter} className="h-3.5 w-3.5 text-red-900" />
              Menampilkan <strong>{shownCount}</strong> dari <strong>{totalCount}</strong> data
            </span>
            <button
              type="button"
              onClick={() => {
                setSearchQ("");
                setKondisiFilter("");
                setPedomanFilter("all");
              }}
              className="inline-flex items-center gap-1 font-bold text-red-900 hover:underline"
            >
              <FaIcon icon={faRotateLeft} className="h-3 w-3" />
              Reset Filter
            </button>
          </div>
        ) : null}
      </div>

      {/* 1. TAB INVENTARIS */}
      {subTab === "inventaris" ? (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className={`${CARD_CLASS} p-3.5`}>
              <p className="text-xs font-semibold text-stone-600">Jenis Aset</p>
              <p className="mt-1 text-xl sm:text-2xl font-extrabold text-stone-900">
                {invStats.totalJenis}
              </p>
            </div>
            <div className={`${CARD_CLASS} p-3.5`}>
              <p className="text-xs font-semibold text-emerald-800">Unit Tersedia</p>
              <p className="mt-1 text-xl sm:text-2xl font-extrabold text-emerald-900">
                {invStats.unitTersedia}
              </p>
            </div>
            <div className={`${CARD_CLASS} p-3.5`}>
              <p className="text-xs font-semibold text-red-900">Sedang Dipinjam</p>
              <p className="mt-1 text-xl sm:text-2xl font-extrabold text-red-900">
                {invStats.unitDipinjam}
              </p>
            </div>
            <div className={`${CARD_CLASS} p-3.5`}>
              <p className="text-xs font-semibold text-amber-800">Rusak / Hilang</p>
              <p className="mt-1 text-xl sm:text-2xl font-extrabold text-amber-900">
                {invStats.perhatian}
              </p>
            </div>
          </div>

          {filteredInventaris.length === 0 ? (
            <EmptyState
              icon={faBoxesStacked}
              title="Belum ada barang inventaris"
              description="Daftarkan aset sekretariat dengan kode unik agar peminjaman dan pengembalian tercatat tertib."
              action={
                canWrite ? (
                  <button type="button" onClick={openCreateInv} className={BTN_MAROON}>
                    <FaIcon icon={faPlus} className="h-3.5 w-3.5" />
                    Daftarkan Barang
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
                      <th className="px-4 py-3">Kode & Nama Barang</th>
                      <th className="px-4 py-3">Lokasi & Kategori</th>
                      <th className="px-4 py-3">Ketersediaan Stok</th>
                      <th className="px-4 py-3">Kondisi</th>
                      <th className="px-4 py-3 text-right">Mutasi & Riwayat</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-200">
                    {filteredInventaris.map((item) => {
                      const availRatio =
                        item.jumlah > 0
                          ? Math.min(100, Math.round((item.tersedia / item.jumlah) * 100))
                          : 0;
                      return (
                        <tr key={item.id} className="transition-colors hover:bg-stone-50">
                          <td className="px-4 py-3.5 align-top">
                            <CopyCodeBadge code={item.kode} />
                            <p className="mt-1 font-bold text-stone-900">{item.nama}</p>
                          </td>
                          <td className="px-4 py-3.5 align-top text-xs sm:text-sm text-stone-800">
                            <p className="font-medium">{item.lokasi || "Sekretariat"}</p>
                            <p className="text-xs text-stone-600 capitalize">
                              {item.kategori || "umum"}
                            </p>
                          </td>
                          <td className="px-4 py-3.5 align-top whitespace-nowrap">
                            <p className="text-xs sm:text-sm font-semibold text-stone-800">
                              Tersedia: <strong className="text-emerald-900">{item.tersedia}</strong> /{" "}
                              {item.jumlah}
                            </p>
                            <div className="mt-1.5 h-1.5 w-28 overflow-hidden rounded-full bg-stone-200">
                              <div
                                className={`h-full ${item.tersedia > 0 ? "bg-emerald-700" : "bg-red-900"}`}
                                style={{ width: `${availRatio}%` }}
                              />
                            </div>
                            {item.dipinjam > 0 ? (
                              <p className="mt-1 text-xs font-semibold text-red-900">
                                Dipinjam: {item.dipinjam} unit
                              </p>
                            ) : (
                              <p className="mt-1 text-xs text-stone-500">Stok utuh</p>
                            )}
                          </td>
                          <td className="px-4 py-3.5 align-top">
                            <StatusBadge status={item.kondisi} />
                          </td>
                          <td className="px-4 py-3.5 align-top">
                            <div className="flex flex-wrap items-center justify-end gap-1.5">
                              {canWrite ? (
                                <>
                                  <button
                                    type="button"
                                    disabled={item.tersedia <= 0 || item.kondisi === "hilang"}
                                    onClick={() => openMutasi("pinjam", item)}
                                    className={BTN_SECONDARY}
                                  >
                                    <FaIcon icon={faHandHolding} className="h-3.5 w-3.5 text-red-900" />
                                    Pinjam
                                  </button>
                                  <button
                                    type="button"
                                    disabled={item.dipinjam <= 0}
                                    onClick={() => openMutasi("kembali", item)}
                                    className={BTN_SECONDARY}
                                  >
                                    <FaIcon icon={faRotateLeft} className="h-3.5 w-3.5 text-emerald-700" />
                                    Kembali
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => openEditInv(item)}
                                    aria-label={`Ubah inventaris ${item.nama}`}
                                    className={BTN_SECONDARY}
                                  >
                                    <FaIcon icon={faPenToSquare} className="h-3.5 w-3.5 text-red-900" />
                                  </button>
                                </>
                              ) : null}
                              <button
                                type="button"
                                onClick={() => void openRiwayat(item)}
                                className={BTN_GHOST_MAROON}
                              >
                                <FaIcon icon={faClockRotateLeft} className="h-3.5 w-3.5" />
                                Riwayat
                              </button>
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
        </>
      ) : /* 2. TAB PEDOMAN */
      filteredPedoman.length === 0 ? (
        <EmptyState
          icon={faFileShield}
          title="Belum ada Dokumen Pedoman"
          description="Unggah AD/ART, GBHO, atau SOP kesekretariatan lengkap dengan pelacakan versi yang berlaku."
          action={
            canWrite ? (
              <button type="button" onClick={openCreatePed} className={BTN_MAROON}>
                <FaIcon icon={faPlus} className="h-3.5 w-3.5" />
                Terbitkan Pedoman Pertama
              </button>
            ) : undefined
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
          {filteredPedoman.map((item) => (
            <article
              key={item.id}
              className={`${CARD_CLASS} flex flex-col justify-between p-4 sm:p-5 transition-colors ${
                item.berlaku
                  ? "border-l-4 border-l-red-900 hover:border-red-900"
                  : "bg-stone-50"
              }`}
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <span className="text-xs font-bold uppercase text-red-900">
                      {item.kategori || "Pedoman Umum"} · Versi v{item.versi}
                    </span>
                    <h3 className="mt-1 text-base sm:text-lg font-bold text-stone-900">
                      {item.judul}
                    </h3>
                  </div>
                  <StatusBadge
                    status={item.berlaku ? "berlaku" : "arsip"}
                    label={item.berlaku ? `Berlaku · v${item.versi}` : `Arsip · v${item.versi}`}
                  />
                </div>
                <p className="mt-2 text-xs sm:text-[13px] text-stone-700">
                  Tanggal mulai berlaku:{" "}
                  <strong>{formatDateId(item.tanggal_berlaku) || "Sejak diterbitkan"}</strong>
                </p>
              </div>

              <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-stone-200 pt-3">
                <div>
                  {item.file_id ? (
                    <button
                      type="button"
                      onClick={() =>
                        void handleDownloadFile(
                          item.file_id!,
                          `pedoman-v${item.versi}-${item.id}.pdf`,
                        )
                      }
                      className={BTN_GHOST_MAROON}
                    >
                      <FaIcon icon={faDownload} className="h-3.5 w-3.5" />
                      Unduh Dokumen
                    </button>
                  ) : (
                    <span className="text-xs text-stone-500">Tanpa lampiran berkas</span>
                  )}
                </div>

                {canWrite ? (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => openEditPed(item)}
                      className={BTN_SECONDARY}
                    >
                      <FaIcon icon={faPenToSquare} className="h-3.5 w-3.5 text-red-900" />
                      Ubah
                    </button>
                    {item.berlaku ? (
                      <button
                        type="button"
                        onClick={() => openVersiBaruPed(item)}
                        className={BTN_MAROON}
                      >
                        <FaIcon icon={faLayerGroup} className="h-3.5 w-3.5" />
                        Naik Versi (v{item.versi + 1})
                      </button>
                    ) : null}
                  </div>
                ) : null}
              </div>
            </article>
          ))}
        </div>
      )}

      {/* MODAL: Tambah / Ubah Inventaris */}
      <ModalDialog
        open={invModalOpen}
        title={editingInv ? `Ubah Inventaris (${editingInv.kode})` : "Tambah Barang Inventaris"}
        subtitle="Kode barang bersifat unik. Jumlah total tidak boleh lebih kecil dari unit yang sedang dipinjam."
        icon={faWarehouse}
        onClose={() => (savingInv ? undefined : setInvModalOpen(false))}
      >
        <form onSubmit={handleSaveInv} className="space-y-4">
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
            <div>
              <label className={LABEL_CLASS}>Kode Barang *</label>
              <input
                required
                autoFocus={!editingInv}
                disabled={Boolean(editingInv)}
                minLength={2}
                maxLength={60}
                value={invKode}
                onChange={(e) => setInvKode(e.target.value)}
                placeholder="INV-PRO-01"
                className={`${INPUT_CLASS} font-mono uppercase`}
              />
            </div>
            <div className="sm:col-span-2">
              <label className={LABEL_CLASS}>Nama Barang *</label>
              <input
                required
                autoFocus={Boolean(editingInv)}
                minLength={2}
                maxLength={200}
                value={invNama}
                onChange={(e) => setInvNama(e.target.value)}
                placeholder="Proyektor Epson EB-X500"
                className={INPUT_CLASS}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
            <div>
              <label className={LABEL_CLASS}>Kategori</label>
              <input
                list="sekum-inv-kat-list"
                maxLength={60}
                value={invKategori}
                onChange={(e) => setInvKategori(e.target.value)}
                placeholder="elektronik / atribut"
                className={INPUT_CLASS}
              />
              <datalist id="sekum-inv-kat-list">
                {KATEGORI_INV_SUGGESTIONS.map((item) => (
                  <option key={item} value={item} />
                ))}
              </datalist>
            </div>
            <div>
              <label className={LABEL_CLASS}>
                Jumlah Total {editingInv && editingInv.dipinjam > 0 ? `(min ${editingInv.dipinjam})` : "*"}
              </label>
              <input
                required
                type="number"
                min={editingInv ? editingInv.dipinjam : 0}
                value={invJumlah}
                onChange={(e) => setInvJumlah(Math.max(0, Number(e.target.value) || 0))}
                className={INPUT_CLASS}
              />
            </div>
            <div>
              <label className={LABEL_CLASS}>Kondisi</label>
              <select
                value={invKondisi}
                onChange={(e) => setInvKondisi(e.target.value)}
                className={SELECT_CLASS}
              >
                {KONDISI_OPTIONS.map((k) => (
                  <option key={k} value={k}>
                    {k}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            <div>
              <label className={LABEL_CLASS}>Lokasi Penyimpanan</label>
              <input
                maxLength={200}
                value={invLokasi}
                onChange={(e) => setInvLokasi(e.target.value)}
                className={INPUT_CLASS}
              />
            </div>
            {!editingInv ? (
              <div>
                <label className={LABEL_CLASS}>Tanggal Perolehan</label>
                <input
                  type="date"
                  value={invTanggal}
                  onChange={(e) => setInvTanggal(e.target.value)}
                  className={INPUT_CLASS}
                />
              </div>
            ) : null}
          </div>

          {!editingInv ? (
            <div>
              <label className={LABEL_CLASS}>Sumber Dana / Hibah</label>
              <input
                maxLength={120}
                value={invSumberDana}
                onChange={(e) => setInvSumberDana(e.target.value)}
                placeholder="Kas Organisasi / Hibah Fakultas"
                className={INPUT_CLASS}
              />
            </div>
          ) : null}

          <div className="flex justify-end gap-2.5 pt-2">
            <button
              type="button"
              disabled={savingInv}
              onClick={() => setInvModalOpen(false)}
              className={BTN_SECONDARY}
            >
              Batal
            </button>
            <button type="submit" disabled={savingInv} className={BTN_MAROON}>
              {savingInv ? <FaIcon icon={faSpinner} spin className="h-4 w-4" /> : null}
              {editingInv ? "Simpan Perubahan" : "Simpan Inventaris"}
            </button>
          </div>
        </form>
      </ModalDialog>

      {/* MODAL: Peminjaman / Pengembalian Barang */}
      <ModalDialog
        open={Boolean(mutasiModal)}
        title={
          mutasiModal
            ? `${mutasiModal.mode === "pinjam" ? "Catat Peminjaman" : "Catat Pengembalian"} · ${mutasiModal.item.nama}`
            : "Mutasi Inventaris"
        }
        subtitle={
          mutasiModal
            ? `Tersedia saat ini: ${mutasiModal.item.tersedia} unit · Sedang dipinjam: ${mutasiModal.item.dipinjam} unit`
            : undefined
        }
        icon={mutasiModal?.mode === "pinjam" ? faHandHolding : faRotateLeft}
        maxWidthClass="max-w-md"
        onClose={() => (savingMutasi ? undefined : setMutasiModal(null))}
      >
        {mutasiModal ? (
          <form onSubmit={handleSaveMutasi} className="space-y-4">
            <div>
              <label className={LABEL_CLASS}>
                Jumlah Unit ({mutasiModal.mode === "pinjam" ? `maks ${mutasiModal.item.tersedia}` : `maks ${mutasiModal.item.dipinjam}`}) *
              </label>
              <input
                required
                type="number"
                min={1}
                max={
                  mutasiModal.mode === "pinjam"
                    ? mutasiModal.item.tersedia
                    : mutasiModal.item.dipinjam
                }
                value={mutasiJumlah}
                onChange={(e) => setMutasiJumlah(Math.max(1, Number(e.target.value) || 1))}
                className={INPUT_CLASS}
              />
            </div>
            <div>
              <label className={LABEL_CLASS}>Keterangan Peminjam / Kondisi Kembali *</label>
              <textarea
                required
                autoFocus
                rows={3}
                maxLength={300}
                value={mutasiKeterangan}
                onChange={(e) => setMutasiKeterangan(e.target.value)}
                placeholder={
                  mutasiModal.mode === "pinjam"
                    ? "Contoh: Dipinjam Divisi Acara (Budi) untuk Workshop..."
                    : "Contoh: Dikembalikan lengkap dalam kondisi baik..."
                }
                className={INPUT_CLASS}
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={savingMutasi}
                onClick={() => setMutasiModal(null)}
                className={BTN_SECONDARY}
              >
                Batal
              </button>
              <button type="submit" disabled={savingMutasi} className={BTN_MAROON}>
                {savingMutasi ? <FaIcon icon={faSpinner} spin className="h-4 w-4" /> : null}
                {mutasiModal.mode === "pinjam" ? "Konfirmasi Pinjam" : "Konfirmasi Kembali"}
              </button>
            </div>
          </form>
        ) : null}
      </ModalDialog>

      {/* MODAL: Riwayat Mutasi Barang */}
      <ModalDialog
        open={Boolean(riwayatTarget)}
        title={riwayatTarget ? `Riwayat Mutasi · ${riwayatTarget.nama}` : "Riwayat Barang"}
        subtitle={riwayatTarget ? `Kode aset: ${riwayatTarget.kode}` : undefined}
        icon={faClockRotateLeft}
        onClose={() => setRiwayatTarget(null)}
      >
        {loadingRiwayat ? (
          <div className="space-y-2.5">
            <SkeletonBlock className="h-14 rounded-lg" />
            <SkeletonBlock className="h-14 rounded-lg" />
            <SkeletonBlock className="h-14 rounded-lg" />
          </div>
        ) : riwayatRows.length === 0 ? (
          <p className="py-6 text-center text-xs sm:text-sm text-stone-600">
            Belum ada catatan riwayat untuk barang ini.
          </p>
        ) : (
          <div className="admin-scroll max-h-96 space-y-2.5 overflow-y-auto pr-1.5">
            {riwayatRows.map((r) => (
              <div
                key={r.id}
                className="rounded-xl border border-stone-200 bg-stone-50 p-3 text-xs sm:text-sm"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <StatusBadge status={r.jenis} />
                    {r.jumlah > 0 ? (
                      <span className="font-bold text-stone-900">{r.jumlah} unit</span>
                    ) : null}
                  </div>
                  <span className="text-xs text-stone-600">{formatEpochId(r.created_at)}</span>
                </div>
                {r.keterangan ? (
                  <p className="mt-1.5 text-stone-800">{r.keterangan}</p>
                ) : null}
              </div>
            ))}
          </div>
        )}
      </ModalDialog>

      {/* MODAL: Tambah / Ubah / Versi Baru Pedoman */}
      <ModalDialog
        open={Boolean(pedModalMode)}
        title={
          pedModalMode === "create"
            ? "Terbitkan Dokumen Pedoman Baru (v1)"
            : pedModalMode === "versi-baru" && activePedoman
              ? `Terbitkan Versi Baru (v${activePedoman.versi + 1})`
              : "Ubah Metadata Pedoman"
        }
        subtitle={
          pedModalMode === "versi-baru"
            ? "Versi sebelumnya akan otomatis dipindahkan ke status Arsip dan versi baru langsung dinyatakan berlaku."
            : "Unggah dokumen resmi SOP, AD/ART, atau panduan kerja organisasi."
        }
        icon={faFileShield}
        onClose={() => (savingPed ? undefined : setPedModalMode(null))}
      >
        <form onSubmit={handleSavePedoman} className="space-y-4">
          {pedFileError ? (
            <FeedbackBanner
              feedback={{ kind: "error", text: pedFileError }}
              onDismiss={() => setPedFileError(null)}
            />
          ) : null}
          <div>
            <label className={LABEL_CLASS}>Judul Dokumen Pedoman *</label>
            <input
              required
              autoFocus
              minLength={2}
              maxLength={300}
              value={pedJudul}
              onChange={(e) => setPedJudul(e.target.value)}
              placeholder="Contoh: Pedoman Tata Naskah Dinas & Persuratan RisTI"
              className={INPUT_CLASS}
            />
          </div>
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            <div>
              <label className={LABEL_CLASS}>Kategori Pedoman</label>
              <input
                list="sekum-ped-kat-list"
                maxLength={60}
                value={pedKategori}
                onChange={(e) => setPedKategori(e.target.value)}
                placeholder="AD/ART / SOP / Panduan"
                className={INPUT_CLASS}
              />
              <datalist id="sekum-ped-kat-list">
                {KATEGORI_PEDOMAN_SUGGESTIONS.map((item) => (
                  <option key={item} value={item} />
                ))}
              </datalist>
            </div>
            <div>
              <label className={LABEL_CLASS}>Tanggal Mulai Berlaku</label>
              <input
                type="date"
                value={pedTanggal}
                onChange={(e) => setPedTanggal(e.target.value)}
                className={INPUT_CLASS}
              />
            </div>
          </div>
          <div>
            <label className={LABEL_CLASS}>
              Berkas Dokumen Resmi (PDF / DOCX maks. 10 MB, opsional)
            </label>
            <label className="flex min-h-11 cursor-pointer items-center gap-2.5 rounded-lg border border-dashed border-stone-300 bg-stone-50 px-3.5 py-2.5 text-xs sm:text-sm text-stone-700 hover:border-red-900 hover:bg-red-50">
              <FaIcon icon={faUpload} className="h-4 w-4 text-red-900" />
              <span className="truncate">
                {pedFile
                  ? pedFile.name
                  : activePedoman?.file_id
                    ? `Berkas tersimpan (#${activePedoman.file_id}) — klik untuk unggah berkas baru`
                    : "Pilih berkas dokumen pedoman..."}
              </span>
              <input
                type="file"
                accept=".pdf,.docx,.png,.jpg"
                onChange={(e) => {
                  const f = e.target.files?.[0] ?? null;
                  const err = validateUploadFile(f, 10, ["pdf", "docx", "png", "jpg"]);
                  setPedFileError(err);
                  setPedFile(err ? null : f);
                }}
                className="hidden"
              />
            </label>
          </div>
          <div className="flex justify-end gap-2.5 pt-2">
            <button
              type="button"
              disabled={savingPed}
              onClick={() => setPedModalMode(null)}
              className={BTN_SECONDARY}
            >
              Batal
            </button>
            <button type="submit" disabled={savingPed} className={BTN_MAROON}>
              {savingPed ? <FaIcon icon={faSpinner} spin className="h-4 w-4" /> : null}
              {pedModalMode === "versi-baru"
                ? "Terbitkan & Arsipkan Versi Lama"
                : "Simpan Pedoman"}
            </button>
          </div>
        </form>
      </ModalDialog>
    </div>
  );
}
