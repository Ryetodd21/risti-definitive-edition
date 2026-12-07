"use client";

import { useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Camera,
  Download,
  Film,
  Focus,
  Grid3X3,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Scissors,
  Smartphone,
  SwitchCamera,
  Trash2,
  Video,
  Zap,
  ZapOff,
  ZoomIn,
} from "lucide-react";
import type { CameraSettings, CinemaClip, CinemaTemplateConfig } from "@/lib/elearning-types";
import {
  buildGetUserMediaConstraints,
  buildTrackConstraintSet,
  type CameraHardwareControlState,
  type CameraResolutionPreset,
  computeExposureEv,
  defaultCameraSettings,
  type ExtendedCameraCapabilities,
  type ExtendedCameraSettings,
  recalcVideoStarts,
} from "@/lib/elearning-lab-helpers";

interface ImageCaptureApi {
  takePhoto: (photoSettings?: Record<string, unknown>) => Promise<Blob>;
}

type ImageCaptureCtor = new (track: MediaStreamTrack) => ImageCaptureApi;

interface VideoDeviceOption {
  deviceId: string;
  label: string;
}

interface CapturedShot {
  id: string;
  summary: string;
  previewUrl?: string;
  filename?: string;
  source: "image-capture" | "canvas" | "mobile-native" | "simulator";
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

  const defaultCam: CameraSettings = defaultCameraSettings(template);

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
  const [shots, setShots] = useState<CapturedShot[]>([]);
  const [videoDevices, setVideoDevices] = useState<VideoDeviceOption[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>("");
  const [hwCaps, setHwCaps] = useState<ExtendedCameraCapabilities | null>(null);
  const [hwSettings, setHwSettings] = useState<ExtendedCameraSettings | null>(null);
  const [hwState, setHwState] = useState<CameraHardwareControlState>({
    facingMode: "environment",
    resolution: "fhd",
    zoom: 1,
    torch: false,
    exposureMode: "continuous",
    exposureCompensation: 0,
    whiteBalanceMode: "continuous",
    focusMode: "continuous",
    focusDistance: 0,
    mirrorFront: true,
  });
  const [hasImageCapture, setHasImageCapture] = useState(false);
  const [capturingPhoto, setCapturingPhoto] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const shotUrlsRef = useRef<Set<string>>(new Set());
  const mobileInputRef = useRef<HTMLInputElement | null>(null);
  const mountedRef = useRef(true);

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

  async function refreshVideoDevices() {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      if (!mountedRef.current) return;
      const cams = devices
        .filter((d) => d.kind === "videoinput")
        .map((d, idx) => ({
          deviceId: d.deviceId,
          label: d.label?.trim() || `Kamera ${idx + 1}`,
        }));
      setVideoDevices(cams);
    } catch {
      // Ignore device enumeration errors if permission is not granted yet.
    }
  }

  function stopCameraStream() {
    const stream = streamRef.current;
    if (stream) {
      for (const track of stream.getTracks()) {
        try {
          track.stop();
        } catch {
          // Ignore track stop errors.
        }
      }
    }
    streamRef.current = null;
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setWebcamActive(false);
    setHwCaps(null);
    setHwSettings(null);
    setHasImageCapture(false);
    setHwState((prev) => ({ ...prev, torch: false }));
  }

  async function applyHardwareConstraints(
    nextCamera: CameraSettings,
    nextHw: CameraHardwareControlState,
    capsOverride?: ExtendedCameraCapabilities | null,
  ) {
    const track = streamRef.current?.getVideoTracks()[0];
    const caps = capsOverride ?? hwCaps;
    if (!track || !caps) return;
    const constraintSet = buildTrackConstraintSet(caps, nextCamera, nextHw);
    if (Object.keys(constraintSet).length === 0) return;

    try {
      await track.applyConstraints({
        advanced: [constraintSet as MediaTrackConstraintSet],
      });
    } catch {
      for (const [key, val] of Object.entries(constraintSet)) {
        try {
          await track.applyConstraints({
            advanced: [{ [key]: val } as MediaTrackConstraintSet],
          });
        } catch {
          // Skip single unsupported driver constraint cleanly.
        }
      }
    }

    if (mountedRef.current && typeof track.getSettings === "function") {
      setHwSettings(track.getSettings() as ExtendedCameraSettings);
    }
  }

