import assert from "node:assert/strict";
import test from "node:test";
import React from "react";
import { renderToString } from "react-dom/server";
import {
  adminListEnrollments,
  adminListProofs,
  adminListSertifikat,
  adminListSubmissions,
  ElearningApiError,
  fetchAuthorizedBlob,
  getLearnerMateri,
  getLearnerMe,
  listLearnerMateri,
  loadElearningSession,
  logoutElearning,
  saveElearningSession,
  useElearningSession,
} from "./elearning-api";
import { proxyApiRequest } from "../app/api/[...path]/route";
import {
  buildDefaultLabPayload,
  buildGetUserMediaConstraints,
  buildSrcDoc,
  buildTrackConstraintSet,
  clampToRange,
  computeExposureEv,
  findPath,
  parseIpv4,
  recalcVideoStarts,
  sameSubnet,
  toDesignEmbedUrl,
} from "./elearning-lab-helpers";

function SessionProbe() {
  const s = useElearningSession();
  return React.createElement("span", null, s ? s.user.email : "anon");
}

test("loadElearningSession and useElearningSession handle SSR and cached client storage", () => {
  assert.equal(loadElearningSession(), null);
  assert.equal(renderToString(React.createElement(SessionProbe)), "<span>anon</span>");

  const store = new Map<string, string>();
  const target = new EventTarget();
  let notified = 0;
  target.addEventListener("risti-elearning-session", () => {
    notified += 1;
  });

  const prevWindow = (globalThis as { window?: unknown }).window;
  (globalThis as { window?: unknown }).window = {
    sessionStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
    },
    addEventListener: target.addEventListener.bind(target),
    removeEventListener: target.removeEventListener.bind(target),
    dispatchEvent: target.dispatchEvent.bind(target),
  };

  try {
    const sample = {
      token: "rt_test_123",
      expires_at: 2_000_000_000,
      user: { id: 1, name: "Siswa", email: "siswa@risti.local", role: "anggota", active: true },
    };
    saveElearningSession(sample);
    assert.equal(notified, 1);

    const first = loadElearningSession();
    const second = loadElearningSession();
    assert.equal(first?.token, "rt_test_123");
    assert.equal(first, second, "cached snapshot must keep referential identity");

    store.set("risti_elearning_session", "{broken-json");
    assert.equal(loadElearningSession(), null);

    saveElearningSession(null);
    assert.equal(notified, 2);
    assert.equal(loadElearningSession(), null);
  } finally {
    if (prevWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = prevWindow;
    }
  }
});

test("adminListProofs/Submissions pagination queries, fetchAuthorizedBlob, and 401 errors", async () => {
  const calls: Array<{ url: string; auth: string | null }> = [];
  const prevFetch = globalThis.fetch;

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input.toString();
    const hdrs = new Headers(init?.headers);
    calls.push({ url, auth: hdrs.get("authorization") });
    if (url.startsWith("/api/elearning/sertifikat/unduh")) {
      return new Response(new Uint8Array([0x25, 0x50, 0x44, 0x46]), {
        status: 200,
        headers: { "content-disposition": 'attachment; filename="sertifikat-1.pdf"' },
      });
    }
    if (url.startsWith("/api/elearning/materi/")) {
      return new Response(JSON.stringify({ error: "Invalid or expired session token." }), {
        status: 401,
        headers: { "content-type": "application/json" },
      });
    }
    return new Response("[]", { status: 200, headers: { "content-type": "application/json" } });
  }) as typeof fetch;

  try {
    await adminListProofs("rt_adm", { proofStatus: "pending", limit: 50, offset: 100 });
    await adminListSubmissions("rt_adm", { status: "dikirim", limit: 25, offset: 50 });
    await adminListProofs("rt_adm");

    assert.equal(calls[0].url, "/api/admin/elearning/proofs?proof_status=pending&limit=50&offset=100");
    assert.equal(calls[0].auth, "Bearer rt_adm");
    assert.equal(calls[1].url, "/api/admin/elearning/submissions?status=dikirim&limit=25&offset=50");
    assert.equal(calls[2].url, "/api/admin/elearning/proofs");

    const fileRes = await fetchAuthorizedBlob("/api/elearning/sertifikat/unduh", "rt_stu");
    assert.equal(fileRes.filename, "sertifikat-1.pdf");

    await assert.rejects(
      () => getLearnerMateri("rt_bad", 9),
      (err: unknown) => err instanceof ElearningApiError && err.status === 401,
    );
  } finally {
    globalThis.fetch = prevFetch;
  }
});

