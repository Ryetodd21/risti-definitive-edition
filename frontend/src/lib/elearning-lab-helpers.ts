import type {
  CameraSettings,
  CinemaClip,
  CinemaTemplateConfig,
  DesignTemplateConfig,
  LabType,
  NetworkLink,
  NetworkNode,
  NetworkTemplateConfig,
  ProgrammingTemplateConfig,
} from "./elearning-types";

export type ProgrammingTrackKey = "html" | "css" | "js";

export function parseIpv4(ip: string): number | null {
  const parts = ip.trim().split(".");
  if (parts.length !== 4) return null;
  let acc = 0;
  for (const part of parts) {
    if (!/^\d+$/.test(part)) return null;
    const n = Number(part);
    if (n < 0 || n > 255) return null;
    acc = ((acc << 8) | n) >>> 0;
  }
  return acc;
}

export function sameSubnet(aIp: string, aMask: string, bIp: string, bMask: string): boolean {
  const a = parseIpv4(aIp);
  const ma = parseIpv4(aMask);
  const b = parseIpv4(bIp);
  const mb = parseIpv4(bMask);
  if (a === null || ma === null || b === null || mb === null) return false;
  return ma !== 0 && ma === mb && (a & ma) === (b & mb);
}

export function findPath(
  fromId: string,
  toId: string,
  nodes: NetworkNode[],
  links: NetworkLink[],
): { ok: boolean; path: string[]; reason: string } {
  const src = nodes.find((n) => n.id === fromId);
  const dst = nodes.find((n) => n.id === toId);
  if (!src || !dst) return { ok: false, path: [], reason: "Perangkat asal/tujuan tidak ditemukan." };
  if (parseIpv4(src.ip) === null || parseIpv4(dst.ip) === null) {
    return { ok: false, path: [], reason: "IPv4 perangkat asal atau tujuan belum diisi valid." };
  }

  const adj = new Map<string, string[]>();
  for (const link of links) {
    adj.set(link.from, [...(adj.get(link.from) || []), link.to]);
    adj.set(link.to, [...(adj.get(link.to) || []), link.from]);
  }
  const byId = new Map(nodes.map((n) => [n.id, n]));

  const visited = new Set<string>([fromId]);
  const parent = new Map<string, string>();
  const queue = [fromId];
  let reached = false;
  let hasRouter = false;
  while (queue.length > 0) {
    const cur = queue.shift()!;
    if (cur === toId) reached = true;
    if (byId.get(cur)?.type === "router") hasRouter = true;
    for (const nxt of adj.get(cur) || []) {
      if (!visited.has(nxt)) {
        visited.add(nxt);
        parent.set(nxt, cur);
        queue.push(nxt);
      }
    }
  }
  if (!reached) {
    return { ok: false, path: [], reason: "Destination host unreachable (kabel belum terhubung)." };
  }

  const path: string[] = [];
  let trace: string | undefined = toId;
  while (trace) {
    path.unshift(trace);
    trace = parent.get(trace);
  }
  if (sameSubnet(src.ip, src.mask, dst.ip, dst.mask)) {
    return { ok: true, path, reason: "Reply from target (same subnet, 1ms)." };
  }
  if (hasRouter && parseIpv4(src.gateway) !== null && parseIpv4(dst.gateway) !== null) {
    return { ok: true, path, reason: "Reply from target (routed via gateway, 3ms)." };
  }
  return { ok: false, path, reason: "Request timed out (subnet berbeda tanpa gateway/router)." };
}

const SHUTTER_MAP: Record<string, number> = {
  "1/30": 1 / 30,
  "1/50": 1 / 50,
  "1/60": 1 / 60,
  "1/100": 1 / 100,
  "1/125": 1 / 125,
  "1/250": 1 / 250,
  "1/500": 1 / 500,
};

export function computeExposureEv(cam: CameraSettings): number {
  const shutterSec = SHUTTER_MAP[cam.shutter] || 1 / 60;
  const ev = Math.log2((cam.aperture * cam.aperture) / shutterSec) - Math.log2(cam.iso / 100);
  return Number((9.5 - ev).toFixed(2));
}

export function recalcVideoStarts(list: CinemaClip[]): CinemaClip[] {
  let cursor = 0;
  return list.map((c) => {
    if (c.track !== "video") return c;
    const updated = { ...c, start: cursor };
    cursor += Math.max(1, c.duration);
    return updated;
  });
}

export function defaultCameraSettings(tpl: CinemaTemplateConfig): CameraSettings {
  return {
    iso: tpl.camera_defaults?.iso ?? 400,
    shutter: tpl.camera_defaults?.shutter ?? "1/60",
    aperture: tpl.camera_defaults?.aperture ?? 2.8,
    kelvin: tpl.camera_defaults?.kelvin ?? 5600,
    focal_mm: tpl.camera_defaults?.focal_mm ?? 50,
    grid: tpl.camera_defaults?.grid ?? "thirds",
  };
}

