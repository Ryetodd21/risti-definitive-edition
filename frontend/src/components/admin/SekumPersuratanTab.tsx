"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  faArrowRotateRight,
  faDownload,
  faEnvelope,
  faEnvelopeOpenText,
  faEye,
  faFileLines,
  faFilePen,
  faFileSignature,
  faFilter,
  faInbox,
  faMagnifyingGlass,
  faPaperPlane,
  faPaperclip,
  faPenToSquare,
  faPlus,
  faRotateLeft,
  faShareNodes,
  faSpinner,
  faUpload,
  faWandMagicSparkles,
} from "@fortawesome/free-solid-svg-icons";
import {
  buatSuratDariTemplate,
  createDisposisi,
  createSuratKeluar,
  createSuratMasuk,
  createTemplateSurat,
  getNomorSuratBerikutnya,
  listDisposisi,
  listSuratKeluar,
  listSuratMasuk,
  listTemplateSurat,
  patchSuratKeluar,
  patchSuratMasuk,
  patchTemplateSurat,
  uploadAdminFile,
} from "@/lib/api";
import type {
  DisposisiItem,
  SuratKeluarItem,
  SuratMasukItem,
  TemplateSuratItem,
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
  StatusBadge,
  TableSkeleton,
  downloadProtectedAdminFile,
  extractErrorMessage,
  extractTemplateVariables,
  formatDateId,
  getAdminCache,
  isUnauthorizedError,
  setAdminCache,
  todayIsoDate,
  useSearchShortcut,
  validateUploadFile,
} from "./AdminUI";

const SURAT_MASUK_STATUSES = ["baru", "diproses", "selesai", "diarsipkan"] as const;
const SURAT_KELUAR_STATUSES = ["draf", "terkirim", "diarsipkan"] as const;
const KLASIFIKASI_SUGGESTIONS = [
  "umum",
  "undangan",
  "permohonan",
  "pemberitahuan",
  "penting",
] as const;
const JENIS_TEMPLATE_SUGGESTIONS = [
  "undangan",
  "permohonan",
  "tugas",
  "rekomendasi",
  "keterangan",
] as const;

export type PersuratanSubTab = "masuk" | "keluar" | "template";

interface PersuratanCache {
  sm: SuratMasukItem[];
  sk: SuratKeluarItem[];
  tpl: TemplateSuratItem[];
}

interface SekumPersuratanProps {
  token: string;
  canWrite: boolean;
  initialSubTab?: PersuratanSubTab;
  onUnauthorized: () => void;
}