test("toDesignEmbedUrl validates https/domain and preserves Canva hash fragments", () => {
  assert.equal(
    toDesignEmbedUrl("figma", "https://www.figma.com/design/abc?node-id=1-2"),
    "https://www.figma.com/embed?embed_host=risti&url=https%3A%2F%2Fwww.figma.com%2Fdesign%2Fabc%3Fnode-id%3D1-2",
  );
  assert.equal(
    toDesignEmbedUrl("canva", "https://www.canva.com/design/DAG1/view#2"),
    "https://www.canva.com/design/DAG1/view?embed#2",
  );
  assert.equal(
    toDesignEmbedUrl("canva", "https://www.canva.com/design/DAG1/view?utm=1#2"),
    "https://www.canva.com/design/DAG1/view?utm=1&embed#2",
  );
  assert.equal(toDesignEmbedUrl("figma", "https://figma.com.evil.example/file/1"), null);
  assert.equal(toDesignEmbedUrl("canva", "http://canva.com.attacker.com/view"), null);
  assert.equal(toDesignEmbedUrl("canva", "http://www.canva.com/design/DAG1/view"), null);
  assert.equal(toDesignEmbedUrl("figma", "javascript:alert(1)"), null);
});

test("Fase C lab helpers handle IPv4, router-on-a-stick ping, cinema timeline/EV, srcDoc, and default payloads", () => {
  assert.equal(parseIpv4("192.168.10.1"), 0xc0a80a01);
  assert.equal(parseIpv4("192.168.10.256"), null);
  assert.equal(sameSubnet("192.168.10.20", "255.255.255.0", "192.168.10.10", "255.255.255.0"), true);
  assert.equal(sameSubnet("192.168.10.20", "255.255.255.0", "192.168.20.10", "255.255.255.0"), false);

  const baseNodes = [
    { id: "pc1", type: "pc" as const, label: "PC-01", x: 0, y: 0, ip: "192.168.10.20", mask: "255.255.255.0", gateway: "192.168.10.1" },
    { id: "sw1", type: "switch" as const, label: "SW-Lab", x: 0, y: 0, ip: "", mask: "", gateway: "" },
    { id: "srv1", type: "server" as const, label: "Server-RisTI", x: 0, y: 0, ip: "192.168.20.10", mask: "255.255.255.0", gateway: "192.168.20.1" },
    { id: "r1", type: "router" as const, label: "R-Core", x: 0, y: 0, ip: "192.168.10.1", mask: "255.255.255.0", gateway: "" },
  ];
  const noRouterPing = findPath("pc1", "srv1", baseNodes, [
    { from: "pc1", to: "sw1", cable: "straight" },
    { from: "sw1", to: "srv1", cable: "straight" },
  ]);
  assert.equal(noRouterPing.ok, false);

  const stickPing = findPath("pc1", "srv1", baseNodes, [
    { from: "pc1", to: "sw1", cable: "straight" },
    { from: "sw1", to: "srv1", cable: "straight" },
    { from: "sw1", to: "r1", cable: "straight" },
  ]);
  assert.equal(stickPing.ok, true);
  assert.deepEqual(stickPing.path, ["pc1", "sw1", "srv1"]);

  const ev = computeExposureEv({ iso: 200, shutter: "1/100", aperture: 2.8, kelvin: 5000, focal_mm: 50, grid: "thirds" });
  assert.equal(Number.isFinite(ev), true);
  const reordered = recalcVideoStarts([
    { id: "v1", track: "video", label: "Opening", start: 9, duration: 3, transition: "cut", text: "" },
    { id: "t1", track: "text", label: "Title", start: 1, duration: 2, transition: "none", text: "Hi" },
    { id: "v2", track: "video", label: "Closing", start: 0, duration: 5, transition: "fade", text: "" },
  ]);
  assert.equal(reordered[0].start, 0);
  assert.equal(reordered[1].start, 1);
  assert.equal(reordered[2].start, 3);

  const doc = buildSrcDoc(
    { html: "<p>Hi</p>", css: "p{} </style><script>bad()</script>", js: "const x='</script>';" },
    false,
    "cid1",
  );
  assert.equal(doc.includes("cdn.jsdelivr.net"), false);
  assert.equal(doc.includes("<\\/style><script>"), true);
  assert.equal(doc.includes("const x='<\\/script>';"), true);

  const progDef = buildDefaultLabPayload("programming", { include_bootstrap_css: true, starter_files: { html: "<b>A</b>" } });
  assert.equal(progDef.use_bootstrap, true);
  assert.equal((progDef.files as { html: string }).html, "<b>A</b>");
  const designDef = buildDefaultLabPayload("design", { wireframe_template: { blocks: [{ id: "wf-1" }] } });
  assert.equal(((designDef.wireframe as { blocks: unknown[] }).blocks).length, 1);
});

