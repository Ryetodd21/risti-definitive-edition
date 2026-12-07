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
    if (!raw) return null;
    const parsed = JSON.parse(raw) as ElearningSession;
    if (!parsed?.token || !parsed?.user) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function saveElearningSession(session: ElearningSession | null): void {
  if (typeof window === "undefined") return;
  if (!session) {
    window.sessionStorage.removeItem(SESSION_KEY);
  } else {
    window.sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
  }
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

export async function getLearnerMe(token: string): Promise<LearnerMePayload> {
  return apiRequest<LearnerMePayload>("/api/elearning/me", { token });
}

export async function enrollKelas(token: string, kelasId: number): Promise<{ ok: boolean; kelas: KelasItem }> {
  return apiRequest("/api/elearning/enroll", {
    method: "POST",
    token,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ kelas_id: kelasId }),
  });
}

export async function listLearnerMateri(token: string): Promise<LearnerMateriSummary[]> {
  return apiRequest<LearnerMateriSummary[]>("/api/elearning/materi", { token });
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

export async function adminListProofs(token: string, proofStatus = ""): Promise<AdminProofItem[]> {
  const qs = proofStatus ? `?proof_status=${encodeURIComponent(proofStatus)}` : "";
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

export async function adminListSubmissions(token: string, status = ""): Promise<AdminSubmissionItem[]> {
  const qs = status ? `?status=${encodeURIComponent(status)}` : "";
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

export async function adminListEnrollments(token: string): Promise<AdminEnrollmentItem[]> {
  return apiRequest<AdminEnrollmentItem[]>("/api/admin/elearning/enrollments", { token });
}

export async function adminResetEnrollment(token: string, userId: number): Promise<void> {
  await apiRequest(`/api/admin/elearning/enrollments/${userId}`, { method: "DELETE", token });
}

export async function adminListSertifikat(token: string): Promise<SertifikatRecord[]> {
  return apiRequest<SertifikatRecord[]>("/api/admin/elearning/sertifikat", { token });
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
