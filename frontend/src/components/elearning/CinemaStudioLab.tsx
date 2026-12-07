"use client";

import { useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Camera,
  Film,
  Grid3X3,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Scissors,
  Trash2,
  Video,
} from "lucide-react";
import type { CameraSettings, CinemaClip, CinemaTemplateConfig } from "@/lib/elearning-types";

const SHUTTER_MAP: Record<string, number> = {
  "1/30": 1 / 30,
  "1/50": 1 / 50,
  "1/60": 1 / 60,
  "1/100": 1 / 100,
  "1/125": 1 / 125,
  "1/250": 1 / 250,
  "1/500": 1 / 500,
};

function computeExposureEv(cam: CameraSettings): number {
  const shutterSec = SHUTTER_MAP[cam.shutter] || 1 / 60;
  const ev = Math.log2((cam.aperture * cam.aperture) / shutterSec) - Math.log2(cam.iso / 100);
  // Relative to a neutral baseline ~EV 9.5
  return Number((9.5 - ev).toFixed(2));
}

export default function CinemaStudioLab({
  template,
  initialPayload,
  onChange,
}: {
  template: CinemaTemplateConfig;
  initialPayload?: Record<string, unknown>;
  onChange: (payload: Record<string, unknown>) => void;
}) {
  const enabledModes = template.enabled_modes || ["virtual_camera", "timeline_editor"];
  const [mode, setMode] = useState<"virtual_camera" | "timeline_editor">(enabledModes[0] || "virtual_camera");

  const defaultCam: CameraSettings = {
    iso: template.camera_defaults?.iso ?? 400,
    shutter: template.camera_defaults?.shutter ?? "1/60",
    aperture: template.camera_defaults?.aperture ?? 2.8,
    kelvin: template.camera_defaults?.kelvin ?? 5600,
    focal_mm: template.camera_defaults?.focal_mm ?? 50,
    grid: template.camera_defaults?.grid ?? "thirds",
  };

  const [camera, setCamera] = useState<CameraSettings>(() => {
    const saved = initialPayload?.camera as Partial<CameraSettings> | undefined;
    return saved ? { ...defaultCam, ...saved } : defaultCam;
  });

  const [clips, setClips] = useState<CinemaClip[]>(() => {
    if (Array.isArray(initialPayload?.timeline_clips)) {
      return initialPayload.timeline_clips as CinemaClip[];
    }
    return template.starter_clips || [];
  });

  const [selectedClipId, setSelectedClipId] = useState<string | null>(clips[0]?.id || null);
  const [playing, setPlaying] = useState(false);
  const [playhead, setPlayhead] = useState(0);
  const [webcamActive, setWebcamActive] = useState(false);
  const [webcamError, setWebcamError] = useState("");
  const [shots, setShots] = useState<string[]>([]);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const isoList = template.camera_options?.iso_values || [100, 200, 400, 800, 1600, 3200];
  const shutterList = template.camera_options?.shutter_values || ["1/30", "1/50", "1/60", "1/100", "1/125", "1/250", "1/500"];
  const apertureList = template.camera_options?.aperture_values || [1.4, 1.8, 2.8, 4.0, 5.6, 8.0, 11.0];
  const focalList = template.camera_options?.focal_values || [24, 35, 50, 85];
  const kelvinMin = template.camera_options?.kelvin_min ?? 2800;
  const kelvinMax = template.camera_options?.kelvin_max ?? 8000;

  const totalDuration = Math.max(
    12,
    ...clips.map((c) => (Number(c.start) || 0) + (Number(c.duration) || 1)),
  );

  function syncOut(nextCam: CameraSettings, nextClips: CinemaClip[]) {
    setCamera(nextCam);
    setClips(nextClips);
    onChange({ camera: nextCam, timeline_clips: nextClips });
  }

  function updateCam(patch: Partial<CameraSettings>) {
    syncOut({ ...camera, ...patch }, clips);
  }

  function recalcVideoStarts(list: CinemaClip[]): CinemaClip[] {
    let cursor = 0;
    return list.map((c) => {
      if (c.track !== "video") return c;
      const updated = { ...c, start: cursor };
      cursor += Math.max(1, c.duration);
      return updated;
    });
  }

  function moveVideoClip(clipId: string, dir: -1 | 1) {
    const videos = clips.filter((c) => c.track === "video").sort((a, b) => a.start - b.start);
    const others = clips.filter((c) => c.track !== "video");
    const idx = videos.findIndex((c) => c.id === clipId);
    const targetIdx = idx + dir;
    if (idx < 0 || targetIdx < 0 || targetIdx >= videos.length) return;
    const swapped = [...videos];
    [swapped[idx], swapped[targetIdx]] = [swapped[targetIdx], swapped[idx]];
    syncOut(camera, [...recalcVideoStarts(swapped), ...others]);
  }

  function updateClip(clipId: string, patch: Partial<CinemaClip>) {
    const updated = clips.map((c) => (c.id === clipId ? { ...c, ...patch } : c));
    const videos = recalcVideoStarts(updated.filter((c) => c.track === "video").sort((a, b) => a.start - b.start));
    const others = updated.filter((c) => c.track !== "video");
    syncOut(camera, [...videos, ...others]);
  }

  function addClip(track: CinemaClip["track"]) {
    const used = clips.map((c) => c.id);
    let n = used.length + 1;
    while (used.includes(`${track}-${n}`)) n += 1;
    const id = `${track}-${n}`;
    const newClip: CinemaClip = {
      id,
      track,
      label: track === "video" ? "Klip Baru" : track === "text" ? "Judul Teks" : "Audio Track",
      start: track === "video" ? clips.filter((c) => c.track === "video").reduce((acc, c) => acc + c.duration, 0) : Math.floor(playhead),
      duration: 4,
      transition: "fade",
      text: track === "text" ? "Arahkan teks di sini" : "",
    };
    const next = [...clips, newClip];
    setSelectedClipId(id);
    syncOut(camera, next);
  }

  function removeClip(clipId: string) {
    const remaining = clips.filter((c) => c.id !== clipId);
    const videos = recalcVideoStarts(remaining.filter((c) => c.track === "video").sort((a, b) => a.start - b.start));
    const others = remaining.filter((c) => c.track !== "video");
    if (selectedClipId === clipId) setSelectedClipId(remaining[0]?.id || null);
    syncOut(camera, [...videos, ...others]);
  }

  useEffect(() => {
    if (!playing) return;
    const interval = setInterval(() => {
      setPlayhead((cur) => {
        const next = cur + 0.25;
        if (next >= totalDuration) {
          setPlaying(false);
          return 0;
        }
        return next;
      });
    }, 250);
    return () => clearInterval(interval);
  }, [playing, totalDuration]);

  useEffect(() => {
    return () => {
      streamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  async function toggleWebcam() {
    if (webcamActive) {
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
      setWebcamActive(false);
      return;
    }
    setWebcamError("");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true });
      streamRef.current = stream;
      setWebcamActive(true);
      if (videoRef.current) videoRef.current.srcObject = stream;
    } catch {
      setWebcamError("Webcam tidak tersedia/ditolak; menggunakan scene simulator bawaan.");
    }
  }

  const ev = computeExposureEv(camera);
  const brightness = Math.max(0.35, Math.min(2.1, 1 + ev * 0.22));
  const bgBlur = Math.max(0, (8 - camera.aperture) * 0.8);
  const zoomScale = camera.focal_mm / 35;
  const warmth = ((camera.kelvin - 5600) / 2800) * 18;
  const activeVideoClip = clips.find(
    (c) => c.track === "video" && playhead >= c.start && playhead < c.start + c.duration,
  );
  const activeTextClips = clips.filter(
    (c) => c.track === "text" && playhead >= c.start && playhead < c.start + c.duration,
  );
  const activeAudioClips = clips.filter(
    (c) => c.track === "audio" && playhead >= c.start && playhead < c.start + c.duration,
  );
  const selectedClip = clips.find((c) => c.id === selectedClipId) || null;

  return (
    <div className="overflow-hidden rounded-lg border border-[#252A38] bg-[#0D0F14] text-[#F1F5F9] shadow-xl">
      {/* Dark NLE Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#252A38] bg-[#151821] px-4 py-3">
        <div className="flex items-center gap-2.5">
          <Film className="h-5 w-5 text-[#00D1FF]" />
          <div>
            <p className="text-xs font-extrabold tracking-wider uppercase">Cinematography · Studio Kamera & CapCut Lite</p>
            <p className="text-[11px] text-slate-400">Sesuaikan angka parameter kamera atau susun & arahkan klip pada timeline ringan.</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {enabledModes.includes("virtual_camera") && (
            <button
              type="button"
              onClick={() => setMode("virtual_camera")}
              className={`inline-flex items-center gap-1.5 rounded px-3 py-1.5 text-xs font-bold ${mode === "virtual_camera" ? "bg-[#00D1FF] text-black" : "bg-[#222736] text-slate-300"}`}
            >
              <Camera className="h-3.5 w-3.5" /> Kamera Virtual
            </button>
          )}
          {enabledModes.includes("timeline_editor") && (
            <button
              type="button"
              onClick={() => setMode("timeline_editor")}
              className={`inline-flex items-center gap-1.5 rounded px-3 py-1.5 text-xs font-bold ${mode === "timeline_editor" ? "bg-[#00D1FF] text-black" : "bg-[#222736] text-slate-300"}`}
            >
              <Scissors className="h-3.5 w-3.5" /> CapCut Timeline Lite
            </button>
          )}
        </div>
      </div>

      {mode === "virtual_camera" ? (
        <div className="grid gap-4 p-4 lg:grid-cols-[1.2fr_1fr]">
          {/* Optical Viewfinder */}
          <div className="space-y-3">
            {template.camera_challenge && (
              <div className="rounded border border-cyan-500/40 bg-cyan-950/30 p-3 text-xs text-cyan-100">
                <strong>Instruksi Admin:</strong> {template.camera_challenge}
              </div>
            )}

            <div className="relative aspect-video overflow-hidden rounded border border-[#2C3344] bg-black">
              {webcamActive ? (
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  muted
                  style={{
                    filter: `brightness(${brightness}) sepia(${Math.max(0, warmth / 80)})`,
                    transform: `scale(${Math.max(1, zoomScale * 0.85)})`,
                  }}
                  className="h-full w-full object-cover transition-all duration-200"
                />
              ) : (
                <div
                  className="relative flex h-full w-full items-center justify-center overflow-hidden transition-all duration-200"
                  style={{
                    filter: `brightness(${brightness})`,
                    background: `radial-gradient(circle at 30% 30%, hsl(${38 - warmth}, 75%, 38%), #0f172a 75%)`,
                    transform: `scale(${Math.max(0.85, Math.min(1.55, zoomScale * 0.85))})`,
                  }}
                >
                  {/* Simulated background depth shapes blurred by Aperture */}
                  <div
                    style={{ filter: `blur(${bgBlur}px)` }}
                    className="pointer-events-none absolute inset-0 flex items-center justify-around opacity-55"
                  >
                    <div className="h-24 w-24 rounded-full bg-amber-300/60" />
                    <div className="h-32 w-20 rounded bg-sky-400/40" />
                    <div className="h-20 w-20 rounded-full bg-rose-400/50" />
                  </div>
                  {/* Subject silhouette */}
                  <div className="relative z-10 flex flex-col items-center">
                    <div className="h-20 w-20 rounded-full border-2 border-white/60 bg-slate-200/85 shadow-xl" />
                    <div className="mt-2 h-24 w-36 rounded-t-3xl border-2 border-white/50 bg-slate-300/80 shadow-xl" />
                  </div>
                </div>
              )}

              {/* Grid Overlays */}
              {camera.grid === "thirds" && (
                <div className="pointer-events-none absolute inset-0 grid grid-cols-3 grid-rows-3">
                  {Array.from({ length: 9 }).map((_, idx) => (
                    <div key={idx} className="border border-white/25" />
                  ))}
                </div>
              )}
              {camera.grid === "cross" && (
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                  <div className="h-8 w-8 border border-cyan-400/70" />
                </div>
              )}

              {/* Viewfinder Top/Bottom HUD */}
              <div className="pointer-events-none absolute inset-x-0 top-0 flex items-center justify-between bg-gradient-to-b from-black/75 to-transparent px-3 py-2 font-mono text-[11px]">
                <span className="inline-flex items-center gap-1.5 font-bold text-red-400">
                  <span className="h-2 w-2 rounded-full bg-red-500" /> REC STANDBY
                </span>
                <span>EV {ev >= 0 ? `+${ev}` : ev}</span>
              </div>
              <div className="pointer-events-none absolute inset-x-0 bottom-0 flex flex-wrap items-center justify-between gap-2 bg-gradient-to-t from-black/85 to-transparent px-3 py-2 font-mono text-[11px] text-cyan-200">
                <span>ISO {camera.iso}</span>
                <span>{camera.shutter}</span>
                <span>f/{camera.aperture}</span>
                <span>{camera.kelvin}K</span>
                <span>{camera.focal_mm}mm</span>
                <span>GRID: {camera.grid.toUpperCase()}</span>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={toggleWebcam}
                  className="inline-flex items-center gap-1.5 rounded border border-[#2C3344] bg-[#1C212E] px-3 py-1.5 text-xs font-semibold hover:bg-[#272E40]"
                >
                  <Video className="h-3.5 w-3.5 text-[#00D1FF]" />
                  {webcamActive ? "Matikan Webcam" : "Gunakan Webcam Live"}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setShots((prev) => [
                      `Shot #${prev.length + 1}: ISO ${camera.iso} · ${camera.shutter} · f/${camera.aperture} · ${camera.kelvin}K · ${camera.focal_mm}mm`,
                      ...prev.slice(0, 4),
                    ])
                  }
                  className="inline-flex items-center gap-1.5 rounded bg-red-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-red-500"
                >
                  <Camera className="h-3.5 w-3.5" /> Capture Shot
                </button>
              </div>
              {webcamError && <span className="text-xs text-amber-300">{webcamError}</span>}
            </div>
            {shots.length > 0 && (
              <div className="rounded border border-[#252A38] bg-[#151821] p-2.5 font-mono text-[11px] text-slate-300">
                {shots.map((s, idx) => (
                  <div key={idx}>{s}</div>
                ))}
              </div>
            )}
          </div>

          {/* Numeric Camera Parameter Controls */}
          <div className="space-y-4 rounded border border-[#252A38] bg-[#151821] p-4 text-xs">
            <div>
              <p className="mb-1.5 font-bold text-slate-300 uppercase">ISO Sensitivity ({camera.iso})</p>
              <div className="flex flex-wrap gap-1.5">
                {isoList.map((val) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => updateCam({ iso: val })}
                    className={`rounded px-2.5 py-1 font-mono font-bold ${camera.iso === val ? "bg-[#00D1FF] text-black" : "bg-[#222736] text-slate-300"}`}
                  >
                    {val}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <p className="mb-1.5 font-bold text-slate-300 uppercase">Shutter Speed ({camera.shutter})</p>
              <div className="flex flex-wrap gap-1.5">
                {shutterList.map((val) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => updateCam({ shutter: val })}
                    className={`rounded px-2.5 py-1 font-mono font-bold ${camera.shutter === val ? "bg-[#00D1FF] text-black" : "bg-[#222736] text-slate-300"}`}
                  >
                    {val}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <p className="mb-1.5 font-bold text-slate-300 uppercase">Aperture / DoF (f/{camera.aperture})</p>
              <div className="flex flex-wrap gap-1.5">
                {apertureList.map((val) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => updateCam({ aperture: val })}
                    className={`rounded px-2.5 py-1 font-mono font-bold ${camera.aperture === val ? "bg-[#00D1FF] text-black" : "bg-[#222736] text-slate-300"}`}
                  >
                    f/{val}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <p className="mb-1.5 font-bold text-slate-300 uppercase">White Balance: {camera.kelvin}K</p>
              <input
                type="range"
                min={kelvinMin}
                max={kelvinMax}
                step={100}
                value={camera.kelvin}
                onChange={(e) => updateCam({ kelvin: Number(e.target.value) })}
                className="w-full accent-[#00D1FF]"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <p className="mb-1.5 font-bold text-slate-300 uppercase">Focal Length ({camera.focal_mm}mm)</p>
                <div className="flex flex-wrap gap-1.5">
                  {focalList.map((val) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => updateCam({ focal_mm: val })}
                      className={`rounded px-2.5 py-1 font-mono font-bold ${camera.focal_mm === val ? "bg-[#00D1FF] text-black" : "bg-[#222736] text-slate-300"}`}
                    >
                      {val}mm
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <p className="mb-1.5 font-bold text-slate-300 uppercase">Framing Grid</p>
                <div className="flex flex-wrap gap-1.5">
                  {(["none", "thirds", "cross"] as const).map((g) => (
                    <button
                      key={g}
                      type="button"
                      onClick={() => updateCam({ grid: g })}
                      className={`inline-flex items-center gap-1 rounded px-2.5 py-1 font-bold uppercase ${camera.grid === g ? "bg-[#00D1FF] text-black" : "bg-[#222736] text-slate-300"}`}
                    >
                      <Grid3X3 className="h-3 w-3" /> {g}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      ) : (
        /* Lightweight CapCut Timeline Lite: Menyusun, Mengarahkan, dan Cek */
        <div className="space-y-4 p-4">
          {template.timeline_challenge && (
            <div className="rounded border border-cyan-500/40 bg-cyan-950/30 p-3 text-xs text-cyan-100">
              <strong>Arahan Susunan Admin:</strong> {template.timeline_challenge}
            </div>
          )}

          <div className="grid gap-4 lg:grid-cols-[1.2fr_1fr]">
            {/* 16:9 Player Monitor */}
            <div className="space-y-2">
              <div className="relative flex aspect-video items-center justify-center overflow-hidden rounded border border-[#2C3344] bg-[#06070A] p-4 text-center">
                {activeVideoClip ? (
                  <div className="space-y-2">
                    <span className="inline-block rounded bg-[#00D1FF]/20 px-2 py-0.5 font-mono text-[10px] uppercase text-[#00D1FF]">
                      Video · Transisi: {activeVideoClip.transition}
                    </span>
                    <p className="text-xl font-extrabold">{activeVideoClip.label}</p>
                  </div>
                ) : (
                  <p className="text-xs text-slate-500">Gap kosong pada playhead ({playhead.toFixed(1)}s)</p>
                )}

                {activeTextClips.map((tc) => (
                  <div
                    key={tc.id}
                    className="absolute inset-x-6 bottom-8 rounded bg-black/70 px-3 py-1.5 text-sm font-extrabold tracking-wide text-amber-300"
                  >
                    {tc.text || tc.label}
                  </div>
                ))}

                {activeAudioClips.length > 0 && (
                  <div className="absolute top-3 right-3 rounded bg-emerald-500/20 px-2 py-1 font-mono text-[10px] text-emerald-300">
                    Audio: {activeAudioClips.map((a) => a.label).join(", ")}
                  </div>
                )}
              </div>

              <div className="flex items-center gap-3 rounded border border-[#252A38] bg-[#151821] px-3 py-2">
                <button
                  type="button"
                  onClick={() => setPlaying((p) => !p)}
                  className="inline-flex items-center gap-1 rounded bg-[#00D1FF] px-3 py-1 text-xs font-extrabold text-black"
                >
                  {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                  {playing ? "Pause" : "Play"}
                </button>
                <input
                  type="range"
                  min={0}
                  max={totalDuration}
                  step={0.25}
                  value={playhead}
                  onChange={(e) => setPlayhead(Number(e.target.value))}
                  className="flex-1 accent-[#00D1FF]"
                />
                <span className="font-mono text-xs text-slate-300">
                  {playhead.toFixed(1)}s / {totalDuration.toFixed(1)}s
                </span>
              </div>
            </div>

            {/* Direction & Clip Inspector */}
            <div className="space-y-3 rounded border border-[#252A38] bg-[#151821] p-4 text-xs">
              <div className="flex items-center justify-between">
                <h3 className="font-extrabold tracking-wider text-[#00D1FF] uppercase">
                  Panel Arahan Klip
                </h3>
                <button
                  type="button"
                  onClick={() => syncOut(camera, template.starter_clips || [])}
                  className="inline-flex items-center gap-1 rounded bg-[#222736] px-2 py-1 text-[11px] font-semibold"
                >
                  <RotateCcw className="h-3 w-3" /> Reset Klip
                </button>
              </div>
              {selectedClip ? (
                <div className="grid gap-2.5">
                  <label className="grid gap-1 font-semibold">
                    Label Klip ({selectedClip.track})
                    <input
                      value={selectedClip.label}
                      onChange={(e) => updateClip(selectedClip.id, { label: e.target.value })}
                      className="rounded border border-[#2C3344] bg-[#0D0F14] px-2.5 py-1.5 text-white"
                    />
                  </label>
                  {selectedClip.track === "text" && (
                    <label className="grid gap-1 font-semibold">
                      Teks Arahan di Layar
                      <input
                        value={selectedClip.text}
                        onChange={(e) => updateClip(selectedClip.id, { text: e.target.value })}
                        className="rounded border border-[#2C3344] bg-[#0D0F14] px-2.5 py-1.5 text-white"
                      />
                    </label>
                  )}
                  <div className="grid grid-cols-2 gap-2">
                    <label className="grid gap-1 font-semibold">
                      Durasi (detik)
                      <input
                        type="number"
                        min={1}
                        max={60}
                        value={selectedClip.duration}
                        onChange={(e) => updateClip(selectedClip.id, { duration: Math.max(1, Number(e.target.value) || 1) })}
                        className="rounded border border-[#2C3344] bg-[#0D0F14] px-2.5 py-1.5 text-white"
                      />
                    </label>
                    <label className="grid gap-1 font-semibold">
                      Transisi
                      <select
                        value={selectedClip.transition}
                        onChange={(e) => updateClip(selectedClip.id, { transition: e.target.value as CinemaClip["transition"] })}
                        className="rounded border border-[#2C3344] bg-[#0D0F14] px-2.5 py-1.5 text-white"
                      >
                        <option value="none">None</option>
                        <option value="cut">Cut</option>
                        <option value="fade">Fade</option>
                        <option value="dissolve">Dissolve</option>
                        <option value="slide">Slide</option>
                      </select>
                    </label>
                  </div>
                  <div className="flex flex-wrap gap-2 pt-1">
                    {selectedClip.track === "video" && (
                      <>
                        <button
                          type="button"
                          onClick={() => moveVideoClip(selectedClip.id, -1)}
                          className="inline-flex items-center gap-1 rounded bg-[#222736] px-2.5 py-1.5 font-bold hover:bg-[#2F364B]"
                        >
                          <ArrowLeft className="h-3.5 w-3.5" /> Geser Kiri
                        </button>
                        <button
                          type="button"
                          onClick={() => moveVideoClip(selectedClip.id, 1)}
                          className="inline-flex items-center gap-1 rounded bg-[#222736] px-2.5 py-1.5 font-bold hover:bg-[#2F364B]"
                        >
                          Geser Kanan <ArrowRight className="h-3.5 w-3.5" />
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => removeClip(selectedClip.id)}
                      className="inline-flex items-center gap-1 rounded bg-rose-700 px-2.5 py-1.5 font-bold text-white hover:bg-rose-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" /> Hapus Klip
                    </button>
                  </div>
                </div>
              ) : (
                <p className="text-slate-400">Klik klip di track untuk mengarahkan atau menyusun ulang.</p>
              )}
            </div>
          </div>

          {/* Multi-Track Timeline */}
          <div className="space-y-2 rounded border border-[#252A38] bg-[#151821] p-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-1">
              <span className="font-bold uppercase text-slate-300">Track Susunan Klip</span>
              <div className="flex gap-1.5">
                {(["video", "text", "audio"] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => addClip(t)}
                    className="inline-flex items-center gap-1 rounded bg-[#222736] px-2.5 py-1 text-[11px] font-bold uppercase hover:bg-[#00D1FF] hover:text-black"
                  >
                    <Plus className="h-3 w-3" /> {t}
                  </button>
                ))}
              </div>
            </div>

            {(["video", "text", "audio"] as const).map((track) => {
              const trackClips = clips
                .filter((c) => c.track === track)
                .sort((a, b) => a.start - b.start);
              return (
                <div key={track} className="grid grid-cols-[72px_1fr] items-center gap-2 rounded bg-[#0D0F14] p-2">
                  <span className="font-mono text-[11px] font-bold uppercase text-slate-400">{track}</span>
                  <div className="flex flex-wrap gap-2">
                    {trackClips.length === 0 ? (
                      <span className="text-[11px] text-slate-600">Kosong</span>
                    ) : (
                      trackClips.map((c, idx) => (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => {
                            setSelectedClipId(c.id);
                            setPlayhead(c.start);
                          }}
                          className={`rounded border px-3 py-1.5 text-left text-[11px] font-bold transition ${
                            c.id === selectedClipId
                              ? "border-white bg-[#00D1FF] text-black"
                              : track === "video"
                                ? "border-sky-500/40 bg-sky-950/60 text-sky-100"
                                : track === "text"
                                  ? "border-amber-500/40 bg-amber-950/60 text-amber-100"
                                  : "border-emerald-500/40 bg-emerald-950/60 text-emerald-100"
                          }`}
                        >
                          <div>{track === "video" ? `${idx + 1}. ` : ""}{c.label}</div>
                          <div className="font-mono text-[10px] opacity-80">{c.start}s–{c.start + c.duration}s</div>
                        </button>
                      ))
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