test("Fase D: pagination queries, logoutElearning server revoke, and runtime API_INTERNAL_URL proxy", async () => {
  const prevWindow = (globalThis as { window?: unknown }).window;
  const prevFetch = globalThis.fetch;
  const prevEnv = process.env.API_INTERNAL_URL;
  const store = new Map<string, string>();
  const storageMock = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => { store.set(k, v); },
    removeItem: (k: string) => { store.delete(k); },
  };
  (globalThis as { window?: unknown }).window = {
    sessionStorage: storageMock,
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => true,
  };

  const calls: Array<{ url: string; method: string; headers: Headers }> = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input.toString();
    const hdrs = new Headers(init?.headers);
    calls.push({ url, method: init?.method || "GET", headers: hdrs });
    if (url.startsWith("http://127.0.0.1:28888/")) {
      throw new Error("ECONNREFUSED");
    }
    if (url.endsWith("/api/admin/auth/logout") && hdrs.get("authorization") === "Bearer rt_fail") {
      return new Response(JSON.stringify({ error: "fail" }), { status: 500 });
    }
    return new Response("[]", {
      status: 200,
      headers: {
        "content-type": "application/json",
        "content-encoding": "gzip",
        "content-length": "999",
        "x-risti": "ok",
      },
    });
  }) as typeof fetch;

  try {
    await adminListEnrollments("rt_adm", { kelasId: 2, limit: 25, offset: 50 });
    await adminListSertifikat("rt_adm", { limit: 10, offset: 20 });
    await getLearnerMe("rt_adm", 3);
    await listLearnerMateri("rt_adm", 3);
    assert.equal(calls[0].url, "/api/admin/elearning/enrollments?kelas_id=2&limit=25&offset=50");
    assert.equal(calls[1].url, "/api/admin/elearning/sertifikat?limit=10&offset=20");
    assert.equal(calls[2].url, "/api/elearning/me?kelas_id=3");
    assert.equal(calls[3].url, "/api/elearning/materi?kelas_id=3");

    saveElearningSession({
      token: "rt_pendaftar",
      expires_at: 9999999999,
      user: { id: 7, name: "P", email: "p@risti.local", role: "pendaftar", active: true },
    });
    await logoutElearning("rt_pendaftar");
    assert.equal(loadElearningSession(), null);
    assert.equal(calls[4].url, "/api/admin/auth/logout");
    assert.equal(calls[4].method, "POST");
    assert.equal(calls[4].headers.get("authorization"), "Bearer rt_pendaftar");

    saveElearningSession({
      token: "rt_fail",
      expires_at: 9999999999,
      user: { id: 8, name: "P2", email: "p2@risti.local", role: "pendaftar", active: true },
    });
    await logoutElearning("rt_fail");
    assert.equal(loadElearningSession(), null);

    process.env.API_INTERNAL_URL = "http://127.0.0.1:19999/";
    const res = await proxyApiRequest(
      new Request("http://127.0.0.1:3005/api/elearning/kelas?aktif=1", {
        headers: { authorization: "Bearer rt_stu", host: "localhost:3005" },
      }),
      { params: Promise.resolve({ path: ["elearning", "kelas"] }) },
    );
    assert.equal(res.status, 200);
    assert.equal(calls[6].url, "http://127.0.0.1:19999/api/elearning/kelas?aktif=1");
    assert.equal(calls[6].headers.get("authorization"), "Bearer rt_stu");
    assert.equal(calls[6].headers.get("host"), null);
    assert.equal(res.headers.get("content-encoding"), null);
    assert.equal(res.headers.get("content-length"), null);
    assert.equal(res.headers.get("x-risti"), "ok");

    process.env.API_INTERNAL_URL = "http://127.0.0.1:28888";
    const downRes = await proxyApiRequest(
      new Request("http://127.0.0.1:3005/api/health"),
      { params: Promise.resolve({ path: ["health"] }) },
    );
    assert.equal(downRes.status, 502);
    assert.equal(calls[7].url, "http://127.0.0.1:28888/api/health");
  } finally {
    globalThis.fetch = prevFetch;
    if (prevEnv === undefined) {
      delete process.env.API_INTERNAL_URL;
    } else {
      process.env.API_INTERNAL_URL = prevEnv;
    }
    if (prevWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = prevWindow;
    }
  }
});

