import { useSyncExternalStore } from "react";
import type {
  AdminEnrollmentItem,
  AdminMateriItem,
  AdminProofItem,
  AdminSubmissionItem,
  AdminTemplateItem,
  ElearningSession,
  KelasItem,
  LearnerMateriDetail,
  LearnerMateriSummary,
  LearnerMePayload,
  ProgressRecord,
  SertifikatRecord,
  SubmissionRecord,
} from "./elearning-types";

const SESSION_KEY = "risti_elearning_session";
const SESSION_EVENT = "risti-elearning-session";
const SERVER_SESSION: ElearningSession | null = null;
let cachedSessionRaw: string | null | undefined;
let cachedSessionVal: ElearningSession | null = null;

export class ElearningApiError extends Error {
  status: number;
  fields?: string[];

  constructor(message: string, status: number, fields?: string[]) {
    super(message);
    this.name = "ElearningApiError";
    this.status = status;
    this.fields = fields;
  }
}

export function loadElearningSession(): ElearningSession | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(SESSION_KEY);
    if (raw === cachedSessionRaw) return cachedSessionVal;
    cachedSessionRaw = raw;
    if (!raw) {
      cachedSessionVal = null;
      return null;
    }
    const parsed = JSON.parse(raw) as ElearningSession;
    cachedSessionVal = parsed?.token && parsed?.user ? parsed : null;
    return cachedSessionVal;
  } catch {
    cachedSessionRaw = undefined;
    cachedSessionVal = null;
    return null;
  }
}

export function saveElearningSession(session: ElearningSession | null): void {
  if (typeof window === "undefined") return;
  try {
    if (!session) {
      window.sessionStorage.removeItem(SESSION_KEY);
      cachedSessionRaw = null;
      cachedSessionVal = null;
    } else {
      const raw = JSON.stringify(session);
      window.sessionStorage.setItem(SESSION_KEY, raw);
      cachedSessionRaw = raw;
      cachedSessionVal = session;
    }
  } catch {
    cachedSessionRaw = undefined;
    cachedSessionVal = session;
  }
  window.dispatchEvent(new Event(SESSION_EVENT));
}

function subscribeSession(onStoreChange: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  window.addEventListener("storage", onStoreChange);
  window.addEventListener(SESSION_EVENT, onStoreChange);
  return () => {
    window.removeEventListener("storage", onStoreChange);
    window.removeEventListener(SESSION_EVENT, onStoreChange);
  };
}

// Return null during SSR/hydration via getServerSnapshot, then read sessionStorage safely on client.
export function useElearningSession(): ElearningSession | null {
  return useSyncExternalStore(subscribeSession, loadElearningSession, () => SERVER_SESSION);
}

async function apiRequest<T>(
  path: string,
  options: RequestInit & { token?: string } = {},
): Promise<T> {
  const headers = new Headers(options.headers);
  if (options.token) {
    headers.set("Authorization", `Bearer ${options.token}`);
  }
  const res = await fetch(path, {
    ...options,
    headers,
    cache: "no-store",
  });
  if (!res.ok) {
    let msg = `Permintaan gagal (${res.status})`;
    let fields: string[] | undefined;
    try {
      const payload = (await res.json()) as { error?: string; fields?: string[] };
      if (payload?.error) msg = payload.error;
      if (Array.isArray(payload?.fields)) fields = payload.fields;
    } catch {
      // keep fallback HTTP error
    }
    throw new ElearningApiError(msg, res.status, fields);
  }
  return (await res.json()) as T;
}

export async function loginElearning(email: string, password: string): Promise<ElearningSession> {
  const session = await apiRequest<ElearningSession>("/api/admin/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  saveElearningSession(session);
  return session;
}

export async function logoutElearning(token?: string | null): Promise<void> {
  saveElearningSession(null);
  if (!token) return;
  try {
    await apiRequest<{ ok: boolean }>("/api/admin/auth/logout", {
      method: "POST",
      token,
    });
  } catch {
    // Local session already cleared; ignore expired token or network errors on logout.
  }
}

export async function listPublicKelas(): Promise<KelasItem[]> {
  return apiRequest<KelasItem[]>("/api/elearning/kelas");
}

export async function verifyPublicSertifikat(kode: string): Promise<{
  valid: boolean;
  kode: string;
  nama_peserta: string;
  nama_kelas: string;
  catatan: string;
  issued_at: number;
}> {
  return apiRequest(`/api/elearning/sertifikat/${encodeURIComponent(kode.trim())}`);
}

export async function getLearnerMe(token: string, kelasId?: number): Promise<LearnerMePayload> {
  const qs = kelasId ? `?kelas_id=${kelasId}` : "";
  return apiRequest<LearnerMePayload>(`/api/elearning/me${qs}`, { token });
}

export async function enrollKelas(token: string, kelasId: number): Promise<{ ok: boolean; kelas: KelasItem }> {
  return apiRequest("/api/elearning/enroll", {
    method: "POST",
    token,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ kelas_id: kelasId }),
  });
}