export function defaultProgrammingFiles(tpl: ProgrammingTemplateConfig): Record<ProgrammingTrackKey, string> {
  return {
    html: tpl.starter_files?.html ?? "<h1>Halo RisTI</h1>",
    css: tpl.starter_files?.css ?? "",
    js: tpl.starter_files?.js ?? "",
  };
}

export function buildSrcDoc(
  files: Record<ProgrammingTrackKey, string>,
  useBootstrap: boolean,
  channelId: string,
): string {
  const bootstrapTag = useBootstrap
    ? `<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/bootstrap@5.3.3/dist/css/bootstrap.min.css" />`
    : "";
  const bridgeScript = `
<script>
(function(){
  const cid = ${JSON.stringify(channelId)};
  const send = (level, args) => {
    try {
      parent.postMessage({ __ristiTryit: cid, level, text: args.map(a => typeof a === 'object' ? JSON.stringify(a) : String(a)).join(' ') }, '*');
    } catch (_) {}
  };
  const origLog = console.log;
  const origErr = console.error;
  console.log = function(...a){ send('log', a); origLog.apply(console, a); };
  console.error = function(...a){ send('error', a); origErr.apply(console, a); };
  window.addEventListener('error', (e) => send('error', [e.message]));
})();
</script>`;
  const safeHtml = files.html || "";
  const safeCss = (files.css || "").replace(/<\/style(?=[>\s/])/gi, "<\\/style");
  const safeJs = (files.js || "").replace(/<\/script(?=[>\s/])/gi, "<\\/script");
  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  ${bootstrapTag}
  <style>${safeCss}</style>
</head>
<body>
  ${safeHtml}
  ${bridgeScript}
  <script>${safeJs}</script>
</body>
</html>`;
}

function isAllowedHost(hostname: string, root: string): boolean {
  const h = hostname.toLowerCase();
  return h === root || h.endsWith(`.${root}`);
}

export function toDesignEmbedUrl(tool: "figma" | "canva", rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== "https:") return null;
    if (tool === "figma" && isAllowedHost(parsed.hostname, "figma.com")) {
      return `https://www.figma.com/embed?embed_host=risti&url=${encodeURIComponent(parsed.toString())}`;
    }
    if (tool === "canva" && isAllowedHost(parsed.hostname, "canva.com")) {
      if (!parsed.searchParams.has("embed")) {
        parsed.search = parsed.search ? `${parsed.search}&embed` : "?embed";
      }
      return parsed.toString();
    }
  } catch {
    return null;
  }
  return null;
}

export function buildDefaultLabPayload(
  labType: LabType,
  templateConfig: Record<string, unknown>,
): Record<string, unknown> {
  if (labType === "network") {
    const t = templateConfig as NetworkTemplateConfig;
    return {
      nodes: Array.isArray(t.initial_nodes) ? t.initial_nodes : [],
      links: Array.isArray(t.initial_links) ? t.initial_links : [],
    };
  }
  if (labType === "cinema") {
    const t = templateConfig as CinemaTemplateConfig;
    return {
      camera: defaultCameraSettings(t),
      timeline_clips: Array.isArray(t.starter_clips) ? t.starter_clips : [],
    };
  }
  if (labType === "programming") {
    const t = templateConfig as ProgrammingTemplateConfig;
    return {
      files: defaultProgrammingFiles(t),
      use_bootstrap: t.include_bootstrap_css ?? true,
    };
  }
  const t = templateConfig as DesignTemplateConfig;
  return {
    wireframe: {
      canvas_width: t.wireframe_template?.canvas_width || 420,
      canvas_height: t.wireframe_template?.canvas_height || 540,
      blocks: Array.isArray(t.wireframe_template?.blocks) ? t.wireframe_template.blocks : [],
    },
  };
}

export interface CapabilityRange {
  min?: number;
  max?: number;
  step?: number;
}

export interface ExtendedCameraCapabilities {
  facingMode?: string[];
  zoom?: CapabilityRange;
  torch?: boolean;
  exposureMode?: string[];
  exposureCompensation?: CapabilityRange;
  exposureTime?: CapabilityRange;
  iso?: CapabilityRange;
  whiteBalanceMode?: string[];
  colorTemperature?: CapabilityRange;
  focusMode?: string[];
  focusDistance?: CapabilityRange;
  width?: CapabilityRange;
  height?: CapabilityRange;
  frameRate?: CapabilityRange;
}