test("Cinema full mobile camera API helpers: facingMode, deviceId, resolution, clamping & capability gating", () => {
  const rearFhd = buildGetUserMediaConstraints({ facingMode: "environment", resolution: "fhd" });
  assert.equal(rearFhd.audio, false);
  const rearVideo = rearFhd.video as MediaTrackConstraints;
  assert.deepEqual(rearVideo.facingMode, { ideal: "environment" });
  assert.deepEqual(rearVideo.width, { ideal: 1920 });
  assert.deepEqual(rearVideo.height, { ideal: 1080 });
  assert.equal(rearVideo.deviceId, undefined);

  const exactLens4k = buildGetUserMediaConstraints({
    deviceId: "cam-rear-wide",
    facingMode: "environment",
    resolution: "uhd",
  });
  const lensVideo = exactLens4k.video as MediaTrackConstraints;
  assert.deepEqual(lensVideo.deviceId, { exact: "cam-rear-wide" });
  assert.equal(lensVideo.facingMode, undefined);
  assert.deepEqual(lensVideo.width, { ideal: 3840 });

  assert.equal(clampToRange(12, { min: 1, max: 10, step: 0.5 }), 10);
  assert.equal(clampToRange(2.33, { min: 1, max: 10, step: 0.5 }), 2.5);

  const phoneSet = buildTrackConstraintSet(
    {
      zoom: { min: 1, max: 8, step: 0.5 },
      torch: true,
      exposureMode: ["continuous", "manual"],
      iso: { min: 100, max: 1600, step: 50 },
      exposureTime: { min: 10, max: 1000, step: 10 },
      whiteBalanceMode: ["continuous", "manual"],
      colorTemperature: { min: 2800, max: 6500, step: 100 },
      focusMode: ["continuous", "manual"],
      focusDistance: { min: 0.1, max: 1, step: 0.05 },
    },
    { iso: 3200, shutter: "1/100", aperture: 2.8, kelvin: 5000, focal_mm: 50, grid: "thirds" },
    {
      facingMode: "environment",
      resolution: "fhd",
      zoom: 20,
      torch: true,
      exposureMode: "manual",
      exposureCompensation: 0,
      exposureTime: 120,
      whiteBalanceMode: "manual",
      focusMode: "manual",
      focusDistance: 0.42,
      mirrorFront: true,
    },
  );
  assert.equal(phoneSet.zoom, 8);
  assert.equal(phoneSet.torch, true);
  assert.equal(phoneSet.exposureMode, "manual");
  assert.equal(phoneSet.iso, 1600);
  assert.equal(phoneSet.exposureTime, 120);
  assert.equal(phoneSet.whiteBalanceMode, "manual");
  assert.equal(phoneSet.colorTemperature, 5000);
  assert.equal(phoneSet.focusMode, "manual");
  assert.equal(phoneSet.focusDistance, 0.4);

  const basicWebcamSet = buildTrackConstraintSet(
    { facingMode: ["user"] },
    { iso: 400, shutter: "1/100", aperture: 2.8, kelvin: 5000, focal_mm: 50, grid: "thirds" },
    {
      facingMode: "user",
      resolution: "hd",
      zoom: 2,
      torch: true,
      exposureMode: "manual",
      exposureCompensation: 1,
      whiteBalanceMode: "manual",
      focusMode: "manual",
      focusDistance: 0.5,
      mirrorFront: true,
    },
  );
  assert.deepEqual(basicWebcamSet, {});
});