export async function listLearnerMateri(token: string, kelasId?: number): Promise<LearnerMateriSummary[]> {
  const qs = kelasId ? `?kelas_id=${kelasId}` : "";
  return apiRequest<LearnerMateriSummary[]>(`/api/elearning/materi${qs}`, { token });
}

export async function getLearnerMateri(token: string, id: number): Promise<LearnerMateriDetail> {
  return apiRequest<LearnerMateriDetail>(`/api/elearning/materi/${id}`, { token });
}

export async function unlockMateriWithProof(
  token: string,
  materiId: number,
  screenshot: File,
  socialUsername: string,
): Promise<ProgressRecord> {
  const form = new FormData();
  form.append("social_username", socialUsername);
  form.append("screenshot", screenshot);
  return apiRequest<ProgressRecord>(`/api/elearning/materi/${materiId}/unlock`, {
    method: "POST",
    token,
    body: form,
  });
}

export async function uploadMateriLampiran(
  token: string,
  materiId: number,
  file: File,
): Promise<{ file_id: number; original_name: string; size_bytes: number }> {
  const form = new FormData();
  form.append("file", file);
  return apiRequest(`/api/elearning/materi/${materiId}/lampiran`, {
    method: "POST",
    token,
    body: form,
  });
}

export async function submitMateriWork(
  token: string,
  materiId: number,
  payload: {
    form_answers: Record<string, string | number>;
    lab_payload: Record<string, unknown>;
    selected_tool?: string;
    design_url?: string;
    lampiran_file_id?: number | null;
  },
): Promise<SubmissionRecord> {
  return apiRequest<SubmissionRecord>(`/api/elearning/materi/${materiId}/submit`, {
    method: "POST",
    token,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export async function getLearnerSertifikat(token: string): Promise<{ sertifikat: SertifikatRecord | null }> {
  return apiRequest("/api/elearning/sertifikat", { token });
}

export async function fetchAuthorizedBlob(url: string, token: string): Promise<{ blob: Blob; filename: string }> {
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
  });
  if (!res.ok) {
    throw new ElearningApiError(`Gagal mengunduh berkas (${res.status})`, res.status);
  }
  const cd = res.headers.get("content-disposition") || "";
  const match = cd.match(/filename="([^"]+)"/i);
  return {
    blob: await res.blob(),
    filename: match?.[1] || "file",
  };
}

// ---------------------------------------------------------------------------
// Admin E-Learning API
// ---------------------------------------------------------------------------

export async function adminListKelas(token: string): Promise<KelasItem[]> {
  return apiRequest<KelasItem[]>("/api/admin/elearning/kelas", { token });
}