export function SekumPersuratanTab({
  token,
  canWrite,
  initialSubTab = "masuk",
  onUnauthorized,
}: SekumPersuratanProps) {
  const cacheKey = `sekum:persuratan:${token.slice(-12)}`;
  const cached = getAdminCache<PersuratanCache>(cacheKey);

  const [subTab, setSubTab] = useState<PersuratanSubTab>(initialSubTab);
  const [loading, setLoading] = useState(!cached);
  const [syncing, setSyncing] = useState(false);
  const [feedback, setFeedback] = useState<FeedbackMessage | null>(null);

  const [suratMasukList, setSuratMasukList] = useState<SuratMasukItem[]>(cached?.sm ?? []);
  const [suratKeluarList, setSuratKeluarList] = useState<SuratKeluarItem[]>(cached?.sk ?? []);
  const [templateList, setTemplateList] = useState<TemplateSuratItem[]>(cached?.tpl ?? []);

  const [searchQ, setSearchQ] = useState("");
  const [statusFilter, setStatusFilter] = useState("");

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  useSearchShortcut(searchInputRef);

  // Next number preview
  const [nextNomorPreview, setNextNomorPreview] = useState<string>("");

  // Surat Masuk Modal
  const [smModalOpen, setSmModalOpen] = useState(false);
  const [editingSm, setEditingSm] = useState<SuratMasukItem | null>(null);
  const [smTanggalTerima, setSmTanggalTerima] = useState(todayIsoDate);
  const [smTanggalSurat, setSmTanggalSurat] = useState(todayIsoDate);
  const [smPengirim, setSmPengirim] = useState("");
  const [smPerihal, setSmPerihal] = useState("");
  const [smKlasifikasi, setSmKlasifikasi] = useState("umum");
  const [smStatus, setSmStatus] = useState("baru");
  const [smIsi, setSmIsi] = useState("");
  const [smFile, setSmFile] = useState<File | null>(null);
  const [smFileError, setSmFileError] = useState<string | null>(null);
  const [savingSm, setSavingSm] = useState(false);

  // Disposisi Modal
  const [disposisiSurat, setDisposisiSurat] = useState<SuratMasukItem | null>(null);
  const [disposisiList, setDisposisiList] = useState<DisposisiItem[]>([]);
  const [loadingDisposisi, setLoadingDisposisi] = useState(false);
  const [dispTujuan, setDispTujuan] = useState("");
  const [dispInstruksi, setDispInstruksi] = useState("");
  const [dispBatasWaktu, setDispBatasWaktu] = useState("");
  const [dispAutoProcess, setDispAutoProcess] = useState(true);
  const [savingDisposisi, setSavingDisposisi] = useState(false);

  // Surat Keluar Modal
  const [skModalOpen, setSkModalOpen] = useState(false);
  const [editingSk, setEditingSk] = useState<SuratKeluarItem | null>(null);
  const [skTanggal, setSkTanggal] = useState(todayIsoDate);
  const [skTujuan, setSkTujuan] = useState("");
  const [skPerihal, setSkPerihal] = useState("");
  const [skPenandatangan, setSkPenandatangan] = useState("");
  const [skStatus, setSkStatus] = useState("draf");
  const [skIsi, setSkIsi] = useState("");
  const [skFile, setSkFile] = useState<File | null>(null);
  const [skFileError, setSkFileError] = useState<string | null>(null);
  const [savingSk, setSavingSk] = useState(false);

  // Detail Viewer Modal
  const [previewSurat, setPreviewSurat] = useState<
    | { kind: "masuk"; item: SuratMasukItem }
    | { kind: "keluar"; item: SuratKeluarItem }
    | null
  >(null);

  // Template Modal (Create / Edit)
  const [tplModalOpen, setTplModalOpen] = useState(false);
  const [editingTpl, setEditingTpl] = useState<TemplateSuratItem | null>(null);
  const [tplNama, setTplNama] = useState("");
  const [tplJenis, setTplJenis] = useState("undangan");
  const [tplIsi, setTplIsi] = useState("");
  const [savingTpl, setSavingTpl] = useState(false);

  // Render Template -> Surat Keluar Modal
  const [useTplTarget, setUseTplTarget] = useState<TemplateSuratItem | null>(null);
  const [renderTanggal, setRenderTanggal] = useState(todayIsoDate);
  const [renderTujuan, setRenderTujuan] = useState("");
  const [renderPerihal, setRenderPerihal] = useState("");
  const [renderPenandatangan, setRenderPenandatangan] = useState("");
  const [renderVars, setRenderVars] = useState<Record<string, string>>({});
  const [renderingSurat, setRenderingSurat] = useState(false);

  const persistCache = useCallback(
    (sm: SuratMasukItem[], sk: SuratKeluarItem[], tpl: TemplateSuratItem[]) => {
      setAdminCache(cacheKey, { sm, sk, tpl });
    },
    [cacheKey],
  );

  const fetchPersuratanData = useCallback(async (): Promise<PersuratanCache> => {
    const [sm, sk, tpl] = await Promise.all([
      listSuratMasuk(token),
      listSuratKeluar(token),
      listTemplateSurat(token),
    ]);
    return { sm, sk, tpl };
  }, [token]);

  async function loadAll() {
    setSyncing(true);
    setFeedback(null);
    try {
      const { sm, sk, tpl } = await fetchPersuratanData();
      setSuratMasukList(sm);
      setSuratKeluarList(sk);
      setTemplateList(tpl);
      persistCache(sm, sk, tpl);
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
    fetchPersuratanData()
      .then(({ sm, sk, tpl }) => {
        if (!active) return;
        setSuratMasukList(sm);
        setSuratKeluarList(sk);
        setTemplateList(tpl);
        persistCache(sm, sk, tpl);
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
  }, [fetchPersuratanData, persistCache, onUnauthorized]);

  async function refreshNextNomor(jenis: "masuk" | "keluar", tanggal: string) {
    setNextNomorPreview("");
    try {
      const res = await getNomorSuratBerikutnya(token, jenis, tanggal);
      setNextNomorPreview(res.nomor_berikutnya);
    } catch {
      setNextNomorPreview("");
    }
  }

  // Filtered lists
  const filteredMasuk = useMemo(() => {
    const q = searchQ.trim().toLowerCase();
    return suratMasukList.filter((s) => {
      if (statusFilter && s.status !== statusFilter) return false;
      if (
        q &&
        !s.nomor.toLowerCase().includes(q) &&
        !s.pengirim.toLowerCase().includes(q) &&
        !s.perihal.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [suratMasukList, searchQ, statusFilter]);

  const filteredKeluar = useMemo(() => {
    const q = searchQ.trim().toLowerCase();
    return suratKeluarList.filter((s) => {
      if (statusFilter && s.status !== statusFilter) return false;
      if (
        q &&
        !s.nomor.toLowerCase().includes(q) &&
        !s.tujuan.toLowerCase().includes(q) &&
        !s.perihal.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [suratKeluarList, searchQ, statusFilter]);

  const filteredTemplates = useMemo(() => {
    const q = searchQ.trim().toLowerCase();
    if (!q) return templateList;
    return templateList.filter(
      (t) => t.nama.toLowerCase().includes(q) || t.jenis.toLowerCase().includes(q),
    );
  }, [templateList, searchQ]);

  const liveDetectedVars = useMemo(() => extractTemplateVariables(tplIsi), [tplIsi]);

  const liveRenderedPreview = useMemo(() => {
    if (!useTplTarget) return "";
    let body = useTplTarget.isi;
    for (const v of useTplTarget.variabel) {
      const val = renderVars[v]?.trim() || `[${v}]`;
      body = body.split(`{{${v}}}`).join(val);
    }
    return body;
  }, [useTplTarget, renderVars]);

  // --- Handlers: Surat Masuk ---
  function openCreateSm() {
    const tgl = todayIsoDate();
    setEditingSm(null);
    setSmTanggalTerima(tgl);
    setSmTanggalSurat(tgl);
    setSmPengirim("");
    setSmPerihal("");
    setSmKlasifikasi("umum");
    setSmStatus("baru");
    setSmIsi("");
    setSmFile(null);
    setSmFileError(null);
    setSmModalOpen(true);
    void refreshNextNomor("masuk", tgl);
  }

  function openEditSm(item: SuratMasukItem) {
    setEditingSm(item);
    setSmTanggalTerima(item.tanggal_terima);
    setSmTanggalSurat(item.tanggal_surat || item.tanggal_terima);
    setSmPengirim(item.pengirim);
    setSmPerihal(item.perihal);
    setSmKlasifikasi(item.klasifikasi || "umum");
    setSmStatus(item.status);
    setSmIsi(item.isi);
    setSmFile(null);
    setSmFileError(null);
    setSmModalOpen(true);
  }

  async function handleSaveSm(e: React.FormEvent) {
    e.preventDefault();
    const invalidMsg = validateUploadFile(smFile, 10, [
      "pdf",
      "png",
      "jpg",
      "jpeg",
      "webp",
      "docx",
    ]);
    if (invalidMsg) {
      setSmFileError(invalidMsg);
      return;
    }
    setSmFileError(null);
    setSavingSm(true);
    setFeedback(null);
    try {
      let uploadedFileId: number | null | undefined = editingSm?.file_id;
      if (smFile) {
        const uploaded = await uploadAdminFile(token, {
          file: smFile,
          visibility: "umum",
          entity_type: "surat_masuk",
          entity_id: editingSm?.id ?? 0,
        });
        uploadedFileId = uploaded.id;
      }

      if (editingSm) {
        const updated = await patchSuratMasuk(token, editingSm.id, {
          pengirim: smPengirim.trim(),
          perihal: smPerihal.trim(),
          klasifikasi: smKlasifikasi.trim(),
          status: smStatus,
          isi: smIsi.trim(),
          ...(uploadedFileId ? { file_id: uploadedFileId } : {}),
        });
        const nextSm = suratMasukList.map((s) => (s.id === updated.id ? updated : s));
        setSuratMasukList(nextSm);
        persistCache(nextSm, suratKeluarList, templateList);
        setFeedback({ kind: "success", text: `Surat masuk ${updated.nomor} berhasil diperbarui.` });
      } else {
        const created = await createSuratMasuk(token, {
          tanggal_terima: smTanggalTerima,
          tanggal_surat: smTanggalSurat,
          pengirim: smPengirim.trim(),
          perihal: smPerihal.trim(),
          klasifikasi: smKlasifikasi.trim(),
          isi: smIsi.trim(),
          file_id: uploadedFileId ?? null,
        });
        const nextSm = [created, ...suratMasukList];
        setSuratMasukList(nextSm);
        persistCache(nextSm, suratKeluarList, templateList);
        setFeedback({
          kind: "success",
          text: `Surat masuk tercatat otomatis dengan nomor agenda ${created.nomor}.`,
        });
      }
      setSmModalOpen(false);
    } catch (err) {
      if (isUnauthorizedError(err)) {
        onUnauthorized();
        return;
      }
      setFeedback({ kind: "error", text: extractErrorMessage(err) });
    } finally {
      setSavingSm(false);
    }
  }

  async function openDisposisiModal(item: SuratMasukItem) {
    setDisposisiSurat(item);
    setDispTujuan("");
    setDispInstruksi("");
    setDispBatasWaktu("");
    setDispAutoProcess(item.status === "baru");
    setLoadingDisposisi(true);
    try {
      const items = await listDisposisi(token, item.id);
      setDisposisiList(items);
    } catch (err) {
      if (isUnauthorizedError(err)) {
        onUnauthorized();
        return;
      }
      setFeedback({ kind: "error", text: extractErrorMessage(err) });
    } finally {
      setLoadingDisposisi(false);
    }
  }

  async function handleSaveDisposisi(e: React.FormEvent) {
    e.preventDefault();
    if (!disposisiSurat) return;
    setSavingDisposisi(true);
    setFeedback(null);
    try {
      const created = await createDisposisi(token, disposisiSurat.id, {
        tujuan: dispTujuan.trim(),
        instruksi: dispInstruksi.trim(),
        batas_waktu: dispBatasWaktu,
      });
      setDisposisiList((prev) => [...prev, created]);

      if (dispAutoProcess && disposisiSurat.status === "baru") {
        const updatedSurat = await patchSuratMasuk(token, disposisiSurat.id, {
          status: "diproses",
        });
        const nextSm = suratMasukList.map((s) =>
          s.id === updatedSurat.id ? updatedSurat : s,
        );
        setSuratMasukList(nextSm);
        persistCache(nextSm, suratKeluarList, templateList);
        setDisposisiSurat(updatedSurat);
      }
      setDispTujuan("");
      setDispInstruksi("");
      setDispBatasWaktu("");
      setFeedback({
        kind: "success",
        text: `Disposisi surat ${disposisiSurat.nomor} kepada "${created.tujuan}" berhasil diteruskan.`,
      });
    } catch (err) {
      if (isUnauthorizedError(err)) {
        onUnauthorized();
        return;
      }
      setFeedback({ kind: "error", text: extractErrorMessage(err) });
    } finally {
      setSavingDisposisi(false);
    }
  }

  // --- Handlers: Surat Keluar ---
  function openCreateSk() {
    const tgl = todayIsoDate();
    setEditingSk(null);
    setSkTanggal(tgl);
    setSkTujuan("");
    setSkPerihal("");
    setSkPenandatangan("");
    setSkStatus("draf");
    setSkIsi("");
    setSkFile(null);
    setSkFileError(null);
    setSkModalOpen(true);
    void refreshNextNomor("keluar", tgl);
  }

  function openEditSk(item: SuratKeluarItem) {
    setEditingSk(item);
    setSkTanggal(item.tanggal);
    setSkTujuan(item.tujuan);
    setSkPerihal(item.perihal);
    setSkPenandatangan(item.penandatangan);
    setSkStatus(item.status);
    setSkIsi(item.isi);
    setSkFile(null);
    setSkFileError(null);
    setSkModalOpen(true);
  }

  async function handleSaveSk(e: React.FormEvent) {
    e.preventDefault();
    const invalidMsg = validateUploadFile(skFile, 10, [
      "pdf",
      "docx",
      "png",
      "jpg",
      "jpeg",
    ]);
    if (invalidMsg) {
      setSkFileError(invalidMsg);
      return;
    }
    setSkFileError(null);
    setSavingSk(true);
    setFeedback(null);
    try {
      let uploadedFileId: number | null | undefined = editingSk?.file_id;
      if (skFile) {
        const uploaded = await uploadAdminFile(token, {
          file: skFile,
          visibility: "umum",
          entity_type: "surat_keluar",
          entity_id: editingSk?.id ?? 0,
        });
        uploadedFileId = uploaded.id;
      }

      if (editingSk) {
        const updated = await patchSuratKeluar(token, editingSk.id, {
          tujuan: skTujuan.trim(),
          perihal: skPerihal.trim(),
          penandatangan: skPenandatangan.trim(),
          status: skStatus,
          isi: skIsi.trim(),
          ...(uploadedFileId ? { file_id: uploadedFileId } : {}),
        });
        const nextSk = suratKeluarList.map((s) => (s.id === updated.id ? updated : s));
        setSuratKeluarList(nextSk);
        persistCache(suratMasukList, nextSk, templateList);
        setFeedback({ kind: "success", text: `Surat keluar ${updated.nomor} berhasil diperbarui.` });
      } else {
        const created = await createSuratKeluar(token, {
          tanggal: skTanggal,
          tujuan: skTujuan.trim(),
          perihal: skPerihal.trim(),
          penandatangan: skPenandatangan.trim(),
          isi: skIsi.trim(),
          file_id: uploadedFileId ?? null,
        });
        const nextSk = [created, ...suratKeluarList];
        setSuratKeluarList(nextSk);
        persistCache(suratMasukList, nextSk, templateList);
        setFeedback({
          kind: "success",
          text: `Surat keluar ${created.nomor} berhasil dibuat sebagai draf.`,
        });
      }
      setSkModalOpen(false);
    } catch (err) {
      if (isUnauthorizedError(err)) {
        onUnauthorized();
        return;
      }
      setFeedback({ kind: "error", text: extractErrorMessage(err) });
    } finally {
      setSavingSk(false);
    }
  }

  async function handleQuickStatusKeluar(item: SuratKeluarItem, nextStatus: string) {
    try {
      const updated = await patchSuratKeluar(token, item.id, { status: nextStatus });
      const nextSk = suratKeluarList.map((s) => (s.id === updated.id ? updated : s));
      setSuratKeluarList(nextSk);
      persistCache(suratMasukList, nextSk, templateList);
      setFeedback({
        kind: "success",
        text: `Status surat ${updated.nomor} diubah menjadi "${updated.status}".`,
      });
    } catch (err) {
      if (isUnauthorizedError(err)) {
        onUnauthorized();
        return;
      }
      setFeedback({ kind: "error", text: extractErrorMessage(err) });
    }
  }

  // --- Handlers: Template Surat ---
  function openCreateTpl() {
    setEditingTpl(null);
    setTplNama("");
    setTplJenis("undangan");
    setTplIsi(
      "Yth. {{penerima}}\ndi Tempat\n\nDengan hormat,\nSehubungan dengan pelaksanaan {{nama_kegiatan}} yang akan diselenggarakan pada {{hari_tanggal}} bertempat di {{lokasi}}, kami mengundang kehadiran Saudara/i.\n\nDemikian surat ini disampaikan. Atas perhatiannya kami ucapkan terima kasih.",
    );
    setTplModalOpen(true);
  }

  function openEditTpl(item: TemplateSuratItem) {
    setEditingTpl(item);
    setTplNama(item.nama);
    setTplJenis(item.jenis);
    setTplIsi(item.isi);
    setTplModalOpen(true);
  }

  async function handleSaveTpl(e: React.FormEvent) {
    e.preventDefault();
    setSavingTpl(true);
    setFeedback(null);
    try {
      if (editingTpl) {
        const updated = await patchTemplateSurat(token, editingTpl.id, {
          nama: tplNama.trim(),
          jenis: tplJenis.trim(),
          isi: tplIsi.trim(),
        });
        const nextTpl = templateList.map((t) => (t.id === updated.id ? updated : t));
        setTemplateList(nextTpl);
        persistCache(suratMasukList, suratKeluarList, nextTpl);
        setFeedback({
          kind: "success",
          text: `Template "${updated.nama}" diperbarui ke versi v${updated.versi} (surat lama tetap utuh).`,
        });
      } else {
        const created = await createTemplateSurat(token, {
          nama: tplNama.trim(),
          jenis: tplJenis.trim(),
          isi: tplIsi.trim(),
        });
        const nextTpl = [created, ...templateList];
        setTemplateList(nextTpl);
        persistCache(suratMasukList, suratKeluarList, nextTpl);
        setFeedback({ kind: "success", text: `Template surat "${created.nama}" berhasil disimpan.` });
      }
      setTplModalOpen(false);
    } catch (err) {
      if (isUnauthorizedError(err)) {
        onUnauthorized();
        return;
      }
      setFeedback({ kind: "error", text: extractErrorMessage(err) });
    } finally {
      setSavingTpl(false);
    }
  }

  function openUseTemplate(tpl: TemplateSuratItem) {
    const tgl = todayIsoDate();
    setUseTplTarget(tpl);
    setRenderTanggal(tgl);
    setRenderTujuan("");
    setRenderPerihal(tpl.nama);
    setRenderPenandatangan("Ketua Umum RisTI");
    const initVars: Record<string, string> = {};
    for (const v of tpl.variabel) initVars[v] = "";
    setRenderVars(initVars);
    void refreshNextNomor("keluar", tgl);
  }

  async function handleRenderSuratFromTemplate(e: React.FormEvent) {
    e.preventDefault();
    if (!useTplTarget) return;
    setRenderingSurat(true);
    setFeedback(null);
    try {
      const created = await buatSuratDariTemplate(token, useTplTarget.id, {
        tanggal: renderTanggal,
        tujuan: renderTujuan.trim(),
        perihal: renderPerihal.trim(),
        penandatangan: renderPenandatangan.trim(),
        variabel: renderVars,
      });
      const nextSk = [created, ...suratKeluarList];
      setSuratKeluarList(nextSk);
      persistCache(suratMasukList, nextSk, templateList);
      setUseTplTarget(null);
      setSubTab("keluar");
      setStatusFilter("");
      setFeedback({
        kind: "success",
        text: `Draf surat keluar ${created.nomor} berhasil diterbitkan dari template "${useTplTarget.nama}".`,
      });
    } catch (err) {
      if (isUnauthorizedError(err)) {
        onUnauthorized();
        return;
      }
      setFeedback({ kind: "error", text: extractErrorMessage(err) });
    } finally {
      setRenderingSurat(false);
    }
  }

  async function handleDownloadFile(fileId: number, label: string) {
    try {
      await downloadProtectedAdminFile(token, fileId, label);
    } catch (err) {
      if (isUnauthorizedError(err)) {
        onUnauthorized();
        return;
      }
      setFeedback({ kind: "error", text: extractErrorMessage(err) });
    }
  }

  if (loading) {
    return <TableSkeleton rows={6} cols={5} />;
  }

  const hasFilter = Boolean(searchQ.trim()) || Boolean(statusFilter);
  const shownCount =
    subTab === "masuk"
      ? filteredMasuk.length
      : subTab === "keluar"
        ? filteredKeluar.length
        : filteredTemplates.length;
  const totalCount =
    subTab === "masuk"
      ? suratMasukList.length
      : subTab === "keluar"
        ? suratKeluarList.length
        : templateList.length;

  return (
    <div className="space-y-5">
      <SectionHeader
        icon={faEnvelopeOpenText}
        title="Persuratan, Disposisi & Template"
        description="Penomoran agenda surat masuk (AG-YYYY-NNNN) dan surat keluar (NNN/RisTI/MM/YYYY) terjamin unik tanpa duplikasi."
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
              subTab === "masuk" ? (
                <button type="button" onClick={openCreateSm} className={BTN_MAROON}>
                  <FaIcon icon={faPlus} className="h-3.5 w-3.5" />
                  Catat Surat Masuk
                </button>
              ) : subTab === "keluar" ? (
                <button type="button" onClick={openCreateSk} className={BTN_MAROON}>
                  <FaIcon icon={faPaperPlane} className="h-3.5 w-3.5" />
                  Buat Surat Keluar
                </button>
              ) : (
                <button type="button" onClick={openCreateTpl} className={BTN_MAROON}>
                  <FaIcon icon={faPlus} className="h-3.5 w-3.5" />
                  Template Baru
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

      {/* Tab & Search Controls */}
      <div className={`${CARD_CLASS} space-y-3 p-3.5 sm:p-4`}>
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap gap-1 rounded-xl border border-stone-200 bg-stone-100 p-1">
            <button
              type="button"
              onClick={() => {
                setSubTab("masuk");
                setStatusFilter("");
              }}
              className={`inline-flex min-h-9 items-center gap-2 rounded-lg px-3 py-1.5 text-xs sm:text-sm font-bold transition-colors ${
                subTab === "masuk"
                  ? "bg-red-900 text-white"
                  : "text-stone-700 hover:text-red-900"
              }`}
            >
              <FaIcon icon={faInbox} className="h-3.5 w-3.5" />
              Surat Masuk ({suratMasukList.length})
            </button>
            <button
              type="button"
              onClick={() => {
                setSubTab("keluar");
                setStatusFilter("");
              }}
              className={`inline-flex min-h-9 items-center gap-2 rounded-lg px-3 py-1.5 text-xs sm:text-sm font-bold transition-colors ${
                subTab === "keluar"
                  ? "bg-red-900 text-white"
                  : "text-stone-700 hover:text-red-900"
              }`}
            >
              <FaIcon icon={faPaperPlane} className="h-3.5 w-3.5" />
              Surat Keluar ({suratKeluarList.length})
            </button>
            <button
              type="button"
              onClick={() => {
                setSubTab("template");
                setStatusFilter("");
              }}
              className={`inline-flex min-h-9 items-center gap-2 rounded-lg px-3 py-1.5 text-xs sm:text-sm font-bold transition-colors ${
                subTab === "template"
                  ? "bg-red-900 text-white"
                  : "text-stone-700 hover:text-red-900"
              }`}
            >
              <FaIcon icon={faFileSignature} className="h-3.5 w-3.5" />
              Template Surat ({templateList.length})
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
                  subTab === "template"
                    ? "Cari template... ( / )"
                    : "Cari nomor, perihal, instansi... ( / )"
                }
                className={`${INPUT_CLASS} pl-9`}
              />
            </div>

            {subTab !== "template" ? (
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                aria-label="Filter status surat"
                className={`${SELECT_CLASS} sm:w-44`}
              >
                <option value="">Semua Status</option>
                {(subTab === "masuk" ? SURAT_MASUK_STATUSES : SURAT_KELUAR_STATUSES).map((st) => (
                  <option key={st} value={st}>
                    Status: {st}
                  </option>
                ))}
              </select>
            ) : null}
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
                setStatusFilter("");
              }}
              className="inline-flex items-center gap-1 font-bold text-red-900 hover:underline"
            >
              <FaIcon icon={faRotateLeft} className="h-3 w-3" />
              Reset Filter
            </button>
          </div>
        ) : null}
      </div>

      {/* 1. TAB SURAT MASUK */}
      {subTab === "masuk" ? (
        filteredMasuk.length === 0 ? (
          <EmptyState
            icon={faInbox}
            title="Belum ada arsip Surat Masuk"
            description="Catat surat masuk beserta berkas scan dan teruskan disposisi tindak lanjut kepada bidang terkait."
            action={
              canWrite ? (
                <button type="button" onClick={openCreateSm} className={BTN_MAROON}>
                  <FaIcon icon={faPlus} className="h-3.5 w-3.5" />
                  Catat Surat Masuk Pertama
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
                    <th className="px-4 py-3">No. Agenda & Tanggal</th>
                    <th className="px-4 py-3">Pengirim & Perihal</th>
                    <th className="px-4 py-3">Klasifikasi</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Tindakan & Disposisi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-200">
                  {filteredMasuk.map((item) => (
                    <tr key={item.id} className="transition-colors hover:bg-stone-50">
                      <td className="px-4 py-3.5 align-top whitespace-nowrap">
                        <CopyCodeBadge code={item.nomor} />
                        <p className="mt-1 text-xs text-stone-600">
                          Diterima: {formatDateId(item.tanggal_terima)}
                        </p>
                      </td>
                      <td className="px-4 py-3.5 align-top">
                        <p className="font-bold text-stone-900">{item.perihal}</p>
                        <p className="mt-0.5 text-xs sm:text-[13px] text-stone-600">
                          Dari: <strong className="text-stone-800">{item.pengirim}</strong>
                        </p>
                      </td>
                      <td className="px-4 py-3.5 align-top">
                        <span className="inline-block rounded-md border border-stone-200 bg-stone-100 px-2 py-0.5 text-xs font-semibold capitalize text-stone-800">
                          {item.klasifikasi || "umum"}
                        </span>
                      </td>
                      <td className="px-4 py-3.5 align-top">
                        <StatusBadge status={item.status} />
                      </td>
                      <td className="px-4 py-3.5 align-top">
                        <div className="flex flex-wrap items-center justify-end gap-1.5">
                          {item.file_id ? (
                            <button
                              type="button"
                              onClick={() =>
                                void handleDownloadFile(item.file_id!, `${item.nomor}.pdf`)
                              }
                              className={BTN_GHOST_MAROON}
                            >
                              <FaIcon icon={faDownload} className="h-3.5 w-3.5" />
                              Lampiran
                            </button>
                          ) : null}
                          <button
                            type="button"
                            onClick={() => setPreviewSurat({ kind: "masuk", item })}
                            className={BTN_GHOST_MAROON}
                          >
                            <FaIcon icon={faEye} className="h-3.5 w-3.5" />
                            Detail
                          </button>
                          <button
                            type="button"
                            onClick={() => void openDisposisiModal(item)}
                            className={BTN_SECONDARY}
                          >
                            <FaIcon icon={faShareNodes} className="h-3.5 w-3.5 text-red-900" />
                            Disposisi
                          </button>
                          {canWrite ? (
                            <button
                              type="button"
                              onClick={() => openEditSm(item)}
                              aria-label={`Ubah surat ${item.nomor}`}
                              className={BTN_SECONDARY}
                            >
                              <FaIcon icon={faPenToSquare} className="h-3.5 w-3.5 text-red-900" />
                            </button>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )
      ) : null}

      {/* 2. TAB SURAT KELUAR */}
      {subTab === "keluar" ? (
        filteredKeluar.length === 0 ? (
          <EmptyState
            icon={faPaperPlane}
            title="Belum ada Surat Keluar"
            description="Buat surat keluar secara manual atau terbitkan otomatis dari Template Surat resmi organisasi."
            action={
              canWrite ? (
                <div className="flex flex-wrap justify-center gap-2">
                  <button type="button" onClick={openCreateSk} className={BTN_MAROON}>
                    <FaIcon icon={faPlus} className="h-3.5 w-3.5" />
                    Surat Keluar Baru
                  </button>
                  <button
                    type="button"
                    onClick={() => setSubTab("template")}
                    className={BTN_SECONDARY}
                  >
                    <FaIcon icon={faWandMagicSparkles} className="h-3.5 w-3.5 text-red-900" />
                    Gunakan Template
                  </button>
                </div>
              ) : undefined
            }
          />
        ) : (
          <div className={`${CARD_CLASS} overflow-hidden`}>
            <div className="admin-table-scroll">
              <table className="min-w-full divide-y divide-stone-200 text-left text-sm sm:text-[15px]">
                <thead className="bg-stone-50 text-xs sm:text-[13px] font-bold text-stone-700 uppercase">
                  <tr>
                    <th className="px-4 py-3">Nomor Surat & Tanggal</th>
                    <th className="px-4 py-3">Tujuan & Perihal</th>
                    <th className="px-4 py-3">Penandatangan</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-200">
                  {filteredKeluar.map((item) => (
                    <tr key={item.id} className="transition-colors hover:bg-stone-50">
                      <td className="px-4 py-3.5 align-top whitespace-nowrap">
                        <CopyCodeBadge code={item.nomor} />
                        <p className="mt-1 text-xs text-stone-600">
                          {formatDateId(item.tanggal)}
                          {item.template_id ? " · Dari Template" : ""}
                        </p>
                      </td>
                      <td className="px-4 py-3.5 align-top">
                        <p className="font-bold text-stone-900">{item.perihal}</p>
                        <p className="mt-0.5 text-xs sm:text-[13px] text-stone-600">
                          Kepada: <strong className="text-stone-800">{item.tujuan}</strong>
                        </p>
                      </td>
                      <td className="px-4 py-3.5 align-top text-xs sm:text-sm text-stone-800">
                        {item.penandatangan || "—"}
                      </td>
                      <td className="px-4 py-3.5 align-top">
                        <StatusBadge status={item.status} />
                      </td>
                      <td className="px-4 py-3.5 align-top">
                        <div className="flex flex-wrap items-center justify-end gap-1.5">
                          {item.file_id ? (
                            <button
                              type="button"
                              onClick={() =>
                                void handleDownloadFile(
                                  item.file_id!,
                                  `surat-keluar-${item.id}.pdf`,
                                )
                              }
                              className={BTN_GHOST_MAROON}
                            >
                              <FaIcon icon={faDownload} className="h-3.5 w-3.5" />
                              Berkas
                            </button>
                          ) : null}
                          <button
                            type="button"
                            onClick={() => setPreviewSurat({ kind: "keluar", item })}
                            className={BTN_GHOST_MAROON}
                          >
                            <FaIcon icon={faEye} className="h-3.5 w-3.5" />
                            Baca Isi
                          </button>
                          {canWrite && item.status === "draf" ? (
                            <button
                              type="button"
                              onClick={() => void handleQuickStatusKeluar(item, "terkirim")}
                              className={BTN_SECONDARY}
                            >
                              <FaIcon icon={faPaperPlane} className="h-3.5 w-3.5 text-emerald-700" />
                              Tandai Terkirim
                            </button>
                          ) : null}
                          {canWrite ? (
                            <button
                              type="button"
                              onClick={() => openEditSk(item)}
                              aria-label={`Ubah surat keluar ${item.nomor}`}
                              className={BTN_SECONDARY}
                            >
                              <FaIcon icon={faPenToSquare} className="h-3.5 w-3.5 text-red-900" />
                            </button>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )
      ) : null}

      {/* 3. TAB TEMPLATE SURAT */}
      {subTab === "template" ? (
        filteredTemplates.length === 0 ? (
          <EmptyState
            icon={faFileSignature}
            title="Belum ada Template Surat"
            description="Simpan format baku surat undangan, peminjaman, atau tugas dengan placeholder {{variabel}} untuk menerbitkan draf surat keluar otomatis."
            action={
              canWrite ? (
                <button type="button" onClick={openCreateTpl} className={BTN_MAROON}>
                  <FaIcon icon={faPlus} className="h-3.5 w-3.5" />
                  Buat Template Pertama
                </button>
              ) : undefined
            }
          />
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {filteredTemplates.map((tpl) => (
              <article
                key={tpl.id}
                className={`${CARD_CLASS} flex flex-col justify-between p-4 sm:p-5 transition-colors hover:border-red-900`}
              >
                <div>
                  <span className="inline-block rounded-md border border-red-200 bg-red-50 px-2 py-0.5 text-xs font-bold uppercase text-red-900">
                    {tpl.jenis} · v{tpl.versi}
                  </span>
                  <h3 className="mt-1.5 text-base sm:text-lg font-bold text-stone-900">
                    {tpl.nama}
                  </h3>
                  <p className="mt-2 line-clamp-3 rounded-lg border border-stone-200 bg-stone-50 p-2.5 font-mono text-xs whitespace-pre-line text-stone-800">
                    {tpl.isi}
                  </p>
                  <div className="mt-3 flex flex-wrap items-center gap-1.5">
                    <span className="text-xs font-semibold text-stone-600">Variabel:</span>
                    {tpl.variabel.length === 0 ? (
                      <span className="text-xs text-stone-500">Tanpa variabel dinamis</span>
                    ) : (
                      tpl.variabel.map((v) => (
                        <span
                          key={v}
                          className="rounded-md border border-red-200 bg-red-50 px-2 py-0.5 font-mono text-xs font-semibold text-red-900"
                        >
                          {`{{${v}}}`}
                        </span>
                      ))
                    )}
                  </div>
                </div>

                <div className="mt-4 flex flex-wrap items-center justify-end gap-2 border-t border-stone-200 pt-3">
                  {canWrite ? (
                    <>
                      <button
                        type="button"
                        onClick={() => openEditTpl(tpl)}
                        className={BTN_SECONDARY}
                      >
                        <FaIcon icon={faFilePen} className="h-3.5 w-3.5 text-red-900" />
                        Ubah Format
                      </button>
                      <button
                        type="button"
                        onClick={() => openUseTemplate(tpl)}
                        className={BTN_MAROON}
                      >
                        <FaIcon icon={faWandMagicSparkles} className="h-3.5 w-3.5" />
                        Terbitkan Surat
                      </button>
                    </>
                  ) : null}
                </div>
              </article>
            ))}
          </div>
        )
      ) : null}

      {/* MODAL: Catat / Ubah Surat Masuk */}
      <ModalDialog
        open={smModalOpen}
        title={editingSm ? `Ubah Surat Masuk (${editingSm.nomor})` : "Catat Surat Masuk Baru"}
        subtitle={
          editingSm
            ? "Perbarui informasi surat masuk, status penanganan, atau unggah berkas scan."
            : nextNomorPreview
              ? `Estimasi nomor agenda otomatis: ${nextNomorPreview}`
              : "Nomor agenda (AG-YYYY-NNNN) diterbitkan otomatis oleh server."
        }
        icon={faInbox}
        onClose={() => (savingSm ? undefined : setSmModalOpen(false))}
      >
        <form onSubmit={handleSaveSm} className="space-y-4">
          {smFileError ? (
            <FeedbackBanner
              feedback={{ kind: "error", text: smFileError }}
              onDismiss={() => setSmFileError(null)}
            />
          ) : null}

          {!editingSm ? (
            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
              <div>
                <label className={LABEL_CLASS}>Tanggal Diterima *</label>
                <input
                  required
                  type="date"
                  value={smTanggalTerima}
                  onChange={(e) => {
                    setSmTanggalTerima(e.target.value);
                    void refreshNextNomor("masuk", e.target.value);
                  }}
                  className={INPUT_CLASS}
                />
              </div>
              <div>
                <label className={LABEL_CLASS}>Tanggal Tertera di Surat</label>
                <input
                  type="date"
                  value={smTanggalSurat}
                  onChange={(e) => setSmTanggalSurat(e.target.value)}
                  className={INPUT_CLASS}
                />
              </div>
            </div>
          ) : null}

          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            <div>
              <label className={LABEL_CLASS}>Instansi / Pengirim *</label>
              <input
                required
                autoFocus
                minLength={2}
                maxLength={200}
                value={smPengirim}
                onChange={(e) => setSmPengirim(e.target.value)}
                placeholder="Contoh: BEM Fakultas Teknik UNG"
                className={INPUT_CLASS}
              />
            </div>
            <div>
              <label className={LABEL_CLASS}>Klasifikasi Surat</label>
              <input
                list="sekum-klasifikasi-list"
                maxLength={60}
                value={smKlasifikasi}
                onChange={(e) => setSmKlasifikasi(e.target.value)}
                placeholder="umum / undangan / permohonan"
                className={INPUT_CLASS}
              />
              <datalist id="sekum-klasifikasi-list">
                {KLASIFIKASI_SUGGESTIONS.map((item) => (
                  <option key={item} value={item} />
                ))}
              </datalist>
            </div>
          </div>

          <div>
            <label className={LABEL_CLASS}>Perihal Surat *</label>
            <input
              required
              minLength={2}
              maxLength={300}
              value={smPerihal}
              onChange={(e) => setSmPerihal(e.target.value)}
              placeholder="Contoh: Undangan Delegasi Forum Ormawa"
              className={INPUT_CLASS}
            />
          </div>

          {editingSm ? (
            <div>
              <label className={LABEL_CLASS}>Status Penanganan</label>
              <select
                value={smStatus}
                onChange={(e) => setSmStatus(e.target.value)}
                className={SELECT_CLASS}
              >
                {SURAT_MASUK_STATUSES.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
            </div>
          ) : null}

          <div>
            <label className={LABEL_CLASS}>Ringkasan Isi Surat</label>
            <textarea
              rows={3}
              maxLength={5000}
              value={smIsi}
              onChange={(e) => setSmIsi(e.target.value)}
              placeholder="Pokok isi surat masuk..."
              className={INPUT_CLASS}
            />
          </div>

          <div>
            <label className={LABEL_CLASS}>
              Lampiran Scan Surat (PDF / DOCX / Gambar maks. 10 MB, opsional)
            </label>
            <label className="flex min-h-11 cursor-pointer items-center gap-2.5 rounded-lg border border-dashed border-stone-300 bg-stone-50 px-3.5 py-2.5 text-xs sm:text-sm text-stone-700 hover:border-red-900 hover:bg-red-50">
              <FaIcon icon={faUpload} className="h-4 w-4 text-red-900" />
              <span className="truncate">
                {smFile
                  ? smFile.name
                  : editingSm?.file_id
                    ? `Berkas tersimpan (#${editingSm.file_id}) — klik untuk mengganti`
                    : "Pilih berkas lampiran surat..."}
              </span>
              <input
                type="file"
                accept=".pdf,.png,.jpg,.jpeg,.webp,.docx"
                onChange={(e) => {
                  const f = e.target.files?.[0] ?? null;
                  const err = validateUploadFile(f, 10, [
                    "pdf",
                    "png",
                    "jpg",
                    "jpeg",
                    "webp",
                    "docx",
                  ]);
                  setSmFileError(err);
                  setSmFile(err ? null : f);
                }}
                className="hidden"
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2">
            <button
              type="button"
              disabled={savingSm}
              onClick={() => setSmModalOpen(false)}
              className={BTN_SECONDARY}
            >
              Batal
            </button>
            <button type="submit" disabled={savingSm} className={BTN_MAROON}>
              {savingSm ? <FaIcon icon={faSpinner} spin className="h-4 w-4" /> : null}
              {editingSm ? "Simpan Perubahan" : "Simpan Surat Masuk"}
            </button>
          </div>
        </form>
      </ModalDialog>

      {/* MODAL: Disposisi Surat Masuk */}
      <ModalDialog
        open={Boolean(disposisiSurat)}
        title={disposisiSurat ? `Disposisi · ${disposisiSurat.nomor}` : "Disposisi Surat"}
        subtitle={
          disposisiSurat
            ? `${disposisiSurat.pengirim} — ${disposisiSurat.perihal}`
            : undefined
        }
        icon={faShareNodes}
        maxWidthClass="max-w-2xl"
        onClose={() => (savingDisposisi ? undefined : setDisposisiSurat(null))}
      >
        {disposisiSurat ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-stone-200 bg-stone-50 px-3.5 py-2.5 text-xs sm:text-sm">
              <span>
                Status surat saat ini: <StatusBadge status={disposisiSurat.status} />
              </span>
              <span className="text-stone-600">
                Diterima {formatDateId(disposisiSurat.tanggal_terima)}
              </span>
            </div>

            <div>
              <h4 className="mb-2 text-xs sm:text-sm font-bold text-stone-800">
                Riwayat Disposisi ({disposisiList.length})
              </h4>
              {loadingDisposisi ? (
                <div className="space-y-2">
                  <SkeletonBlock className="h-14 rounded-lg" />
                  <SkeletonBlock className="h-14 rounded-lg" />
                </div>
              ) : disposisiList.length === 0 ? (
                <p className="rounded-lg border border-dashed border-stone-300 bg-stone-50 px-3.5 py-4 text-center text-xs sm:text-sm text-stone-600">
                  Belum ada disposisi untuk surat masuk ini.
                </p>
              ) : (
                <div className="admin-scroll max-h-52 space-y-2 overflow-y-auto pr-1.5">
                  {disposisiList.map((d) => (
                    <div
                      key={d.id}
                      className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs sm:text-sm"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-bold text-red-950">Diteruskan ke: {d.tujuan}</span>
                        {d.batas_waktu ? (
                          <span className="text-xs font-semibold text-stone-700">
                            Tenggat: {formatDateId(d.batas_waktu)}
                          </span>
                        ) : null}
                      </div>
                      {d.instruksi ? (
                        <p className="mt-1 text-stone-800">{d.instruksi}</p>
                      ) : null}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {canWrite ? (
              <form
                onSubmit={handleSaveDisposisi}
                className="space-y-3.5 border-t border-stone-200 pt-4"
              >
                <h4 className="text-sm font-bold text-stone-900">Tambah Disposisi Baru</h4>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className={LABEL_CLASS}>Tujuan Disposisi *</label>
                    <input
                      required
                      autoFocus
                      minLength={2}
                      maxLength={120}
                      value={dispTujuan}
                      onChange={(e) => setDispTujuan(e.target.value)}
                      placeholder="Contoh: Ketua Bidang Humas / Panitia"
                      className={INPUT_CLASS}
                    />
                  </div>
                  <div>
                    <label className={LABEL_CLASS}>Batas Waktu Tindak Lanjut</label>
                    <input
                      type="date"
                      value={dispBatasWaktu}
                      onChange={(e) => setDispBatasWaktu(e.target.value)}
                      className={INPUT_CLASS}
                    />
                  </div>
                </div>
                <div>
                  <label className={LABEL_CLASS}>Instruksi Sekretaris / Ketua</label>
                  <textarea
                    rows={2}
                    maxLength={1000}
                    value={dispInstruksi}
                    onChange={(e) => setDispInstruksi(e.target.value)}
                    placeholder="Contoh: Siapkan 2 orang delegasi dan konfirmasi kehadiran..."
                    className={INPUT_CLASS}
                  />
                </div>
                {disposisiSurat.status === "baru" ? (
                  <label className="flex items-center gap-2 text-xs sm:text-sm text-stone-800">
                    <input
                      type="checkbox"
                      checked={dispAutoProcess}
                      onChange={(e) => setDispAutoProcess(e.target.checked)}
                      className="h-4 w-4 accent-red-900"
                    />
                    Otomatis ubah status surat masuk menjadi <strong>diproses</strong>
                  </label>
                ) : null}
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setDisposisiSurat(null)}
                    className={BTN_SECONDARY}
                  >
                    Tutup
                  </button>
                  <button type="submit" disabled={savingDisposisi} className={BTN_MAROON}>
                    {savingDisposisi ? <FaIcon icon={faSpinner} spin className="h-4 w-4" /> : null}
                    Kirim Disposisi
                  </button>
                </div>
              </form>
            ) : null}
          </div>
        ) : null}
      </ModalDialog>

      {/* MODAL: Buat / Ubah Surat Keluar */}
      <ModalDialog
        open={skModalOpen}
        title={editingSk ? `Ubah Surat Keluar (${editingSk.nomor})` : "Buat Surat Keluar Baru"}
        subtitle={
          editingSk
            ? "Perbarui naskah surat keluar, penandatangan, lampiran, atau status pengiriman."
            : nextNomorPreview
              ? `Estimasi nomor surat keluar: ${nextNomorPreview}`
              : "Nomor surat keluar (NNN/RisTI/MM/YYYY) diterbitkan otomatis."
        }
        icon={faPaperPlane}
        maxWidthClass="max-w-2xl"
        onClose={() => (savingSk ? undefined : setSkModalOpen(false))}
      >
        <form onSubmit={handleSaveSk} className="space-y-4">
          {skFileError ? (
            <FeedbackBanner
              feedback={{ kind: "error", text: skFileError }}
              onDismiss={() => setSkFileError(null)}
            />
          ) : null}
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            {!editingSk ? (
              <div>
                <label className={LABEL_CLASS}>Tanggal Surat *</label>
                <input
                  required
                  type="date"
                  value={skTanggal}
                  onChange={(e) => {
                    setSkTanggal(e.target.value);
                    void refreshNextNomor("keluar", e.target.value);
                  }}
                  className={INPUT_CLASS}
                />
              </div>
            ) : (
              <div>
                <label className={LABEL_CLASS}>Status Pengiriman</label>
                <select
                  value={skStatus}
                  onChange={(e) => setSkStatus(e.target.value)}
                  className={SELECT_CLASS}
                >
                  {SURAT_KELUAR_STATUSES.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <div>
              <label className={LABEL_CLASS}>Pejabat Penandatangan</label>
              <input
                maxLength={120}
                value={skPenandatangan}
                onChange={(e) => setSkPenandatangan(e.target.value)}
                placeholder="Ketua Umum / Sekretaris Umum"
                className={INPUT_CLASS}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            <div>
              <label className={LABEL_CLASS}>Tujuan Surat *</label>
              <input
                required
                autoFocus
                minLength={2}
                maxLength={200}
                value={skTujuan}
                onChange={(e) => setSkTujuan(e.target.value)}
                placeholder="Pihak / Instansi Tujuan"
                className={INPUT_CLASS}
              />
            </div>
            <div>
              <label className={LABEL_CLASS}>Perihal *</label>
              <input
                required
                minLength={2}
                maxLength={300}
                value={skPerihal}
                onChange={(e) => setSkPerihal(e.target.value)}
                placeholder="Permohonan Peminjaman Ruangan"
                className={INPUT_CLASS}
              />
            </div>
          </div>

          <div>
            <label className={LABEL_CLASS}>Isi Naskah Surat</label>
            <textarea
              rows={6}
              maxLength={5000}
              value={skIsi}
              onChange={(e) => setSkIsi(e.target.value)}
              placeholder="Tulis isi lengkap surat keluar..."
              className={INPUT_CLASS}
            />
          </div>

          <div>
            <label className={LABEL_CLASS}>
              Arsip Berkas Bertanda Tangan (PDF / DOCX maks. 10 MB, opsional)
            </label>
            <label className="flex min-h-11 cursor-pointer items-center gap-2.5 rounded-lg border border-dashed border-stone-300 bg-stone-50 px-3.5 py-2.5 text-xs sm:text-sm text-stone-700 hover:border-red-900 hover:bg-red-50">
              <FaIcon icon={faPaperclip} className="h-4 w-4 text-red-900" />
              <span className="truncate">
                {skFile
                  ? skFile.name
                  : editingSk?.file_id
                    ? `Berkas tersimpan (#${editingSk.file_id}) — klik untuk mengganti`
                    : "Unggah berkas final surat..."}
              </span>
              <input
                type="file"
                accept=".pdf,.docx,.png,.jpg,.jpeg"
                onChange={(e) => {
                  const f = e.target.files?.[0] ?? null;
                  const err = validateUploadFile(f, 10, [
                    "pdf",
                    "docx",
                    "png",
                    "jpg",
                    "jpeg",
                  ]);
                  setSkFileError(err);
                  setSkFile(err ? null : f);
                }}
                className="hidden"
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2">
            <button
              type="button"
              disabled={savingSk}
              onClick={() => setSkModalOpen(false)}
              className={BTN_SECONDARY}
            >
              Batal
            </button>
            <button type="submit" disabled={savingSk} className={BTN_MAROON}>
              {savingSk ? <FaIcon icon={faSpinner} spin className="h-4 w-4" /> : null}
              {editingSk ? "Simpan Perubahan" : "Terbitkan Nomor & Draf"}
            </button>
          </div>
        </form>
      </ModalDialog>

      {/* MODAL: Buat / Ubah Template Surat */}
      <ModalDialog
        open={tplModalOpen}
        title={
          editingTpl
            ? `Ubah Template Surat (v${editingTpl.versi} -> v${editingTpl.versi + 1})`
            : "Buat Template Surat Baru"
        }
        subtitle="Gunakan kurung kurawal ganda seperti {{nama_kegiatan}} untuk membuat kolom variabel otomatis."
        icon={faFileSignature}
        maxWidthClass="max-w-2xl"
        onClose={() => (savingTpl ? undefined : setTplModalOpen(false))}
      >
        <form onSubmit={handleSaveTpl} className="space-y-4">
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <label className={LABEL_CLASS}>Nama Template *</label>
              <input
                required
                autoFocus
                minLength={2}
                maxLength={200}
                value={tplNama}
                onChange={(e) => setTplNama(e.target.value)}
                placeholder="Contoh: Surat Undangan Rapat Pengurus"
                className={INPUT_CLASS}
              />
            </div>
            <div>
              <label className={LABEL_CLASS}>Jenis Surat *</label>
              <input
                required
                list="sekum-jenis-tpl-list"
                maxLength={60}
                value={tplJenis}
                onChange={(e) => setTplJenis(e.target.value)}
                placeholder="undangan / tugas / izin"
                className={INPUT_CLASS}
              />
              <datalist id="sekum-jenis-tpl-list">
                {JENIS_TEMPLATE_SUGGESTIONS.map((item) => (
                  <option key={item} value={item} />
                ))}
              </datalist>
            </div>
          </div>

          <div>
            <label className={LABEL_CLASS}>Isi Template Naskah *</label>
            <textarea
              required
              rows={7}
              maxLength={10000}
              value={tplIsi}
              onChange={(e) => setTplIsi(e.target.value)}
              className={`${INPUT_CLASS} font-mono text-xs sm:text-sm`}
            />
          </div>

          <div className="rounded-xl border border-red-200 bg-red-50 p-3">
            <p className="text-xs font-bold text-red-950">
              Variabel Terdeteksi Otomatis ({liveDetectedVars.length}):
            </p>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {liveDetectedVars.length === 0 ? (
                <span className="text-xs text-stone-700">
                  Ketik contoh <code>{"{{penerima}}"}</code> di dalam isi naskah untuk menambah variabel.
                </span>
              ) : (
                liveDetectedVars.map((v) => (
                  <span
                    key={v}
                    className="rounded-md border border-red-200 bg-white px-2 py-0.5 font-mono text-xs font-semibold text-red-900"
                  >
                    {`{{${v}}}`}
                  </span>
                ))
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2.5 pt-1">
            <button
              type="button"
              disabled={savingTpl}
              onClick={() => setTplModalOpen(false)}
              className={BTN_SECONDARY}
            >
              Batal
            </button>
            <button type="submit" disabled={savingTpl} className={BTN_MAROON}>
              {savingTpl ? <FaIcon icon={faSpinner} spin className="h-4 w-4" /> : null}
              {editingTpl ? "Simpan Versi Baru" : "Simpan Template"}
            </button>
          </div>
        </form>
      </ModalDialog>

      {/* MODAL: Terbitkan Draf Surat Keluar dari Template */}
      <ModalDialog
        open={Boolean(useTplTarget)}
        title={useTplTarget ? `Terbitkan Surat · ${useTplTarget.nama}` : "Terbitkan Surat"}
        subtitle={
          nextNomorPreview
            ? `Akan disimpan sebagai draf Surat Keluar bernomor ${nextNomorPreview}`
            : "Isi variabel di bawah untuk menghasilkan draf Surat Keluar bernomor resmi."
        }
        icon={faWandMagicSparkles}
        maxWidthClass="max-w-2xl"
        onClose={() => (renderingSurat ? undefined : setUseTplTarget(null))}
      >
        {useTplTarget ? (
          <form onSubmit={handleRenderSuratFromTemplate} className="space-y-4">
            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
              <div>
                <label className={LABEL_CLASS}>Tanggal Surat *</label>
                <input
                  required
                  type="date"
                  value={renderTanggal}
                  onChange={(e) => {
                    setRenderTanggal(e.target.value);
                    void refreshNextNomor("keluar", e.target.value);
                  }}
                  className={INPUT_CLASS}
                />
              </div>
              <div>
                <label className={LABEL_CLASS}>Penandatangan</label>
                <input
                  maxLength={120}
                  value={renderPenandatangan}
                  onChange={(e) => setRenderPenandatangan(e.target.value)}
                  className={INPUT_CLASS}
                />
              </div>
            </div>
            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
              <div>
                <label className={LABEL_CLASS}>Tujuan Surat *</label>
                <input
                  required
                  autoFocus
                  minLength={2}
                  maxLength={200}
                  value={renderTujuan}
                  onChange={(e) => setRenderTujuan(e.target.value)}
                  placeholder="Nama / Jabatan Penerima"
                  className={INPUT_CLASS}
                />
              </div>
              <div>
                <label className={LABEL_CLASS}>Perihal Surat *</label>
                <input
                  required
                  minLength={2}
                  maxLength={300}
                  value={renderPerihal}
                  onChange={(e) => setRenderPerihal(e.target.value)}
                  className={INPUT_CLASS}
                />
              </div>
            </div>

            {useTplTarget.variabel.length > 0 ? (
              <div className="space-y-3 rounded-xl border border-stone-200 bg-stone-50 p-3.5">
                <p className="text-xs sm:text-sm font-bold text-red-950">
                  Isian Variabel Template ({useTplTarget.variabel.length})
                </p>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {useTplTarget.variabel.map((v) => (
                    <div key={v}>
                      <label className={LABEL_CLASS}>{v.replace(/_/g, " ")}</label>
                      <input
                        value={renderVars[v] ?? ""}
                        onChange={(e) =>
                          setRenderVars((prev) => ({ ...prev, [v]: e.target.value }))
                        }
                        placeholder={`Isi ${v}...`}
                        className={INPUT_CLASS}
                      />
                    </div>
                  ))}
                </div>
              </div>
            ) : null}

            <div>
              <p className={LABEL_CLASS}>Pratinjau Hasil Naskah</p>
              <div className="admin-scroll max-h-44 overflow-y-auto rounded-xl border border-stone-200 bg-stone-50 p-3 text-xs sm:text-sm whitespace-pre-line text-stone-800">
                {liveRenderedPreview}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2.5 pt-1">
              <button
                type="button"
                disabled={renderingSurat}
                onClick={() => setUseTplTarget(null)}
                className={BTN_SECONDARY}
              >
                Batal
              </button>
              <button type="submit" disabled={renderingSurat} className={BTN_MAROON}>
                {renderingSurat ? <FaIcon icon={faSpinner} spin className="h-4 w-4" /> : null}
                Buat Draf Surat Keluar
              </button>
            </div>
          </form>
        ) : null}
      </ModalDialog>

      {/* MODAL: Baca Detail Surat */}
      <ModalDialog
        open={Boolean(previewSurat)}
        title={
          previewSurat
            ? `${previewSurat.kind === "masuk" ? "Surat Masuk" : "Surat Keluar"} · ${previewSurat.item.nomor}`
            : "Detail Surat"
        }
        icon={previewSurat?.kind === "masuk" ? faEnvelope : faFileLines}
        maxWidthClass="max-w-2xl"
        onClose={() => setPreviewSurat(null)}
      >
        {previewSurat ? (
          <div className="space-y-4 text-sm sm:text-[15px]">
            <div className="grid grid-cols-1 gap-2.5 rounded-xl border border-stone-200 bg-stone-50 p-3.5 text-xs sm:text-sm sm:grid-cols-2">
              <div className="flex items-center gap-2">
                <span className="text-stone-600">Nomor Resmi:</span>
                <CopyCodeBadge code={previewSurat.item.nomor} />
              </div>
              <div>
                <span className="text-stone-600">Status:</span>{" "}
                <StatusBadge status={previewSurat.item.status} />
              </div>
              {previewSurat.kind === "masuk" ? (
                <>
                  <div>
                    <span className="text-stone-600">Pengirim:</span>{" "}
                    <strong>{previewSurat.item.pengirim}</strong>
                  </div>
                  <div>
                    <span className="text-stone-600">Diterima:</span>{" "}
                    <strong>{formatDateId(previewSurat.item.tanggal_terima)}</strong>
                  </div>
                </>
              ) : (
                <>
                  <div>
                    <span className="text-stone-600">Tujuan:</span>{" "}
                    <strong>{previewSurat.item.tujuan}</strong>
                  </div>
                  <div>
                    <span className="text-stone-600">Penandatangan:</span>{" "}
                    <strong>{previewSurat.item.penandatangan || "—"}</strong>
                  </div>
                </>
              )}
              <div className="sm:col-span-2">
                <span className="text-stone-600">Perihal:</span>{" "}
                <strong>{previewSurat.item.perihal}</strong>
              </div>
            </div>

            <div className="rounded-xl border border-stone-200 bg-white p-4 leading-relaxed whitespace-pre-line text-stone-800">
              {previewSurat.item.isi || "Tidak ada catatan isi naskah."}
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2">
              {previewSurat.item.file_id ? (
                <button
                  type="button"
                  onClick={() =>
                    void handleDownloadFile(
                      previewSurat.item.file_id!,
                      `lampiran-${previewSurat.item.id}`,
                    )
                  }
                  className={BTN_SECONDARY}
                >
                  <FaIcon icon={faDownload} className="h-3.5 w-3.5 text-red-900" />
                  Unduh Berkas Lampiran
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => setPreviewSurat(null)}
                className={BTN_MAROON}
              >
                Tutup
              </button>
            </div>
          </div>
        ) : null}
      </ModalDialog>
    </div>
  );
}
