"use client";

import { useMemo, useRef, useState } from "react";
import {
  Check,
  Copy,
  ExternalLink,
  Layers,
  LayoutGrid,
  Palette,
  Plus,
  RotateCcw,
  Trash2,
  Upload,
} from "lucide-react";
import type { DesignTemplateConfig, WireframeBlock } from "@/lib/elearning-types";
import {
  ElearningApiError,
  saveElearningSession,
  uploadMateriLampiran,
} from "@/lib/elearning-api";
import { toDesignEmbedUrl } from "@/lib/elearning-lab-helpers";
import AuthImage from "./AuthImage";

const BLOCK_DEFAULTS: Record<WireframeBlock["type"], { label: string; w: number; h: number }> = {
  header: { label: "Navbar / Header", w: 380, h: 48 },
  hero: { label: "Hero Section", w: 380, h: 140 },
  grid: { label: "Card Grid 2-Kolom", w: 380, h: 120 },
  sidebar: { label: "Sidebar Menu", w: 120, h: 240 },
  form: { label: "Form Input", w: 320, h: 130 },
  cta: { label: "Call To Action", w: 220, h: 52 },
  footer: { label: "Footer", w: 380, h: 56 },
};

export default function DesignWorkspaceLab({
  materiId,
  token,
  template,
  initialPayload,
  initialTool,
  initialDesignUrl,
  initialLampiranId,
  onStateChange,
}: {
  materiId: number;
  token: string;
  template: DesignTemplateConfig;
  initialPayload?: Record<string, unknown>;
  initialTool?: string;
  initialDesignUrl?: string;
  initialLampiranId?: number | null;
  onStateChange: (next: {
    lab_payload: Record<string, unknown>;
    selected_tool: string;
    design_url: string;
    lampiran_file_id: number | null;
  }) => void;
}) {
  const policy = template.tool_policy || "choice";
  const defaultTool: "figma" | "canva" =
    policy === "canva"
      ? "canva"
      : policy === "figma"
        ? "figma"
        : initialTool === "canva"
          ? "canva"
          : "figma";

  const starterBlocks: WireframeBlock[] = useMemo(
    () =>
      ((initialPayload?.wireframe as { blocks?: WireframeBlock[] } | undefined)?.blocks) ||
      template.wireframe_template?.blocks ||
      [],
    [initialPayload?.wireframe, template.wireframe_template?.blocks],
  );

  const canvasW = template.wireframe_template?.canvas_width || 420;
  const canvasH = template.wireframe_template?.canvas_height || 540;

  const [blocks, setBlocks] = useState<WireframeBlock[]>(starterBlocks);
  const [selectedBlockId, setSelectedBlockId] = useState<string | null>(starterBlocks[0]?.id || null);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<"wireframe" | "submit_design">("wireframe");
  const [selectedTool, setSelectedTool] = useState<"figma" | "canva">(defaultTool);
  const [designUrl, setDesignUrl] = useState(initialDesignUrl || "");
  const [lampiranFileId, setLampiranFileId] = useState<number | null>(initialLampiranId ?? null);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState("");
  const [copiedHex, setCopiedHex] = useState("");
  const boardRef = useRef<HTMLDivElement | null>(null);
  const latestRef = useRef({
    blocks: starterBlocks,
    selectedTool: defaultTool,
    designUrl: initialDesignUrl || "",
    lampiranFileId: initialLampiranId ?? null,
  });

  const selectedBlock = blocks.find((b) => b.id === selectedBlockId) || null;
  const templateUrl =
    selectedTool === "figma" ? template.figma_template_url || "" : template.canva_template_url || "";
  const starterEmbed = templateUrl ? toDesignEmbedUrl(selectedTool, templateUrl) : null;
  const studentEmbed = designUrl ? toDesignEmbedUrl(selectedTool, designUrl) : null;

  function emit(
    nextBlocks = latestRef.current.blocks,
    nextTool = latestRef.current.selectedTool,
    nextUrl = latestRef.current.designUrl,
    nextLampiran = latestRef.current.lampiranFileId,
  ) {
    latestRef.current = {
      blocks: nextBlocks,
      selectedTool: nextTool,
      designUrl: nextUrl,
      lampiranFileId: nextLampiran,
    };
    setBlocks(nextBlocks);
    setSelectedTool(nextTool);
    setDesignUrl(nextUrl);
    setLampiranFileId(nextLampiran);
    onStateChange({
      lab_payload: { wireframe: { canvas_width: canvasW, canvas_height: canvasH, blocks: nextBlocks } },
      selected_tool: nextTool,
      design_url: nextUrl,
      lampiran_file_id: nextLampiran,
    });
  }

  function addBlock(type: WireframeBlock["type"]) {
    const curBlocks = latestRef.current.blocks;
    const def = BLOCK_DEFAULTS[type];
    const used = curBlocks.map((b) => b.id);
    let n = used.length + 1;
    while (used.includes(`wf-${n}`)) n += 1;
    const id = `wf-${n}`;
    const w = Math.min(def.w, Math.max(40, canvasW - 20));
    const h = Math.min(def.h, Math.max(24, canvasH - 20));
    const nextBlock: WireframeBlock = {
      id,
      type,
      label: def.label,
      x: Math.min(20, Math.max(0, canvasW - w)),
      y: Math.max(0, Math.min(canvasH - h - 10, 20 + curBlocks.length * 36)),
      w,
      h,
    };
    setSelectedBlockId(id);
    emit([...curBlocks, nextBlock]);
  }

  function updateBlock(id: string, patch: Partial<WireframeBlock>) {
    emit(latestRef.current.blocks.map((b) => (b.id === id ? { ...b, ...patch } : b)));
  }

  function handleBoardMove(event: React.PointerEvent<HTMLDivElement>) {
    if (!draggingId || !boardRef.current) return;
    const b = blocks.find((item) => item.id === draggingId);
    if (!b) return;
    const rect = boardRef.current.getBoundingClientRect();
    const x = Math.max(0, Math.min(canvasW - b.w, Math.round(event.clientX - rect.left - b.w / 2)));
    const y = Math.max(0, Math.min(canvasH - b.h, Math.round(event.clientY - rect.top - b.h / 2)));
    updateBlock(draggingId, { x, y });
  }

  async function handleExportUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const inputEl = e.currentTarget;
    const picked = inputEl.files?.[0];
    if (!picked) return;
    setUploading(true);
    setUploadError("");
    try {
      const res = await uploadMateriLampiran(token, materiId, picked);
      const cur = latestRef.current;
      emit(cur.blocks, cur.selectedTool, cur.designUrl, res.file_id);
    } catch (cause) {
      if (cause instanceof ElearningApiError && cause.status === 401) {
        saveElearningSession(null);
      }
      setUploadError(cause instanceof Error ? cause.message : "Gagal mengunggah gambar desain.");
    } finally {
      setUploading(false);
      inputEl.value = "";
    }
  }

  return (
    <div className="overflow-hidden rounded-lg border border-[#D4D4D8] bg-[#F4F4F5] text-[#18181B] shadow-lg">
      {/* Figma / Canva Style Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 bg-[#2C2C2C] px-4 py-2.5 text-white">
        <div className="flex items-center gap-2.5">
          <Palette className="h-5 w-5 text-[#A855F7]" />
          <div>
            <p className="text-xs font-extrabold uppercase">Graphic Design · Wireframe & Studio Canva/Figma</p>
            <p className="text-[11px] text-zinc-300">Susun Low-Fi Wireframe, desain di Canva/Figma, lalu kirim link & hasil gambar untuk diperiksa admin.</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setViewMode("wireframe")}
            className={`inline-flex items-center gap-1.5 rounded px-3 py-1.5 text-xs font-bold ${viewMode === "wireframe" ? "bg-[#0D99FF] text-white" : "bg-[#3F3F46] text-zinc-200"}`}
          >
            <LayoutGrid className="h-3.5 w-3.5" /> 1. Low-Fi Wireframe
          </button>
          <button
            type="button"
            onClick={() => setViewMode("submit_design")}
            className={`inline-flex items-center gap-1.5 rounded px-3 py-1.5 text-xs font-bold ${viewMode === "submit_design" ? "bg-[#0D99FF] text-white" : "bg-[#3F3F46] text-zinc-200"}`}
          >
            <Upload className="h-3.5 w-3.5" /> 2. Canva / Figma & Kirim Hasil
          </button>
        </div>
      </div>

      {/* 3-Panel Design Studio */}
      <div className="grid lg:grid-cols-[240px_1fr_320px]">
        {/* Left: Layers & Brief Swatches */}
        <aside className="space-y-4 border-b border-zinc-200 bg-white p-3.5 text-xs lg:border-r lg:border-b-0">
          <div>
            <div className="flex items-center justify-between font-bold uppercase text-zinc-600">
              <span className="inline-flex items-center gap-1"><Layers className="h-3.5 w-3.5" /> Layers Wireframe</span>
              <button
                type="button"
                onClick={() => emit(template.wireframe_template?.blocks || [])}
                className="inline-flex items-center gap-1 text-[11px] text-blue-600 hover:underline"
              >
                <RotateCcw className="h-3 w-3" /> Reset
              </button>
            </div>
            <div className="mt-2 space-y-1">
              {blocks.map((b) => (
                <button
                  key={b.id}
                  type="button"
                  onClick={() => { setSelectedBlockId(b.id); setViewMode("wireframe"); }}
                  className={`flex w-full items-center justify-between rounded px-2.5 py-1.5 text-left font-medium ${
                    b.id === selectedBlockId ? "bg-sky-50 text-[#0D99FF] ring-1 ring-[#0D99FF]" : "hover:bg-zinc-100"
                  }`}
                >
                  <span className="truncate">{b.label}</span>
                  <span className="font-mono text-[10px] uppercase text-zinc-400">{b.type}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="border-t border-zinc-200 pt-3">
            <p className="font-bold uppercase text-zinc-600">Tambah Komponen</p>
            <div className="mt-2 grid grid-cols-2 gap-1.5">
              {(Object.keys(BLOCK_DEFAULTS) as WireframeBlock["type"][]).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => addBlock(t)}
                  className="inline-flex items-center gap-1 rounded border border-zinc-300 px-2 py-1 text-[11px] font-semibold capitalize hover:border-[#0D99FF] hover:bg-sky-50"
                >
                  <Plus className="h-3 w-3" /> {t}
                </button>
              ))}
            </div>
          </div>

          {template.brief && (
            <div className="border-t border-zinc-200 pt-3">
              <p className="font-bold uppercase text-zinc-600">Design Brief</p>
              {template.brief.canvas_size && <p className="mt-1 text-[11px]">Ukuran: <b>{template.brief.canvas_size}</b></p>}
              {template.brief.typography && <p className="mt-0.5 text-[11px]">Font: <b>{template.brief.typography}</b></p>}
              {Array.isArray(template.brief.palette) && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {template.brief.palette.map((hex) => (
                    <button
                      key={hex}
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(hex);
                        setCopiedHex(hex);
                      }}
                      className="inline-flex items-center gap-1 rounded border border-zinc-300 px-1.5 py-0.5 font-mono text-[10px]"
                    >
                      <span className="h-2.5 w-2.5 rounded-full border border-black/20" style={{ backgroundColor: hex }} />
                      {hex}
                      {copiedHex === hex ? <Check className="h-2.5 w-2.5 text-emerald-600" /> : <Copy className="h-2.5 w-2.5 text-zinc-400" />}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </aside>

        {/* Center Stage */}
        <div
          className="flex min-h-[560px] flex-col items-center justify-center overflow-auto p-6"
          style={{
            backgroundImage: "radial-gradient(#CBD5E1 1px, transparent 1px)",
            backgroundSize: "16px 16px",
          }}
        >
          {viewMode === "wireframe" ? (
            <div
              ref={boardRef}
              onPointerMove={handleBoardMove}
              onPointerUp={() => setDraggingId(null)}
              onPointerCancel={() => setDraggingId(null)}
              onPointerLeave={() => setDraggingId(null)}
              style={{ width: canvasW, height: canvasH }}
              className="relative shrink-0 select-none border border-zinc-300 bg-white shadow-md"
            >
              {blocks.map((b) => {
                const active = b.id === selectedBlockId;
                return (
                  <div
                    key={b.id}
                    onPointerDown={(e) => {
                      e.currentTarget.setPointerCapture?.(e.pointerId);
                      setSelectedBlockId(b.id);
                      setDraggingId(b.id);
                    }}
                    style={{ left: b.x, top: b.y, width: b.w, height: b.h }}
                    className={`touch-none absolute flex cursor-move flex-col items-center justify-center border-2 border-dashed bg-zinc-50/90 p-2 text-center transition-colors ${
                      active ? "border-[#0D99FF] bg-sky-50/80 ring-2 ring-[#0D99FF]/30" : "border-zinc-400 hover:border-zinc-700"
                    }`}
                  >
                    <span className="font-mono text-[10px] uppercase text-zinc-400">{b.type}</span>
                    <span className="text-xs font-bold text-zinc-800">{b.label}</span>
                    <span className="mt-0.5 font-mono text-[9px] text-zinc-400">
                      {b.w}×{b.h}
                    </span>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="w-full max-w-2xl space-y-4">
              <div className="rounded-lg border border-zinc-300 bg-white p-4 shadow-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-extrabold uppercase text-zinc-700">
                      Template Starter ({selectedTool.toUpperCase()})
                    </p>
                    <p className="text-[11px] text-zinc-500">
                      Buka template di {selectedTool === "figma" ? "Figma" : "Canva"} untuk menduplikasi & mendesain sesuai Low-Fi Wireframe Anda.
                    </p>
                  </div>
                  {templateUrl && (
                    <a
                      href={templateUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 rounded bg-[#0D99FF] px-3 py-2 text-xs font-bold text-white hover:bg-blue-600"
                    >
                      <ExternalLink className="h-3.5 w-3.5" /> Buka Template {selectedTool}
                    </a>
                  )}
                </div>
                {starterEmbed && (
                  <iframe
                    title="Starter Design Template"
                    src={starterEmbed}
                    className="mt-3 h-72 w-full rounded border border-zinc-200"
                    allowFullScreen
                  />
                )}
              </div>

              {studentEmbed && (
                <div className="rounded-lg border border-zinc-300 bg-white p-4 shadow-sm">
                  <p className="mb-2 text-xs font-extrabold uppercase text-zinc-700">Pratinjau Link Karya Anda</p>
                  <iframe
                    title="Student Design Preview"
                    src={studentEmbed}
                    className="h-72 w-full rounded border border-zinc-200"
                    allowFullScreen
                  />
                </div>
              )}
            </div>
          )}
        </div>

        {/* Right: Properties + Kirim Hasil Desain ke Website */}
        <aside className="space-y-4 border-t border-zinc-200 bg-white p-4 text-xs lg:border-t-0 lg:border-l">
          {viewMode === "wireframe" && selectedBlock && (
            <div className="space-y-2.5 border-b border-zinc-200 pb-4">
              <div className="flex items-center justify-between">
                <h3 className="font-extrabold uppercase text-zinc-700">Properti Blok</h3>
                <button
                  type="button"
                  onClick={() => {
                    const next = blocks.filter((b) => b.id !== selectedBlock.id);
                    setSelectedBlockId(next[0]?.id || null);
                    emit(next);
                  }}
                  className="inline-flex items-center gap-1 text-rose-600 hover:underline"
                >
                  <Trash2 className="h-3.5 w-3.5" /> Hapus
                </button>
              </div>
              <label className="grid gap-1 font-semibold">
                Label
                <input
                  value={selectedBlock.label}
                  onChange={(e) => updateBlock(selectedBlock.id, { label: e.target.value })}
                  className="rounded border border-zinc-300 px-2.5 py-1.5"
                />
              </label>
              <div className="grid grid-cols-2 gap-2">
                <label className="grid gap-1 font-semibold">
                  Lebar (W)
                  <input
                    type="number"
                    min={40}
                    max={canvasW}
                    value={selectedBlock.w}
                    onChange={(e) => updateBlock(selectedBlock.id, { w: Math.max(40, Math.min(canvasW, Number(e.target.value) || 40)) })}
                    className="rounded border border-zinc-300 px-2 py-1 font-mono"
                  />
                </label>
                <label className="grid gap-1 font-semibold">
                  Tinggi (H)
                  <input
                    type="number"
                    min={24}
                    max={canvasH}
                    value={selectedBlock.h}
                    onChange={(e) => updateBlock(selectedBlock.id, { h: Math.max(24, Math.min(canvasH, Number(e.target.value) || 24)) })}
                    className="rounded border border-zinc-300 px-2 py-1 font-mono"
                  />
                </label>
              </div>
            </div>
          )}

          {/* Submit Design Link + Export Image for Manual Admin Review */}
          <div className="space-y-3">
            <h3 className="font-extrabold uppercase text-zinc-700">Kirim Hasil Desain ke Website</h3>
            <div>
              <p className="mb-1.5 font-semibold">Pilih Tool Desain:</p>
              <div className="grid grid-cols-2 gap-2">
                {(["figma", "canva"] as const).map((tool) => {
                  const disabled = policy !== "choice" && policy !== tool;
                  return (
                    <button
                      key={tool}
                      type="button"
                      disabled={disabled}
                      onClick={() => emit(blocks, tool)}
                      className={`rounded border px-3 py-2 font-bold uppercase ${
                        selectedTool === tool
                          ? "border-[#0D99FF] bg-sky-50 text-[#0D99FF]"
                          : "border-zinc-300 bg-white text-zinc-700"
                      } disabled:opacity-40`}
                    >
                      {tool}
                    </button>
                  );
                })}
              </div>
            </div>

            <label className="grid gap-1 font-semibold">
              Link Desain Publik ({selectedTool.toUpperCase()})
              <input
                type="url"
                value={designUrl}
                onChange={(e) => emit(blocks, selectedTool, e.target.value)}
                placeholder={`https://www.${selectedTool}.com/...`}
                className="rounded border border-zinc-300 px-2.5 py-1.5 font-mono text-[11px]"
              />
            </label>

            <label className="grid gap-1 font-semibold">
              Unggah Gambar Hasil Desain (PNG/JPG, maks 2 MB)
              <input
                type="file"
                accept="image/png,image/jpeg,image/jpg"
                onChange={handleExportUpload}
                className="rounded border border-zinc-300 p-1.5 text-[11px]"
              />
            </label>
            {uploading && <p className="text-[11px] text-blue-600">Mengunggah gambar hasil desain…</p>}
            {uploadError && <p className="text-[11px] font-bold text-rose-600">{uploadError}</p>}

            {lampiranFileId && (
              <div>
                <p className="mb-1 text-[11px] font-semibold text-emerald-700">Gambar Hasil Siap Diperiksa Admin:</p>
                <AuthImage
                  url={`/api/elearning/files/${lampiranFileId}`}
                  token={token}
                  alt="Hasil desain grafis"
                  className="max-h-48 w-full rounded border border-zinc-300 object-contain bg-zinc-50"
                />
              </div>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