export async function adminPatchKelas(
  token: string,
  id: number,
  body: { nama?: string; deskripsi?: string; aktif?: boolean; default_template?: Record<string, unknown> },
): Promise<KelasItem> {
  return apiRequest<KelasItem>(`/api/admin/elearning/kelas/${id}`, {
    method: "PATCH",
    token,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

export async function adminListTemplates(token: string, kelasId?: number): Promise<AdminTemplateItem[]> {
  const qs = kelasId ? `?kelas_id=${kelasId}` : "";
  return apiRequest<AdminTemplateItem[]>(`/api/admin/elearning/templates${qs}`, { token });
}

export async function adminCreateTemplate(
  token: string,
  body: { kelas_id: number; nama: string; config: Record<string, unknown> },
): Promise<AdminTemplateItem> {
  return apiRequest<AdminTemplateItem>("/api/admin/elearning/templates", {
    method: "POST",
    token,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

export async function adminPatchTemplate(
  token: string,
  id: number,
  body: { nama?: string; config?: Record<string, unknown> },
): Promise<AdminTemplateItem> {
  return apiRequest<AdminTemplateItem>(`/api/admin/elearning/templates/${id}`, {
    method: "PATCH",
    token,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

export async function adminDeleteTemplate(token: string, id: number): Promise<void> {
  await apiRequest(`/api/admin/elearning/templates/${id}`, { method: "DELETE", token });
}

export async function adminListMateri(token: string, kelasId?: number): Promise<AdminMateriItem[]> {
  const qs = kelasId ? `?kelas_id=${kelasId}` : "";
  return apiRequest<AdminMateriItem[]>(`/api/admin/elearning/materi${qs}`, { token });
}

export async function adminCreateMateri(
  token: string,
  body: Record<string, unknown>,
): Promise<AdminMateriItem> {
  return apiRequest<AdminMateriItem>("/api/admin/elearning/materi", {
    method: "POST",
    token,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

export async function adminPatchMateri(
  token: string,
  id: number,
  body: Record<string, unknown>,
): Promise<AdminMateriItem> {
  return apiRequest<AdminMateriItem>(`/api/admin/elearning/materi/${id}`, {
    method: "PATCH",
    token,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

export async function adminDeleteMateri(token: string, id: number): Promise<void> {
  await apiRequest(`/api/admin/elearning/materi/${id}`, { method: "DELETE", token });
}

function listQuery(entries: Record<string, string | number | undefined>): string {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(entries)) {
    if (v !== undefined && v !== "") sp.set(k, String(v));
  }
  const qs = sp.toString();
  return qs ? `?${qs}` : "";
}

export async function adminListProofs(
  token: string,
  opts?: string | { proofStatus?: string; limit?: number; offset?: number },
): Promise<AdminProofItem[]> {
  const o = typeof opts === "string" ? { proofStatus: opts } : opts || {};
  const qs = listQuery({ proof_status: o.proofStatus, limit: o.limit, offset: o.offset });
  return apiRequest<AdminProofItem[]>(`/api/admin/elearning/proofs${qs}`, { token });
}

export async function adminAuditProof(
  token: string,
  progressId: number,
  proofStatus: "approved" | "rejected",
  auditNote: string,
): Promise<ProgressRecord> {
  return apiRequest<ProgressRecord>(`/api/admin/elearning/proofs/${progressId}`, {
    method: "PATCH",
    token,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ proof_status: proofStatus, audit_note: auditNote }),
  });
}

export async function adminListSubmissions(
  token: string,
  opts?: string | { status?: string; limit?: number; offset?: number },
): Promise<AdminSubmissionItem[]> {
  const o = typeof opts === "string" ? { status: opts } : opts || {};
  const qs = listQuery({ status: o.status, limit: o.limit, offset: o.offset });
  return apiRequest<AdminSubmissionItem[]>(`/api/admin/elearning/submissions${qs}`, { token });
}

export async function adminGradeSubmission(
  token: string,
  id: number,
  body: { status: "lulus" | "revisi"; final_score?: number; feedback: string },
): Promise<SubmissionRecord> {
  return apiRequest<SubmissionRecord>(`/api/admin/elearning/submissions/${id}`, {
    method: "PATCH",
    token,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

export async function adminListEnrollments(
  token: string,
  opts?: { kelasId?: number; limit?: number; offset?: number },
): Promise<AdminEnrollmentItem[]> {
  const qs = listQuery({ kelas_id: opts?.kelasId, limit: opts?.limit, offset: opts?.offset });
  return apiRequest<AdminEnrollmentItem[]>(`/api/admin/elearning/enrollments${qs}`, { token });
}

export async function adminResetEnrollment(token: string, userId: number): Promise<void> {
  await apiRequest(`/api/admin/elearning/enrollments/${userId}`, { method: "DELETE", token });
}

export async function adminListSertifikat(
  token: string,
  opts?: { kelasId?: number; limit?: number; offset?: number },
): Promise<SertifikatRecord[]> {
  const qs = listQuery({ kelas_id: opts?.kelasId, limit: opts?.limit, offset: opts?.offset });
  return apiRequest<SertifikatRecord[]>(`/api/admin/elearning/sertifikat${qs}`, { token });
}

export async function adminUploadSertifikat(
  token: string,
  payload: { userId: number; kelasId: number; kode?: string; catatan?: string; file: File },
): Promise<SertifikatRecord> {
  const form = new FormData();
  form.append("user_id", String(payload.userId));
  form.append("kelas_id", String(payload.kelasId));
  if (payload.kode?.trim()) form.append("kode", payload.kode.trim());
  if (payload.catatan?.trim()) form.append("catatan", payload.catatan.trim());
  form.append("file", payload.file);
  return apiRequest<SertifikatRecord>("/api/admin/elearning/sertifikat", {
    method: "POST",
    token,
    body: form,
  });
}

export async function adminDeleteSertifikat(token: string, id: number): Promise<void> {
  await apiRequest(`/api/admin/elearning/sertifikat/${id}`, { method: "DELETE", token });
}
