"use client";

import { useEffect, useRef, useState } from "react";
import {
  Cable,
  Monitor,
  MousePointer2,
  Network,
  RotateCcw,
  Router as RouterIcon,
  Send,
  Server,
  Terminal,
  Trash2,
  Wifi,
} from "lucide-react";
import type { NetworkLink, NetworkNode, NetworkTemplateConfig } from "@/lib/elearning-types";

type ToolMode = "select" | "cable" | "pdu" | "delete";

const CABLE_COLORS: Record<NetworkLink["cable"], string> = {
  straight: "#0284C7",
  crossover: "#EA580C",
  fiber: "#16A34A",
  serial: "#9333EA",
};

const DEVICE_LABELS: Record<NetworkNode["type"], string> = {
  router: "Router",
  switch: "Switch",
  pc: "PC",
  server: "Server",
  ap: "Access Point",
};

function parseIpv4(ip: string): number | null {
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

function sameSubnet(aIp: string, aMask: string, bIp: string, bMask: string): boolean {
  const a = parseIpv4(aIp);
  const ma = parseIpv4(aMask);
  const b = parseIpv4(bIp);
  const mb = parseIpv4(bMask);
  if (a === null || ma === null || b === null || mb === null) return false;
  return ma !== 0 && ma === mb && (a & ma) === (b & mb);
}

function findPath(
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

  const visited = new Set<string>([fromId]);
  const parent = new Map<string, string>();
  const queue = [fromId];
  let reached = false;
  while (queue.length > 0) {
    const cur = queue.shift()!;
    if (cur === toId) {
      reached = true;
      break;
    }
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
  const passesRouter = path.some((id) => nodes.find((n) => n.id === id)?.type === "router");
  if (sameSubnet(src.ip, src.mask, dst.ip, dst.mask)) {
    return { ok: true, path, reason: "Reply from target (same subnet, 1ms)." };
  }
  if (passesRouter && parseIpv4(src.gateway) !== null && parseIpv4(dst.gateway) !== null) {
    return { ok: true, path, reason: "Reply from target (routed via gateway, 3ms)." };
  }
  return { ok: false, path, reason: "Request timed out (subnet berbeda tanpa gateway/router)." };
}

function DeviceGlyph({ type }: { type: NetworkNode["type"] }) {
  if (type === "router") return <RouterIcon className="h-5 w-5" />;
  if (type === "switch") return <Network className="h-5 w-5" />;
  if (type === "server") return <Server className="h-5 w-5" />;
  if (type === "ap") return <Wifi className="h-5 w-5" />;
  return <Monitor className="h-5 w-5" />;
}

function nextFreeId(prefix: string, usedIds: string[]): string {
  let n = usedIds.length + 1;
  while (usedIds.includes(`${prefix}-${n}`)) n += 1;
  return `${prefix}-${n}`;
}

export default function NetworkPacketLab({
  template,
  initialPayload,
  onChange,
}: {
  template: NetworkTemplateConfig;
  initialPayload?: Record<string, unknown>;
  onChange: (payload: Record<string, unknown>) => void;
}) {
  const [nodes, setNodes] = useState<NetworkNode[]>(() =>
    (Array.isArray(initialPayload?.nodes)
      ? (initialPayload.nodes as NetworkNode[])
      : template.initial_nodes) || [],
  );
  const [links, setLinks] = useState<NetworkLink[]>(() =>
    (Array.isArray(initialPayload?.links)
      ? (initialPayload.links as NetworkLink[])
      : template.initial_links) || [],
  );
  const [tool, setTool] = useState<ToolMode>("select");
  const [cableType, setCableType] = useState<NetworkLink["cable"]>(
    template.allowed_cables?.[0] || "straight",
  );
  const [selectedId, setSelectedId] = useState<string | null>(() => nodes[0]?.id || null);
  const [pendingSourceId, setPendingSourceId] = useState<string | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [cliInput, setCliInput] = useState("");
  const [cliHistory, setCliHistory] = useState<string[]>([
    "RisTI Packet Simulator v1.0 — ketik 'help' untuk daftar perintah.",
  ]);
  const [pduAnim, setPduAnim] = useState<{ path: string[]; step: number; ok: boolean; note: string } | null>(null);
  const canvasRef = useRef<HTMLDivElement | null>(null);

  const allowedDevices = template.allowed_devices || ["router", "switch", "pc", "server", "ap"];
  const allowedCables = template.allowed_cables || ["straight", "crossover", "fiber", "serial"];
  const selectedNode = nodes.find((n) => n.id === selectedId) || null;

  function emit(nextNodes: NetworkNode[], nextLinks: NetworkLink[]) {
    setNodes(nextNodes);
    setLinks(nextLinks);
    onChange({ nodes: nextNodes, links: nextLinks });
  }

  useEffect(() => {
    if (!pduAnim) return;
    if (pduAnim.step >= pduAnim.path.length - 1) return;
    const timer = setTimeout(() => {
      setPduAnim((cur) => (cur ? { ...cur, step: cur.step + 1 } : null));
    }, 450);
    return () => clearTimeout(timer);
  }, [pduAnim]);

  function handleCanvasPointerMove(event: React.PointerEvent<HTMLDivElement>) {
    if (!draggingId || !canvasRef.current) return;
    const rect = canvasRef.current.getBoundingClientRect();
    const x = Math.max(44, Math.min(rect.width - 44, Math.round(event.clientX - rect.left)));
    const y = Math.max(44, Math.min(rect.height - 44, Math.round(event.clientY - rect.top)));
    const nextNodes = nodes.map((n) => (n.id === draggingId ? { ...n, x, y } : n));
    emit(nextNodes, links);
  }

  function handleNodeClick(node: NetworkNode) {
    if (tool === "delete") {
      const nextNodes = nodes.filter((n) => n.id !== node.id);
      const nextLinks = links.filter((l) => l.from !== node.id && l.to !== node.id);
      if (selectedId === node.id) setSelectedId(nextNodes[0]?.id || null);
      emit(nextNodes, nextLinks);
      return;
    }

    if (tool === "cable") {
      if (!pendingSourceId) {
        setPendingSourceId(node.id);
        return;
      }
      if (pendingSourceId === node.id) {
        setPendingSourceId(null);
        return;
      }
      const exists = links.some(
        (l) =>
          (l.from === pendingSourceId && l.to === node.id) ||
          (l.from === node.id && l.to === pendingSourceId),
      );
      if (!exists) {
        emit(nodes, [...links, { from: pendingSourceId, to: node.id, cable: cableType }]);
      }
      setPendingSourceId(null);
      return;
    }

    if (tool === "pdu") {
      if (!pendingSourceId) {
        setPendingSourceId(node.id);
        return;
      }
      if (pendingSourceId === node.id) {
        setPendingSourceId(null);
        return;
      }
      const res = findPath(pendingSourceId, node.id, nodes, links);
      setPduAnim({ path: res.path, step: 0, ok: res.ok, note: res.reason });
      const srcLabel = nodes.find((n) => n.id === pendingSourceId)?.label || pendingSourceId;
      setCliHistory((prev) => [...prev, `[PDU ${srcLabel} -> ${node.label}] ${res.reason}`]);
      setPendingSourceId(null);
      return;
    }

    setSelectedId(node.id);
  }

  function addDevice(type: NetworkNode["type"]) {
    const idx = nodes.filter((n) => n.type === type).length + 1;
    const prefix = type === "router" ? "R" : type === "switch" ? "SW" : type === "server" ? "SRV" : type === "ap" ? "AP" : "PC";
    const id = nextFreeId(type, nodes.map((n) => n.id));
    const newNode: NetworkNode = {
      id,
      type,
      label: `${prefix}-0${idx}`,
      x: 120 + ((nodes.length * 64) % 420),
      y: 120 + ((nodes.length * 48) % 240),
      ip: "",
      mask: "255.255.255.0",
      gateway: "",
      vlan: 1,
    };
    const nextNodes = [...nodes, newNode];
    setSelectedId(id);
    setTool("select");
    emit(nextNodes, links);
  }

  function updateSelected(patch: Partial<NetworkNode>) {
    if (!selectedNode) return;
    emit(
      nodes.map((n) => (n.id === selectedNode.id ? { ...n, ...patch } : n)),
      links,
    );
  }

  function runCliCommand(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const raw = cliInput.trim();
    if (!raw) return;
    const prompt = `${selectedNode?.label || "Lab"}> ${raw}`;
    const parts = raw.split(/\s+/);
    const cmd = parts[0].toLowerCase();
    const out: string[] = [prompt];

    if (cmd === "clear") {
      setCliHistory([]);
      setCliInput("");
      return;
    } else if (cmd === "help") {
      out.push("Perintah: ipconfig | show ip | ping <ip/label> | traceroute <ip/label> | clear");
    } else if (cmd === "ipconfig") {
      if (!selectedNode) {
        out.push("Pilih satu perangkat pada kanvas terlebih dahulu.");
      } else {
        out.push(`Host: ${selectedNode.label} (${DEVICE_LABELS[selectedNode.type]})`);
        out.push(`  IPv4 Address : ${selectedNode.ip || "(belum diatur)"}`);
        out.push(`  Subnet Mask  : ${selectedNode.mask || "-"}`);
        out.push(`  Gateway      : ${selectedNode.gateway || "-"}`);
        out.push(`  VLAN         : ${selectedNode.vlan ?? 1}`);
      }
    } else if (cmd === "show" && parts[1]?.toLowerCase() === "ip") {
      for (const n of nodes) {
        out.push(`${n.label.padEnd(14)} ${(n.ip || "-").padEnd(16)} mask=${n.mask || "-"} gw=${n.gateway || "-"}`);
      }
    } else if (cmd === "ping" || cmd === "traceroute") {
      const targetArg = (parts[1] || "").toLowerCase();
      if (!selectedNode) {
        out.push("Pilih perangkat asal pada kanvas.");
      } else {
        const target = nodes.find(
          (n) => n.ip.toLowerCase() === targetArg || n.label.toLowerCase() === targetArg,
        );
        if (!target) {
          out.push(`Host '${parts[1] || ""}' tidak ditemukan di topologi.`);
        } else {
          const res = findPath(selectedNode.id, target.id, nodes, links);
          if (cmd === "traceroute" && res.path.length > 0) {
            const hops = res.path.map((id, i) => `${i + 1}. ${nodes.find((n) => n.id === id)?.label || id}`).join(" -> ");
            out.push(`Route: ${hops}`);
          }
          out.push(res.reason);
          setPduAnim({ path: res.path, step: 0, ok: res.ok, note: res.reason });
        }
      }
    } else {
      out.push(`Perintah tidak dikenal: '${cmd}'. Ketik 'help'.`);
    }

    setCliHistory((prev) => [...prev.slice(-24), ...out]);
    setCliInput("");
  }

  const activePduNode = pduAnim?.path[pduAnim.step]
    ? nodes.find((n) => n.id === pduAnim.path[pduAnim.step])
    : null;

  return (
    <div className="overflow-hidden rounded-md border border-[#1E3A5F] bg-[#E2E8F0] text-[#0F172A] shadow-lg">
      {/* Packet Tracer Style Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 bg-[#0B3A63] px-4 py-2.5 text-white">
        <div className="flex items-center gap-2.5">
          <Network className="h-5 w-5 text-[#38BDF8]" />
          <div>
            <p className="text-xs font-bold tracking-wide uppercase">IT Network · Cisco Packet Tracer Lab</p>
            <p className="text-[11px] text-sky-200">Seret node, hubungkan kabel, atur IP, dan uji ping lewat PDU atau CLI.</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => { setTool("select"); setPendingSourceId(null); }}
            className={`inline-flex items-center gap-1 rounded px-2.5 py-1 text-xs font-semibold ${tool === "select" ? "bg-[#38BDF8] text-[#082F49]" : "bg-[#155286] hover:bg-[#1E66A3]"}`}
          >
            <MousePointer2 className="h-3.5 w-3.5" /> Select
          </button>
          <button
            type="button"
            onClick={() => { setTool("cable"); setPendingSourceId(null); }}
            className={`inline-flex items-center gap-1 rounded px-2.5 py-1 text-xs font-semibold ${tool === "cable" ? "bg-[#38BDF8] text-[#082F49]" : "bg-[#155286] hover:bg-[#1E66A3]"}`}
          >
            <Cable className="h-3.5 w-3.5" /> Cable
          </button>
          <button
            type="button"
            onClick={() => { setTool("pdu"); setPendingSourceId(null); }}
            className={`inline-flex items-center gap-1 rounded px-2.5 py-1 text-xs font-semibold ${tool === "pdu" ? "bg-[#FACC15] text-black" : "bg-[#155286] hover:bg-[#1E66A3]"}`}
          >
            <Send className="h-3.5 w-3.5" /> Ping PDU
          </button>
          <button
            type="button"
            onClick={() => { setTool("delete"); setPendingSourceId(null); }}
            className={`inline-flex items-center gap-1 rounded px-2.5 py-1 text-xs font-semibold ${tool === "delete" ? "bg-[#EF4444] text-white" : "bg-[#155286] hover:bg-[#1E66A3]"}`}
          >
            <Trash2 className="h-3.5 w-3.5" /> Hapus
          </button>
          <button
            type="button"
            onClick={() => {
              emit(template.initial_nodes || [], template.initial_links || []);
              setPduAnim(null);
            }}
            className="inline-flex items-center gap-1 rounded bg-[#1E293B] px-2.5 py-1 text-xs font-semibold hover:bg-black"
          >
            <RotateCcw className="h-3.5 w-3.5" /> Reset
          </button>
        </div>
      </div>

      {/* Subbar: Cable type + Objectives */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-300 bg-[#F8FAFC] px-4 py-2 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-bold text-slate-600">Jenis Kabel:</span>
          {allowedCables.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => { setCableType(c); setTool("cable"); }}
              className={`rounded border px-2 py-0.5 font-semibold capitalize ${cableType === c ? "border-slate-900 bg-slate-900 text-white" : "border-slate-300 bg-white text-slate-700"}`}
            >
              <span className="mr-1.5 inline-block h-2 w-2 rounded-full" style={{ backgroundColor: CABLE_COLORS[c] }} />
              {c}
            </button>
          ))}
          {pendingSourceId && (
            <span className="rounded bg-amber-100 px-2 py-0.5 font-bold text-amber-900">
              Pilih perangkat tujuan ({tool === "cable" ? "sambung kabel" : "kirim PDU"})…
            </span>
          )}
        </div>
        {pduAnim && (
          <span className={`rounded px-2.5 py-0.5 font-bold ${pduAnim.ok ? "bg-emerald-100 text-emerald-800" : "bg-rose-100 text-rose-800"}`}>
            {pduAnim.note}
          </span>
        )}
      </div>

      {Array.isArray(template.objectives) && template.objectives.length > 0 && (
        <div className="border-b border-slate-300 bg-[#EFF6FF] px-4 py-2 text-xs">
          <span className="font-bold text-[#0F4C81]">Target Konfigurasi Admin: </span>
          <span className="text-slate-700">
            {template.objectives.map((o, i) => `${i + 1}) ${o.label}`).join(" · ")}
          </span>
        </div>
      )}

      {/* Main Workspace */}
      <div className="grid lg:grid-cols-[1fr_340px]">
        <div className="flex flex-col">
          {/* Technical Grid Canvas */}
          <div
            ref={canvasRef}
            onPointerMove={handleCanvasPointerMove}
            onPointerUp={() => setDraggingId(null)}
            onPointerLeave={() => setDraggingId(null)}
            className="relative h-[430px] w-full select-none overflow-hidden bg-[#F8FAFC]"
            style={{
              backgroundImage:
                "linear-gradient(to right, rgba(148,163,184,0.2) 1px, transparent 1px), linear-gradient(to bottom, rgba(148,163,184,0.2) 1px, transparent 1px)",
              backgroundSize: "24px 24px",
            }}
          >
            <svg className="pointer-events-none absolute inset-0 h-full w-full">
              {links.map((l, idx) => {
                const a = nodes.find((n) => n.id === l.from);
                const b = nodes.find((n) => n.id === l.to);
                if (!a || !b) return null;
                const mx = (a.x + b.x) / 2;
                const my = (a.y + b.y) / 2;
                return (
                  <g key={`${l.from}-${l.to}-${idx}`}>
                    <line
                      x1={a.x}
                      y1={a.y}
                      x2={b.x}
                      y2={b.y}
                      stroke={CABLE_COLORS[l.cable]}
                      strokeWidth={2.5}
                      strokeDasharray={l.cable === "crossover" ? "6 4" : undefined}
                    />
                    <rect x={mx - 22} y={my - 9} width={44} height={16} rx={3} fill="#FFFFFF" stroke="#CBD5E1" />
                    <text x={mx} y={my + 2} textAnchor="middle" fontSize="9" fill="#334155" fontWeight="bold">
                      {l.cable}
                    </text>
                  </g>
                );
              })}
            </svg>

            {nodes.map((node) => {
              const isSelected = node.id === selectedId;
              const isSource = node.id === pendingSourceId;
              return (
                <div
                  key={node.id}
                  onPointerDown={() => {
                    if (tool === "select") setDraggingId(node.id);
                  }}
                  onClick={() => handleNodeClick(node)}
                  style={{ left: node.x, top: node.y }}
                  className={`absolute -translate-x-1/2 -translate-y-1/2 cursor-pointer rounded-md border-2 bg-white px-2.5 py-2 text-center shadow transition ${
                    isSource
                      ? "border-amber-500 ring-2 ring-amber-300"
                      : isSelected
                        ? "border-[#0284C7] ring-2 ring-sky-200"
                        : "border-slate-400 hover:border-slate-700"
                  }`}
                >
                  <div className="mx-auto flex h-8 w-8 items-center justify-center rounded bg-[#0F4C81] text-white">
                    <DeviceGlyph type={node.type} />
                  </div>
                  <p className="mt-1 text-[11px] font-extrabold leading-tight">{node.label}</p>
                  <p className="font-mono text-[10px] text-slate-500">{node.ip || "no ip"}</p>
                </div>
              );
            })}

            {activePduNode && (
              <div
                style={{ left: activePduNode.x, top: activePduNode.y - 34 }}
                className={`pointer-events-none absolute -translate-x-1/2 rounded px-2 py-0.5 text-[10px] font-extrabold text-white shadow ${
                  pduAnim?.ok ? "bg-emerald-600" : "bg-rose-600"
                }`}
              >
                PDU
              </div>
            )}
          </div>

          {/* Bottom Device Dock */}
          <div className="flex flex-wrap items-center gap-2 border-t border-slate-300 bg-[#E2E8F0] px-4 py-2.5">
            <span className="text-xs font-bold text-slate-700">Tambah Perangkat:</span>
            {allowedDevices.map((dev) => (
              <button
                key={dev}
                type="button"
                onClick={() => addDevice(dev)}
                className="inline-flex items-center gap-1.5 rounded border border-slate-400 bg-white px-2.5 py-1 text-xs font-bold shadow-sm hover:border-[#0B3A63] hover:bg-sky-50"
              >
                <DeviceGlyph type={dev} />
                {DEVICE_LABELS[dev]}
              </button>
            ))}
          </div>
        </div>

        {/* Right Inspector + CLI Terminal */}
        <div className="flex flex-col border-t border-slate-300 bg-white lg:border-t-0 lg:border-l">
          <div className="border-b border-slate-200 p-4">
            <h3 className="text-xs font-extrabold tracking-wider text-[#0B3A63] uppercase">
              Inspector Perangkat
            </h3>
            {selectedNode ? (
              <div className="mt-3 grid gap-2.5 text-xs">
                <label className="grid gap-1 font-semibold">
                  Nama / Label
                  <input
                    value={selectedNode.label}
                    onChange={(e) => updateSelected({ label: e.target.value })}
                    className="rounded border border-slate-300 px-2.5 py-1.5 font-mono"
                  />
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <label className="grid gap-1 font-semibold">
                    IP Address
                    <input
                      value={selectedNode.ip}
                      placeholder="192.168.10.20"
                      onChange={(e) => updateSelected({ ip: e.target.value })}
                      className="rounded border border-slate-300 px-2 py-1.5 font-mono"
                    />
                  </label>
                  <label className="grid gap-1 font-semibold">
                    Subnet Mask
                    <input
                      value={selectedNode.mask}
                      placeholder="255.255.255.0"
                      onChange={(e) => updateSelected({ mask: e.target.value })}
                      className="rounded border border-slate-300 px-2 py-1.5 font-mono"
                    />
                  </label>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <label className="grid gap-1 font-semibold">
                    Gateway
                    <input
                      value={selectedNode.gateway}
                      placeholder="192.168.10.1"
                      onChange={(e) => updateSelected({ gateway: e.target.value })}
                      className="rounded border border-slate-300 px-2 py-1.5 font-mono"
                    />
                  </label>
                  <label className="grid gap-1 font-semibold">
                    VLAN ID
                    <input
                      type="number"
                      min={1}
                      max={4094}
                      value={selectedNode.vlan ?? 1}
                      onChange={(e) => updateSelected({ vlan: Number(e.target.value) || 1 })}
                      className="rounded border border-slate-300 px-2 py-1.5 font-mono"
                    />
                  </label>
                </div>
              </div>
            ) : (
              <p className="mt-2 text-xs text-slate-500">Klik perangkat di kanvas untuk mengubah IP.</p>
            )}
          </div>

          <div className="flex flex-1 flex-col bg-[#0B1120] p-3 text-[#E2E8F0]">
            <div className="flex items-center gap-1.5 border-b border-slate-800 pb-2 text-[11px] font-bold text-emerald-400 uppercase">
              <Terminal className="h-3.5 w-3.5" /> CLI Terminal ({selectedNode?.label || "No Host"})
            </div>
            <div className="mt-2 h-40 overflow-auto font-mono text-[11px] leading-relaxed text-emerald-300">
              {cliHistory.map((line, i) => (
                <div key={i}>{line}</div>
              ))}
            </div>
            <form onSubmit={runCliCommand} className="mt-2 flex gap-1.5">
              <input
                value={cliInput}
                onChange={(e) => setCliInput(e.target.value)}
                placeholder="ping 192.168.10.10"
                className="flex-1 rounded border border-slate-700 bg-[#111827] px-2.5 py-1.5 font-mono text-xs text-white"
              />
              <button
                type="submit"
                className="rounded bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-500"
              >
                Run
              </button>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
}