export interface ExtendedCameraSettings {
  deviceId?: string;
  facingMode?: string;
  width?: number;
  height?: number;
  frameRate?: number;
  zoom?: number;
  torch?: boolean;
  exposureMode?: string;
  exposureCompensation?: number;
  exposureTime?: number;
  iso?: number;
  whiteBalanceMode?: string;
  colorTemperature?: number;
  focusMode?: string;
  focusDistance?: number;
}

export type CameraResolutionPreset = "hd" | "fhd" | "uhd";

export interface CameraHardwareControlState {
  facingMode: "environment" | "user";
  resolution: CameraResolutionPreset;
  zoom: number;
  torch: boolean;
  exposureMode: "continuous" | "manual";
  exposureCompensation: number;
  exposureTime?: number;
  whiteBalanceMode: "continuous" | "manual";
  focusMode: "continuous" | "manual";
  focusDistance: number;
  mirrorFront: boolean;
}

export function clampToRange(value: number, range?: CapabilityRange): number {
  let next = value;
  if (typeof range?.min === "number" && Number.isFinite(range.min)) {
    next = Math.max(range.min, next);
  }
  if (typeof range?.max === "number" && Number.isFinite(range.max)) {
    next = Math.min(range.max, next);
  }
  if (typeof range?.step === "number" && Number.isFinite(range.step) && range.step > 0 && typeof range.min === "number") {
    const snapped = range.min + Math.round((next - range.min) / range.step) * range.step;
    next = Number(snapped.toFixed(4));
    if (typeof range.max === "number") next = Math.min(range.max, next);
  }
  return next;
}

export function buildGetUserMediaConstraints(opts: {
  deviceId?: string;
  facingMode: "environment" | "user";
  resolution: CameraResolutionPreset;
}): MediaStreamConstraints {
  const dims =
    opts.resolution === "uhd"
      ? { width: { ideal: 3840 }, height: { ideal: 2160 } }
      : opts.resolution === "fhd"
        ? { width: { ideal: 1920 }, height: { ideal: 1080 } }
        : { width: { ideal: 1280 }, height: { ideal: 720 } };

  const video: MediaTrackConstraints = {
    ...dims,
    frameRate: { ideal: 30, max: 60 },
  };
  if (opts.deviceId && opts.deviceId.trim()) {
    video.deviceId = { exact: opts.deviceId.trim() };
  } else {
    video.facingMode = { ideal: opts.facingMode };
  }
  return { video, audio: false };
}

export function buildTrackConstraintSet(
  caps: ExtendedCameraCapabilities,
  camera: CameraSettings,
  hw: CameraHardwareControlState,
): Record<string, unknown> {
  const set: Record<string, unknown> = {};
  if (caps.zoom) {
    set.zoom = clampToRange(hw.zoom, caps.zoom);
  }
  if (caps.torch === true) {
    set.torch = hw.torch;
  }
  if (caps.whiteBalanceMode && caps.whiteBalanceMode.length > 0) {
    if (hw.whiteBalanceMode === "manual" && caps.whiteBalanceMode.includes("manual")) {
      set.whiteBalanceMode = "manual";
      if (caps.colorTemperature) {
        set.colorTemperature = clampToRange(camera.kelvin, caps.colorTemperature);
      }
    } else if (caps.whiteBalanceMode.includes("continuous")) {
      set.whiteBalanceMode = "continuous";
    }
  }
  if (caps.exposureMode && caps.exposureMode.length > 0) {
    if (hw.exposureMode === "manual" && caps.exposureMode.includes("manual")) {
      set.exposureMode = "manual";
      if (caps.iso) {
        set.iso = clampToRange(camera.iso, caps.iso);
      }
      if (caps.exposureTime && typeof hw.exposureTime === "number") {
        set.exposureTime = clampToRange(hw.exposureTime, caps.exposureTime);
      }
    } else if (caps.exposureMode.includes("continuous")) {
      set.exposureMode = "continuous";
      if (caps.exposureCompensation) {
        set.exposureCompensation = clampToRange(hw.exposureCompensation, caps.exposureCompensation);
      }
    }
  } else if (caps.exposureCompensation) {
    set.exposureCompensation = clampToRange(hw.exposureCompensation, caps.exposureCompensation);
  }

  if (caps.focusMode && caps.focusMode.length > 0) {
    if (hw.focusMode === "manual" && caps.focusMode.includes("manual")) {
      set.focusMode = "manual";
      if (caps.focusDistance) {
        set.focusDistance = clampToRange(hw.focusDistance, caps.focusDistance);
      }
    } else if (caps.focusMode.includes("continuous")) {
      set.focusMode = "continuous";
    } else if (caps.focusMode.includes("single-shot")) {
      set.focusMode = "single-shot";
    }
  }
  return set;
}