  function syncOut(nextCam: CameraSettings, nextClips: CinemaClip[]) {
    setCamera(nextCam);
    setClips(nextClips);
    onChange({ camera: nextCam, timeline_clips: nextClips });
    if (webcamActive) {
      void applyHardwareConstraints(nextCam, hwState);
    }
  }

  function updateCam(patch: Partial<CameraSettings>) {
    syncOut({ ...camera, ...patch }, clips);
  }

  function updateHwState(patch: Partial<CameraHardwareControlState>) {
    const nextHw: CameraHardwareControlState = { ...hwState, ...patch };
    setHwState(nextHw);
    if (webcamActive) {
      void applyHardwareConstraints(camera, nextHw);
    }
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
    mountedRef.current = true;
    const md = typeof navigator !== "undefined" ? navigator.mediaDevices : undefined;
    const onDeviceChange = () => {
      void refreshVideoDevices();
    };
    if (md?.enumerateDevices) {
      void md.enumerateDevices().then((devices) => {
        if (!mountedRef.current) return;
        const cams = devices
          .filter((d) => d.kind === "videoinput")
          .map((d, idx) => ({
            deviceId: d.deviceId,
            label: d.label?.trim() || `Kamera ${idx + 1}`,
          }));
        setVideoDevices(cams);
      }).catch(() => {});
    }
    md?.addEventListener?.("devicechange", onDeviceChange);
    const urls = shotUrlsRef.current;
    return () => {
      mountedRef.current = false;
      md?.removeEventListener?.("devicechange", onDeviceChange);
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
      urls.forEach((u) => URL.revokeObjectURL(u));
      urls.clear();
    };
  }, []);

  useEffect(() => {
    if (mode === "virtual_camera" && webcamActive && videoRef.current && streamRef.current) {
      videoRef.current.srcObject = streamRef.current;
    }
  }, [mode, webcamActive]);

  async function startCameraStream(opts?: {
    deviceId?: string;
    facingMode?: "environment" | "user";
    resolution?: CameraResolutionPreset;
  }) {
    const targetFacing = opts?.facingMode ?? hwState.facingMode;
    const targetRes = opts?.resolution ?? hwState.resolution;
    const targetDevId = opts?.deviceId !== undefined ? opts.deviceId : selectedDeviceId;

    setWebcamError("");
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      const originHint =
        typeof window !== "undefined" && !window.isSecureContext
          ? "WebRTC kamera live membutuhkan HTTPS atau localhost; gunakan tombol 'Kamera Bawaan HP' di sebelah."
          : "Browser ini tidak mendukung MediaDevices.getUserMedia; gunakan tombol 'Kamera Bawaan HP'.";
      setWebcamError(originHint);
      return;
    }

    stopCameraStream();
    try {
      const constraints = buildGetUserMediaConstraints({
        deviceId: targetDevId,
        facingMode: targetFacing,
        resolution: targetRes,
      });
      const stream = await navigator.mediaDevices.getUserMedia(constraints);
      if (!mountedRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      streamRef.current = stream;
      const track = stream.getVideoTracks()[0];
      const caps = (
        track && typeof track.getCapabilities === "function" ? track.getCapabilities() : {}
      ) as ExtendedCameraCapabilities;
      const settings = (
        track && typeof track.getSettings === "function" ? track.getSettings() : {}
      ) as ExtendedCameraSettings;

      const detectedFacing: "environment" | "user" =
        settings.facingMode === "user" || settings.facingMode === "environment"
          ? settings.facingMode
          : targetFacing;

      const nextHw: CameraHardwareControlState = {
        ...hwState,
        facingMode: detectedFacing,
        resolution: targetRes,
        zoom: typeof settings.zoom === "number" ? settings.zoom : (caps.zoom?.min ?? 1),
        torch: false,
        exposureCompensation:
          typeof settings.exposureCompensation === "number" ? settings.exposureCompensation : 0,
        exposureTime:
          typeof settings.exposureTime === "number" ? settings.exposureTime : caps.exposureTime?.min,
        focusDistance:
          typeof settings.focusDistance === "number"
            ? settings.focusDistance
            : (caps.focusDistance?.min ?? 0),
      };

      const ImageCaptureGlobal = (globalThis as { ImageCapture?: ImageCaptureCtor }).ImageCapture;
      setHasImageCapture(Boolean(track && ImageCaptureGlobal));
      setHwCaps(caps);
      setHwSettings(settings);
      setHwState(nextHw);
      if (settings.deviceId) {
        setSelectedDeviceId(settings.deviceId);
      }
      if (track) {
        track.addEventListener("ended", () => {
          if (mountedRef.current) {
            stopCameraStream();
            setWebcamError("Stream kamera dihentikan oleh sistem/perangkat.");
          }
        });
      }
      setWebcamActive(true);
      await refreshVideoDevices();
      void applyHardwareConstraints(camera, nextHw, caps);
    } catch (cause) {
      if (!mountedRef.current) return;
      const errName = cause instanceof Error ? cause.name : "";
      if (errName === "NotAllowedError" || errName === "PermissionDeniedError") {
        setWebcamError("Izin kamera ditolak. Izinkan akses kamera di browser HP/desktop atau gunakan Kamera Bawaan HP.");
      } else if (errName === "OverconstrainedError" || errName === "NotFoundError") {
        setWebcamError("Lensa/resolusi kamera tidak tersedia di perangkat ini. Coba ganti kamera atau resolusi 720p.");
      } else {
        setWebcamError("Kamera gagal dibuka; memakai simulator bawaan atau tombol Kamera Bawaan HP.");
      }
    }
  }

  async function toggleWebcam() {
    if (webcamActive) {
      stopCameraStream();
      return;
    }
    await startCameraStream();
  }

  async function switchFacingCamera() {
    const nextFacing: "environment" | "user" =
      hwState.facingMode === "environment" ? "user" : "environment";
    setSelectedDeviceId("");
    setHwState((prev) => ({ ...prev, facingMode: nextFacing }));
    if (webcamActive) {
      await startCameraStream({ deviceId: "", facingMode: nextFacing });
    }
  }

  async function triggerSingleShotFocus() {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track || !hwCaps?.focusMode?.includes("single-shot")) return;
    try {
      await track.applyConstraints({
        advanced: [{ focusMode: "single-shot" } as unknown as MediaTrackConstraintSet],
      });
      if (mountedRef.current && typeof track.getSettings === "function") {
        setHwSettings(track.getSettings() as ExtendedCameraSettings);
      }
    } catch {
      // Ignore if driver rejects single-shot refocus.
    }
  }

  function pushShot(shot: CapturedShot) {
    if (shot.previewUrl) {
      shotUrlsRef.current.add(shot.previewUrl);
    }
    setShots((prev) => {
      const next = [shot, ...prev];
      const kept = next.slice(0, 6);
      const removed = next.slice(6);
      for (const old of removed) {
        if (old.previewUrl) {
          URL.revokeObjectURL(old.previewUrl);
          shotUrlsRef.current.delete(old.previewUrl);
        }
      }
      return kept;
    });
  }

  async function handleCaptureShot() {
    const shotNo = shots.length + 1;
    const baseSummary = `ISO ${camera.iso} · ${camera.shutter} · f/${camera.aperture} · ${camera.kelvin}K · ${camera.focal_mm}mm`;
    const track = streamRef.current?.getVideoTracks()[0];

    if (webcamActive && track) {
      setCapturingPhoto(true);
      try {
        const ImageCaptureGlobal = (globalThis as { ImageCapture?: ImageCaptureCtor }).ImageCapture;
        if (ImageCaptureGlobal) {
          const ic = new ImageCaptureGlobal(track);
          const blob = await ic.takePhoto();
          const url = URL.createObjectURL(blob);
          const ext = blob.type.includes("png") ? "png" : "jpg";
          pushShot({
            id: `shot-${Date.now()}`,
            summary: `Shot #${shotNo} (ImageCapture Sensor · ${hwState.facingMode === "user" ? "Depan" : "Belakang"}): ${baseSummary}`,
            previewUrl: url,
            filename: `risti-cinema-${shotNo}.${ext}`,
            source: "image-capture",
          });
          return;
        }
      } catch {
        // Fallback to video frame canvas capture below when ImageCapture.takePhoto throws.
      } finally {
        if (mountedRef.current) setCapturingPhoto(false);
      }

      if (videoRef.current && videoRef.current.videoWidth > 0) {
        const video = videoRef.current;
        const canvas = document.createElement("canvas");
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
        const ctx = canvas.getContext("2d");
        if (ctx) {
          if (hwState.facingMode === "user" && hwState.mirrorFront) {
            ctx.translate(canvas.width, 0);
            ctx.scale(-1, 1);
          }
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          const blob = await new Promise<Blob | null>((resolve) =>
            canvas.toBlob((b) => resolve(b), "image/jpeg", 0.92),
          );
          if (blob) {
            const url = URL.createObjectURL(blob);
            pushShot({
              id: `shot-${Date.now()}`,
              summary: `Shot #${shotNo} (Frame ${canvas.width}x${canvas.height}): ${baseSummary}`,
              previewUrl: url,
              filename: `risti-cinema-${shotNo}.jpg`,
              source: "canvas",
            });
            return;
          }
        }
      }
    }

    pushShot({
      id: `shot-${Date.now()}`,
      summary: `Shot #${shotNo} (Simulator): ${baseSummary}`,
      source: "simulator",
    });
  }

  function handleMobileNativeCapture(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    const url = URL.createObjectURL(file);
    const shotNo = shots.length + 1;
    pushShot({
      id: `shot-${Date.now()}`,
      summary: `Shot #${shotNo} (Kamera Bawaan HP · ${file.name}): ISO ${camera.iso} · ${camera.shutter} · f/${camera.aperture} · ${camera.kelvin}K`,
      previewUrl: url,
      filename: file.name || `risti-hp-${shotNo}.jpg`,
      source: "mobile-native",
    });
    event.target.value = "";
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
                    transform: `${hwState.facingMode === "user" && hwState.mirrorFront ? "scaleX(-1) " : ""}scale(${Math.max(1, zoomScale * 0.85)})`,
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
              {camera.grid === "golden" && (
                <div className="pointer-events-none absolute inset-0 grid grid-cols-[38.2fr_23.6fr_38.2fr] grid-rows-[38.2fr_23.6fr_38.2fr]">
                  {Array.from({ length: 9 }).map((_, idx) => (
                    <div key={idx} className="border border-amber-300/30" />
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

            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={toggleWebcam}
                    className={`inline-flex items-center gap-1.5 rounded border px-3 py-1.5 text-xs font-semibold ${
                      webcamActive
                        ? "border-emerald-500/60 bg-emerald-950/50 text-emerald-200 hover:bg-emerald-900/60"
                        : "border-[#2C3344] bg-[#1C212E] hover:bg-[#272E40]"
                    }`}
                  >
                    <Video className="h-3.5 w-3.5 text-[#00D1FF]" />
                    {webcamActive ? "Matikan Kamera" : "Kamera HP / Webcam Live"}
                  </button>
                  <button
                    type="button"
                    onClick={switchFacingCamera}
                    title="Ganti Kamera Belakang / Depan"
                    className="inline-flex items-center gap-1.5 rounded border border-[#2C3344] bg-[#1C212E] px-2.5 py-1.5 text-xs font-semibold hover:bg-[#272E40]"
                  >
                    <SwitchCamera className="h-3.5 w-3.5 text-[#00D1FF]" />
                    {hwState.facingMode === "environment" ? "Kamera Belakang" : "Kamera Depan"}
                  </button>
                  <button
                    type="button"
                    disabled={capturingPhoto}
                    onClick={handleCaptureShot}
                    className="inline-flex items-center gap-1.5 rounded bg-red-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-red-500 disabled:opacity-50"
                  >
                    <Camera className="h-3.5 w-3.5" />
                    {capturingPhoto ? "Mengambil Foto…" : "Capture Shot"}
                  </button>
                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded border border-[#2C3344] bg-[#1C212E] px-2.5 py-1.5 text-xs font-semibold hover:bg-[#272E40]">
                    <Smartphone className="h-3.5 w-3.5 text-amber-300" />
                    <span>Kamera Bawaan HP</span>
                    <input
                      ref={mobileInputRef}
                      type="file"
                      accept="image/*"
                      capture="environment"
                      onChange={handleMobileNativeCapture}
                      className="sr-only"
                    />
                  </label>
                </div>
              </div>

              {/* Camera Device Selector + Resolution Preset */}
              <div className="flex flex-wrap items-center gap-2 rounded border border-[#252A38] bg-[#151821] px-3 py-2 text-[11px]">
                <label className="flex items-center gap-1.5 font-semibold text-slate-300">
                  Lensa:
                  <select
                    aria-label="Pilih Lensa Kamera"
                    value={selectedDeviceId}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      setSelectedDeviceId(nextId);
                      if (webcamActive) {
                        void startCameraStream({ deviceId: nextId });
                      }
                    }}
                    className="max-w-[200px] rounded border border-[#2C3344] bg-[#0D0F14] px-2 py-1 text-slate-100"
                  >
                    <option value="">Otomatis ({hwState.facingMode === "environment" ? "Belakang" : "Depan"})</option>
                    {videoDevices.map((d) => (
                      <option key={d.deviceId} value={d.deviceId}>
                        {d.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="flex items-center gap-1.5 font-semibold text-slate-300">
                  Resolusi:
                  <select
                    aria-label="Pilih Resolusi Kamera"
                    value={hwState.resolution}
                    onChange={(e) => {
                      const nextRes = e.target.value as CameraResolutionPreset;
                      setHwState((prev) => ({ ...prev, resolution: nextRes }));
                      if (webcamActive) {
                        void startCameraStream({ resolution: nextRes });
                      }
                    }}
                    className="rounded border border-[#2C3344] bg-[#0D0F14] px-2 py-1 font-mono text-slate-100"
                  >
                    <option value="hd">720p HD</option>
                    <option value="fhd">1080p FHD</option>
                    <option value="uhd">4K UHD</option>
                  </select>
                </label>
                {hwState.facingMode === "user" && (
                  <label className="inline-flex cursor-pointer items-center gap-1 text-slate-300">
                    <input
                      type="checkbox"
                      checked={hwState.mirrorFront}
                      onChange={(e) => setHwState((prev) => ({ ...prev, mirrorFront: e.target.checked }))}
                    />
                    Mirror Depan
                  </label>
                )}
              </div>

              {webcamActive && hwSettings && (
                <div className="space-y-2.5 rounded border border-cyan-500/40 bg-[#121722] p-3 text-[11px]">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#252A38] pb-2 font-mono text-[10px] text-cyan-200">
                    <span>
                      SENSOR AKTIF: {hwSettings.width ?? "?"}×{hwSettings.height ?? "?"} @{" "}
                      {hwSettings.frameRate ? `${Math.round(hwSettings.frameRate)}fps` : "auto"}
                    </span>
                    <span>
                      {hasImageCapture ? "ImageCapture API Aktif" : "Canvas Fallback Mode"}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {hwCaps?.torch === true && (
                      <button
                        type="button"
                        onClick={() => updateHwState({ torch: !hwState.torch })}
                        className={`inline-flex items-center gap-1 rounded border px-2.5 py-1 font-bold ${
                          hwState.torch
                            ? "border-amber-400 bg-amber-400 text-black"
                            : "border-[#2C3344] bg-[#1C212E] text-slate-200"
                        }`}
                      >
                        {hwState.torch ? <Zap className="h-3.5 w-3.5" /> : <ZapOff className="h-3.5 w-3.5" />}
                        {hwState.torch ? "Flash ON" : "Flash OFF"}
                      </button>
                    )}

                    {hwCaps?.exposureMode && hwCaps.exposureMode.includes("manual") && (
                      <button
                        type="button"
                        onClick={() =>
                          updateHwState({
                            exposureMode: hwState.exposureMode === "manual" ? "continuous" : "manual",
                          })
                        }
                        className={`rounded border px-2.5 py-1 font-bold ${
                          hwState.exposureMode === "manual"
                            ? "border-[#00D1FF] bg-[#00D1FF] text-black"
                            : "border-[#2C3344] bg-[#1C212E] text-slate-200"
                        }`}
                      >
                        Exposure: {hwState.exposureMode === "manual" ? "MANUAL (ISO)" : "AUTO"}
                      </button>
                    )}

                    {hwCaps?.whiteBalanceMode && hwCaps.whiteBalanceMode.includes("manual") && (
                      <button
                        type="button"
                        onClick={() =>
                          updateHwState({
                            whiteBalanceMode:
                              hwState.whiteBalanceMode === "manual" ? "continuous" : "manual",
                          })
                        }
                        className={`rounded border px-2.5 py-1 font-bold ${
                          hwState.whiteBalanceMode === "manual"
                            ? "border-[#00D1FF] bg-[#00D1FF] text-black"
                            : "border-[#2C3344] bg-[#1C212E] text-slate-200"
                        }`}
                      >
                        WB Sensor: {hwState.whiteBalanceMode === "manual" ? "MANUAL (K)" : "AUTO"}
                      </button>
                    )}

                    {hwCaps?.focusMode && hwCaps.focusMode.includes("manual") && (
                      <button
                        type="button"
                        onClick={() =>
                          updateHwState({
                            focusMode: hwState.focusMode === "manual" ? "continuous" : "manual",
                          })
                        }
                        className={`rounded border px-2.5 py-1 font-bold ${
                          hwState.focusMode === "manual"
                            ? "border-[#00D1FF] bg-[#00D1FF] text-black"
                            : "border-[#2C3344] bg-[#1C212E] text-slate-200"
                        }`}
                      >
                        Fokus: {hwState.focusMode === "manual" ? "MF" : "AF"}
                      </button>
                    )}

                    {hwCaps?.focusMode && hwCaps.focusMode.includes("single-shot") && (
                      <button
                        type="button"
                        onClick={triggerSingleShotFocus}
                        className="inline-flex items-center gap-1 rounded border border-[#2C3344] bg-[#1C212E] px-2.5 py-1 font-bold text-slate-200 hover:bg-[#272E40]"
                      >
                        <Focus className="h-3.5 w-3.5 text-[#00D1FF]" /> Kunci Fokus
                      </button>
                    )}
                  </div>

                  {hwCaps?.zoom && (
                    <label className="grid gap-1 text-slate-200">
                      <span className="inline-flex items-center gap-1 font-bold">
                        <ZoomIn className="h-3.5 w-3.5 text-[#00D1FF]" />
                        Hardware Zoom: {hwState.zoom.toFixed(1)}× ({hwCaps.zoom.min ?? 1}×–{hwCaps.zoom.max ?? 1}×)
                      </span>
                      <input
                        type="range"
                        min={hwCaps.zoom.min ?? 1}
                        max={hwCaps.zoom.max ?? 1}
                        step={hwCaps.zoom.step && hwCaps.zoom.step > 0 ? hwCaps.zoom.step : 0.1}
                        value={hwState.zoom}
                        onChange={(e) => updateHwState({ zoom: Number(e.target.value) })}
                        className="w-full accent-[#00D1FF]"
                      />
                    </label>
                  )}

                  {hwCaps?.exposureCompensation && hwState.exposureMode !== "manual" && (
                    <label className="grid gap-1 text-slate-200">
                      <span className="font-bold">
                        Hardware EV Compensation: {hwState.exposureCompensation >= 0 ? `+${hwState.exposureCompensation}` : hwState.exposureCompensation}
                      </span>
                      <input
                        type="range"
                        min={hwCaps.exposureCompensation.min ?? -2}
                        max={hwCaps.exposureCompensation.max ?? 2}
                        step={hwCaps.exposureCompensation.step && hwCaps.exposureCompensation.step > 0 ? hwCaps.exposureCompensation.step : 0.25}
                        value={hwState.exposureCompensation}
                        onChange={(e) =>
                          updateHwState({ exposureCompensation: Number(e.target.value) })
                        }
                        className="w-full accent-[#00D1FF]"
                      />
                    </label>
                  )}

                  {hwCaps?.exposureTime && hwState.exposureMode === "manual" && (
                    <label className="grid gap-1 text-slate-200">
                      <span className="font-bold font-mono">
                        Hardware ExposureTime: {hwState.exposureTime ?? hwCaps.exposureTime.min}
                      </span>
                      <input
                        type="range"
                        min={hwCaps.exposureTime.min ?? 1}
                        max={hwCaps.exposureTime.max ?? 1000}
                        step={hwCaps.exposureTime.step && hwCaps.exposureTime.step > 0 ? hwCaps.exposureTime.step : 1}
                        value={hwState.exposureTime ?? hwCaps.exposureTime.min ?? 1}
                        onChange={(e) => updateHwState({ exposureTime: Number(e.target.value) })}
                        className="w-full accent-[#00D1FF]"
                      />
                    </label>
                  )}

                  {hwCaps?.focusDistance && hwState.focusMode === "manual" && (
                    <label className="grid gap-1 text-slate-200">
                      <span className="font-bold font-mono">
                        Jarak Fokus Manual: {hwState.focusDistance.toFixed(2)} m
                      </span>
                      <input
                        type="range"
                        min={hwCaps.focusDistance.min ?? 0}
                        max={hwCaps.focusDistance.max ?? 1}
                        step={hwCaps.focusDistance.step && hwCaps.focusDistance.step > 0 ? hwCaps.focusDistance.step : 0.05}
                        value={hwState.focusDistance}
                        onChange={(e) => updateHwState({ focusDistance: Number(e.target.value) })}
                        className="w-full accent-[#00D1FF]"
                      />
                    </label>
                  )}

                  {!hwCaps?.zoom && !hwCaps?.torch && !hwCaps?.iso && !hwCaps?.colorTemperature && (
                    <p className="text-[10px] text-slate-400">
                      Kamera terhubung dalam mode video standar (sensor ini tidak mengekspos kontrol zoom/torch/ISO hardware; simulasi parameter tetap aktif).
                    </p>
                  )}
                </div>
              )}

              {webcamError && <p className="text-xs text-amber-300">{webcamError}</p>}
            </div>

            {shots.length > 0 && (
              <div className="space-y-2 rounded border border-[#252A38] bg-[#151821] p-2.5 font-mono text-[11px] text-slate-300">
                {shots.map((s) => (
                  <div key={s.id} className="flex items-center justify-between gap-2.5 border-b border-white/10 pb-2 last:border-b-0 last:pb-0">
                    <div className="flex min-w-0 items-center gap-2.5">
                      {s.previewUrl && (
                        /* eslint-disable-next-line @next/next/no-img-element */
                        <img
                          src={s.previewUrl}
                          alt={s.summary}
                          className="h-11 w-16 shrink-0 rounded border border-white/20 object-cover"
                        />
                      )}
                      <span className="truncate">{s.summary}</span>
                    </div>
                    {s.previewUrl && s.filename && (
                      <a
                        href={s.previewUrl}
                        download={s.filename}
                        className="inline-flex shrink-0 items-center gap-1 rounded border border-cyan-500/40 bg-[#1C212E] px-2 py-1 text-[10px] font-bold text-cyan-200 hover:bg-cyan-500 hover:text-black"
                      >
                        <Download className="h-3 w-3" /> Unduh
                      </a>
                    )}
                  </div>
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
                  {(["none", "thirds", "golden", "cross"] as const).map((g) => (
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
