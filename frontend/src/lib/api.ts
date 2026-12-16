import type {
  AbsenItem,
  AbsenLink,
  AdminDashboardSummary,
  AlertItem,
  ArsipItem,
  ArtikelDetail,
  ArtikelInput,
  ArtikelSummary,
  AuthSession,
  AuthUserAccount,
  CreatePengurusInput,
  DisposisiItem,
  DivisiDetail,
  DivisiItem,
  EventItem,
  FileRecord,
  HomepagePayload,
  InquiryInput,
  InquiryRecord,
  InventarisItem,
  InventarisRiwayatItem,
  JabatanItem,
  KasItem,
  KegiatanItem,
  LaporanBendahara,
  LaporanProker,
  NewsItem,
  OfaAturan,
  OfaAturanItem,
  OfaBagiItem,
  OfaMasukItem,
  OfaRekap,
  PatchPengurusInput,
  PatchPengurusMeInput,
  PedomanItem,
  PendaftarDashboard,
  PendaftaranStatus,
  PendaftarItem,
  PendaftarStatus,
  PengurusAdminItem,
  ProfilOrganisasi,
  ProfilOrganisasiPatch,
  ProgramItem,
  ProkerItem,
  PublicAbsenInfo,
  RabRecord,
  RegisterPendaftarInput,
  RegisterPendaftarResult,
  RekapAbsen,
  RingkasanOrganisasi,
  SaldoKas,
  SearchResults,
  ShellPayload,
  SpjItem,
  StrukturOrganisasi,
  SuratKeluarItem,
  SuratMasukItem,
  TemplateSuratItem,
} from "./types";

const SERVER_API_BASE =
  process.env.API_INTERNAL_URL?.replace(/\/+$/, "") || "http://127.0.0.1:8080";

export class BackendApiError extends Error {
  status: number;
  fields?: string[];

  constructor(message: string, status: number, fields?: string[]) {
    super(message);
    this.name = "BackendApiError";
    this.status = status;
    this.fields = fields;
  }
}

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    cache: "no-store",
  });

  if (!res.ok) {
    let message = `API request failed (${res.status})`;
    let fields: string[] | undefined;
    try {
      const rawText = await res.text();
      if (rawText.trim()) {
        try {
          const payload = JSON.parse(rawText) as { error?: string; fields?: string[] };
          if (payload?.error) message = payload.error;
          if (Array.isArray(payload?.fields)) fields = payload.fields;
        } catch {
          const plain = rawText.trim();
          if (!plain.startsWith("<") && plain.length <= 240) {
            message = `${plain} (${res.status})`;
          }
        }
      }
    } catch {
      // Keep HTTP status fallback if response stream cannot be read.
    }
    throw new BackendApiError(message, res.status, fields);
  }

  return (await res.json()) as T;
}

export async function getHomepageData(): Promise<HomepagePayload> {
  return fetchJson<HomepagePayload>(`${SERVER_API_BASE}/api/homepage`);
}

export async function getShellData(): Promise<ShellPayload> {
  return fetchJson<ShellPayload>(`${SERVER_API_BASE}/api/shell`);
}

export async function getAlertsData(): Promise<AlertItem[]> {
  return fetchJson<AlertItem[]>(`${SERVER_API_BASE}/api/alerts`);
}

export async function getProgramsServer(level = "", q = ""): Promise<ProgramItem[]> {
  const params = new URLSearchParams();
  if (level) params.set("level", level);
  if (q) params.set("q", q);
  const qs = params.toString();
  return fetchJson<ProgramItem[]>(`${SERVER_API_BASE}/api/programs${qs ? `?${qs}` : ""}`);
}

export async function getNewsServer(category = "", q = ""): Promise<NewsItem[]> {
  const params = new URLSearchParams();
  if (category) params.set("category", category);
  if (q) params.set("q", q);
  const qs = params.toString();
  return fetchJson<NewsItem[]>(`${SERVER_API_BASE}/api/news${qs ? `?${qs}` : ""}`);
}

export async function getNewsArticleServer(slug: string): Promise<NewsItem | null> {
  try {
    return await fetchJson<NewsItem>(
      `${SERVER_API_BASE}/api/news/${encodeURIComponent(slug)}`,
    );
  } catch (err) {
    if (err instanceof BackendApiError && err.status === 404) {
      return null;
    }
    throw err;
  }
}

export async function getEventsServer(category = "", q = ""): Promise<EventItem[]> {
  const params = new URLSearchParams();
  if (category) params.set("category", category);
  if (q) params.set("q", q);
  const qs = params.toString();
  return fetchJson<EventItem[]>(`${SERVER_API_BASE}/api/events${qs ? `?${qs}` : ""}`);
}

export async function getEventDetailServer(slug: string): Promise<EventItem | null> {
  try {
    return await fetchJson<EventItem>(
      `${SERVER_API_BASE}/api/events/${encodeURIComponent(slug)}`,
    );
  } catch (err) {
    if (err instanceof BackendApiError && err.status === 404) {
      return null;
    }
    throw err;
  }
}

export async function searchCatalogClient(q: string): Promise<SearchResults> {
  const params = new URLSearchParams({ q });
  return fetchJson<SearchResults>(`/api/search?${params.toString()}`);
}

export async function filterProgramsClient(level: string, q: string): Promise<ProgramItem[]> {
  const params = new URLSearchParams();
  if (level && level !== "all") params.set("level", level);
  if (q.trim()) params.set("q", q.trim());
  const qs = params.toString();
  return fetchJson<ProgramItem[]>(`/api/programs${qs ? `?${qs}` : ""}`);
}

export async function submitInquiryClient(input: InquiryInput): Promise<InquiryRecord> {
  return fetchJson<InquiryRecord>("/api/inquiries", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
}

// ---------------------------------------------------------------------------
// Phase 2: Server-Side Organisasi, Artikel & Oprec Fetches
// ---------------------------------------------------------------------------

export async function getProfilOrganisasiServer(): Promise<ProfilOrganisasi | null> {
  try {
    return await fetchJson<ProfilOrganisasi>(`${SERVER_API_BASE}/api/organisasi/profil`);
  } catch (err) {
    if (err instanceof BackendApiError && err.status === 404) return null;
    throw err;
  }
}

export async function getDivisiListServer(kategori = ""): Promise<DivisiItem[]> {
  const params = new URLSearchParams();
  if (kategori) params.set("kategori", kategori);
  const qs = params.toString();
  return fetchJson<DivisiItem[]>(`${SERVER_API_BASE}/api/organisasi/divisi${qs ? `?${qs}` : ""}`);
}

export async function getDivisiDetailServer(slug: string): Promise<DivisiDetail | null> {
  try {
    return await fetchJson<DivisiDetail>(
      `${SERVER_API_BASE}/api/organisasi/divisi/${encodeURIComponent(slug)}`,
    );
  } catch (err) {
    if (err instanceof BackendApiError && err.status === 404) return null;
    throw err;
  }
}

export async function getStrukturServer(slug = ""): Promise<StrukturOrganisasi | null> {
  const path =
    slug && slug !== "all"
      ? `/api/organisasi/struktur/${encodeURIComponent(slug)}`
      : "/api/organisasi/struktur";
  try {
    return await fetchJson<StrukturOrganisasi>(`${SERVER_API_BASE}${path}`);
  } catch (err) {
    if (err instanceof BackendApiError && err.status === 404) return null;
    throw err;
  }
}

export async function getArtikelListServer(
  q = "",
  limit = 24,
  offset = 0,
): Promise<ArtikelSummary[]> {
  const params = new URLSearchParams();
  if (q.trim()) params.set("q", q.trim());
  params.set("limit", String(limit));
  params.set("offset", String(offset));
  return fetchJson<ArtikelSummary[]>(`${SERVER_API_BASE}/api/artikel?${params.toString()}`);
}

export async function getArtikelDetailServer(slug: string): Promise<ArtikelDetail | null> {
  try {
    return await fetchJson<ArtikelDetail>(
      `${SERVER_API_BASE}/api/artikel/${encodeURIComponent(slug)}`,
    );
  } catch (err) {
    if (err instanceof BackendApiError && err.status === 404) return null;
    throw err;
  }
}

export async function getPendaftaranStatusServer(): Promise<PendaftaranStatus> {
  return fetchJson<PendaftaranStatus>(`${SERVER_API_BASE}/api/pendaftaran/status`);
}

// ---------------------------------------------------------------------------
// Phase 2: Session, Auth & Shared Authorized Requests
// ---------------------------------------------------------------------------

const ADMIN_SESSION_KEY = "risti_admin_session";
const PENDAFTAR_SESSION_KEY = "risti_pendaftar_session";

function loadSession(key: string): AuthSession | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as AuthSession;
    if (!parsed?.token || !parsed?.user) return null;
    return parsed;
  } catch {
    return null;
  }
}

function saveSession(key: string, session: AuthSession | null): void {
  if (typeof window === "undefined") return;
  try {
    if (!session) {
      window.sessionStorage.removeItem(key);
    } else {
      window.sessionStorage.setItem(key, JSON.stringify(session));
    }
  } catch {
    // Ignore sessionStorage quota or private-mode restriction errors.
  }
}

export function loadAdminSession(): AuthSession | null {
  return loadSession(ADMIN_SESSION_KEY);
}

export function saveAdminSession(session: AuthSession | null): void {
  saveSession(ADMIN_SESSION_KEY, session);
}

export function loadPendaftarSession(): AuthSession | null {
  return loadSession(PENDAFTAR_SESSION_KEY);
}

export function savePendaftarSession(session: AuthSession | null): void {
  saveSession(PENDAFTAR_SESSION_KEY, session);
}

export async function authedJson<T>(
  path: string,
  token: string,
  init: RequestInit = {},
): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set("Authorization", `Bearer ${token}`);
  if (init.body && !(init.body instanceof FormData) && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  return fetchJson<T>(path, { ...init, headers });
}

export async function uploadMultipart<T>(
  path: string,
  token: string,
  formData: FormData,
): Promise<T> {
  return fetchJson<T>(path, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
    body: formData,
  });
}

export async function fetchAuthorizedBlobClient(
  url: string,
  token: string,
): Promise<{ blob: Blob; filename: string; contentType: string }> {
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
  });
  if (!res.ok) {
    let message = `Gagal mengunduh berkas (${res.status})`;
    try {
      const payload = (await res.json()) as { error?: string; fields?: string[] };
      if (payload?.error) message = payload.error;
      throw new BackendApiError(message, res.status, payload?.fields);
    } catch (err) {
      if (err instanceof BackendApiError) throw err;
    }
    throw new BackendApiError(message, res.status);
  }
  const cd = res.headers.get("content-disposition") || "";
  const match = cd.match(/filename="([^"]+)"/i);
  return {
    blob: await res.blob(),
    filename: match?.[1] || "berkas",
    contentType: res.headers.get("content-type") || "application/octet-stream",
  };
}

export async function loginAccount(email: string, password: string): Promise<AuthSession> {
  return fetchJson<AuthSession>("/api/admin/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
}

export async function logoutAccount(token: string): Promise<{ ok: boolean; user_id: number }> {
  return authedJson("/api/admin/auth/logout", token, { method: "POST" });
}

export async function getAdminMe(token: string): Promise<AuthUserAccount> {
  return authedJson<AuthUserAccount>("/api/admin/auth/me", token);
}

export async function changeAdminPassword(
  token: string,
  current_password: string,
  new_password: string,
): Promise<{ ok: boolean }> {
  return authedJson("/api/admin/auth/change-password", token, {
    method: "POST",
    body: JSON.stringify({ current_password, new_password }),
  });
}

export async function registerInternalUser(
  token: string,
  input: { name: string; email: string; password: string; role: string },
): Promise<AuthUserAccount> {
  return authedJson("/api/admin/auth/register", token, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

// ---------------------------------------------------------------------------
// Phase 2: Public Oprec & Portal Pendaftar Client API
// ---------------------------------------------------------------------------

export async function getPendaftaranStatusClient(): Promise<PendaftaranStatus> {
  return fetchJson<PendaftaranStatus>("/api/pendaftaran/status");
}

export async function registerPendaftar(
  input: RegisterPendaftarInput,
): Promise<RegisterPendaftarResult> {
  return fetchJson<RegisterPendaftarResult>("/api/pendaftaran", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
}

export async function getPendaftarDashboard(token: string): Promise<PendaftarDashboard> {
  return authedJson("/api/pendaftar/dashboard", token);
}

export async function patchPendaftarProfile(
  token: string,
  input: {
    nama_lengkap?: string;
    nim?: string;
    jurusan?: string;
    no_hp?: string;
    alasan_bergabung?: string;
  },
): Promise<PendaftarItem> {
  return authedJson("/api/pendaftar/profile", token, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}

export async function uploadPendaftarBerkas(
  token: string,
  jenis: "foto" | "cv",
  file: File,
): Promise<{ pendaftar: PendaftarItem; file: FileRecord }> {
  const fd = new FormData();
  fd.append("jenis", jenis);
  fd.append("file", file);
  return uploadMultipart("/api/pendaftar/berkas", token, fd);
}

export async function changePendaftarPassword(
  token: string,
  current_password: string,
  new_password: string,
): Promise<{ ok: boolean }> {
  return authedJson("/api/pendaftar/change-password", token, {
    method: "POST",
    body: JSON.stringify({ current_password, new_password }),
  });
}

export async function logoutPendaftar(token: string): Promise<{ ok: boolean }> {
  return authedJson("/api/pendaftar/logout", token, { method: "POST" });
}

// ---------------------------------------------------------------------------
// Phase 2: Admin Organisasi, Pengurus Me & Oprec API
// ---------------------------------------------------------------------------

export async function uploadAdminFile(
  token: string,
  options: {
    file: File;
    visibility?: "umum" | "keuangan" | "publik";
    entity_type?: string;
    entity_id?: number;
  },
): Promise<FileRecord> {
  const fd = new FormData();
  fd.append("visibility", options.visibility ?? "umum");
  fd.append("entity_type", options.entity_type ?? "umum");
  fd.append("entity_id", String(options.entity_id ?? 0));
  fd.append("file", options.file);
  return uploadMultipart("/api/admin/files", token, fd);
}

export async function listAdminFiles(token: string): Promise<FileRecord[]> {
  return authedJson("/api/admin/files", token);
}

export async function getRingkasanOrganisasi(token: string): Promise<RingkasanOrganisasi> {
  return authedJson("/api/admin/organisasi/ringkasan", token);
}

export async function getAdminProfil(token: string): Promise<ProfilOrganisasi> {
  return authedJson("/api/admin/organisasi/profil", token);
}

export async function patchAdminProfil(
  token: string,
  input: ProfilOrganisasiPatch,
): Promise<ProfilOrganisasi> {
  return authedJson("/api/admin/organisasi/profil", token, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}

export async function listAdminJabatan(token: string): Promise<JabatanItem[]> {
  return authedJson("/api/admin/jabatan", token);
}

export async function createAdminJabatan(
  token: string,
  input: { nama_jabatan: string; urutan: number },
): Promise<JabatanItem> {
  return authedJson("/api/admin/jabatan", token, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function patchAdminJabatan(
  token: string,
  id: number,
  input: { nama_jabatan?: string; urutan?: number },
): Promise<JabatanItem> {
  return authedJson(`/api/admin/jabatan/${id}`, token, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}

export async function deleteAdminJabatan(
  token: string,
  id: number,
): Promise<{ deleted?: boolean; ok?: boolean }> {
  return authedJson(`/api/admin/jabatan/${id}`, token, { method: "DELETE" });
}

export async function listAdminDivisi(token: string): Promise<DivisiItem[]> {
  return authedJson("/api/admin/divisi", token);
}

export async function createAdminDivisi(
  token: string,
  input: {
    nama_divisi: string;
    kategori: "bidang" | "divisi";
    deskripsi: string;
    logo_file_id?: number | null;
  },
): Promise<DivisiItem> {
  return authedJson("/api/admin/divisi", token, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function patchAdminDivisi(
  token: string,
  id: number,
  input: {
    nama_divisi?: string;
    kategori?: "bidang" | "divisi";
    deskripsi?: string;
    logo_file_id?: number | null;
  },
): Promise<DivisiItem> {
  return authedJson(`/api/admin/divisi/${id}`, token, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}

export async function deleteAdminDivisi(
  token: string,
  id: number,
): Promise<{ deleted?: boolean; ok?: boolean }> {
  return authedJson(`/api/admin/divisi/${id}`, token, { method: "DELETE" });
}

export async function listAdminPengurus(
  token: string,
  filters: { divisi_id?: number; jabatan_id?: number; q?: string } = {},
): Promise<PengurusAdminItem[]> {
  const params = new URLSearchParams();
  if (filters.divisi_id) params.set("divisi_id", String(filters.divisi_id));
  if (filters.jabatan_id) params.set("jabatan_id", String(filters.jabatan_id));
  if (filters.q?.trim()) params.set("q", filters.q.trim());
  const qs = params.toString();
  return authedJson(`/api/admin/pengurus${qs ? `?${qs}` : ""}`, token);
}

export async function createAdminPengurus(
  token: string,
  input: CreatePengurusInput,
): Promise<PengurusAdminItem> {
  return authedJson("/api/admin/pengurus", token, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function patchAdminPengurus(
  token: string,
  id: number,
  input: PatchPengurusInput,
): Promise<PengurusAdminItem> {
  return authedJson(`/api/admin/pengurus/${id}`, token, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}

export async function deleteAdminPengurus(
  token: string,
  id: number,
): Promise<{ deleted?: boolean; ok?: boolean }> {
  return authedJson(`/api/admin/pengurus/${id}`, token, { method: "DELETE" });
}

export async function promoteAdminPengurus(
  token: string,
  id: number,
  role = "sekum",
): Promise<PengurusAdminItem> {
  return authedJson(`/api/admin/pengurus/${id}/promote`, token, {
    method: "PATCH",
    body: JSON.stringify({ role }),
  });
}

export async function getPengurusMe(token: string): Promise<PengurusAdminItem> {
  return authedJson("/api/admin/pengurus/me", token);
}

export async function patchPengurusMe(
  token: string,
  input: PatchPengurusMeInput,
): Promise<PengurusAdminItem> {
  return authedJson("/api/admin/pengurus/me", token, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}

export async function listAdminArtikel(token: string): Promise<ArtikelSummary[]> {
  return authedJson("/api/admin/artikel?limit=100", token);
}

export async function getAdminArtikel(token: string, id: number): Promise<ArtikelDetail> {
  return authedJson(`/api/admin/artikel/${id}`, token);
}

export async function createAdminArtikel(
  token: string,
  input: ArtikelInput,
): Promise<ArtikelDetail> {
  return authedJson("/api/admin/artikel", token, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function patchAdminArtikel(
  token: string,
  id: number,
  input: ArtikelInput,
): Promise<ArtikelDetail> {
  return authedJson(`/api/admin/artikel/${id}`, token, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}

export async function deleteAdminArtikel(
  token: string,
  id: number,
): Promise<{ deleted?: boolean; ok?: boolean }> {
  return authedJson(`/api/admin/artikel/${id}`, token, { method: "DELETE" });
}

export async function listAdminPendaftar(
  token: string,
  filters: { status?: string; q?: string } = {},
): Promise<PendaftarItem[]> {
  const params = new URLSearchParams();
  if (filters.status) params.set("status", filters.status);
  if (filters.q?.trim()) params.set("q", filters.q.trim());
  const qs = params.toString();
  return authedJson(`/api/admin/pendaftar${qs ? `?${qs}` : ""}`, token);
}

export async function getAdminPendaftar(token: string, id: number): Promise<PendaftarItem> {
  return authedJson(`/api/admin/pendaftar/${id}`, token);
}

export async function patchAdminPendaftarStatus(
  token: string,
  id: number,
  status: PendaftarStatus,
): Promise<PendaftarItem> {
  return authedJson(`/api/admin/pendaftar/${id}/status`, token, {
    method: "PATCH",
    body: JSON.stringify({ status }),
  });
}

export async function deleteAdminPendaftar(
  token: string,
  id: number,
): Promise<{ deleted?: boolean; ok?: boolean }> {
  return authedJson(`/api/admin/pendaftar/${id}`, token, { method: "DELETE" });
}

// ---------------------------------------------------------------------------
// Phase 2: Unified Admin — Dashboard, Users, Inquiries, Proker, Kegiatan
// ---------------------------------------------------------------------------

export async function getAdminDashboard(token: string): Promise<AdminDashboardSummary> {
  return authedJson("/api/admin/dashboard", token);
}

export async function getAdminKalender(token: string, bulan: string): Promise<KegiatanItem[]> {
  return authedJson(`/api/admin/dashboard/kalender?bulan=${encodeURIComponent(bulan)}`, token);
}

export async function listAdminUsers(token: string): Promise<AuthUserAccount[]> {
  return authedJson("/api/admin/users?limit=100", token);
}

export async function patchAdminUser(
  token: string,
  id: number,
  input: { role?: string; active?: boolean },
): Promise<AuthUserAccount> {
  return authedJson(`/api/admin/users/${id}`, token, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}

export async function listAdminInquiries(token: string): Promise<InquiryRecord[]> {
  return authedJson("/api/admin/inquiries?limit=100", token);
}

export async function listAdminProker(
  token: string,
  filters: { status?: string; q?: string } = {},
): Promise<ProkerItem[]> {
  const params = new URLSearchParams({ limit: "100" });
  if (filters.status) params.set("status", filters.status);
  if (filters.q?.trim()) params.set("q", filters.q.trim());
  return authedJson(`/api/admin/proker?${params.toString()}`, token);
}

export async function createAdminProker(
  token: string,
  input: {
    nama: string;
    deskripsi: string;
    penanggung_jawab: string;
    periode: string;
    status?: string;
  },
): Promise<ProkerItem> {
  return authedJson("/api/admin/proker", token, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function patchAdminProker(
  token: string,
  id: number,
  input: Partial<{
    nama: string;
    deskripsi: string;
    penanggung_jawab: string;
    periode: string;
    status: string;
  }>,
): Promise<ProkerItem> {
  return authedJson(`/api/admin/proker/${id}`, token, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}

export async function deleteAdminProker(
  token: string,
  id: number,
): Promise<{ ok?: boolean }> {
  return authedJson(`/api/admin/proker/${id}`, token, { method: "DELETE" });
}

export async function listAdminKegiatan(
  token: string,
  filters: { proker_id?: number; status?: string; q?: string; dari?: string; sampai?: string } = {},
): Promise<KegiatanItem[]> {
  const params = new URLSearchParams({ limit: "100" });
  if (filters.proker_id) params.set("proker_id", String(filters.proker_id));
  if (filters.status) params.set("status", filters.status);
  if (filters.q?.trim()) params.set("q", filters.q.trim());
  if (filters.dari) params.set("dari", filters.dari);
  if (filters.sampai) params.set("sampai", filters.sampai);
  return authedJson(`/api/admin/kegiatan?${params.toString()}`, token);
}

export async function createAdminKegiatan(
  token: string,
  input: {
    proker_id?: number | null;
    nama: string;
    tanggal: string;
    jam_mulai: string;
    jam_selesai: string;
    lokasi: string;
    penanggung_jawab: string;
    deskripsi: string;
    status?: string;
  },
): Promise<KegiatanItem> {
  return authedJson("/api/admin/kegiatan", token, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function patchAdminKegiatan(
  token: string,
  id: number,
  input: Partial<{
    proker_id: number | null;
    nama: string;
    tanggal: string;
    jam_mulai: string;
    jam_selesai: string;
    lokasi: string;
    penanggung_jawab: string;
    deskripsi: string;
    status: string;
  }>,
): Promise<KegiatanItem> {
  return authedJson(`/api/admin/kegiatan/${id}`, token, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}

export async function deleteAdminKegiatan(
  token: string,
  id: number,
): Promise<{ ok?: boolean }> {
  return authedJson(`/api/admin/kegiatan/${id}`, token, { method: "DELETE" });
}

// ---------------------------------------------------------------------------
// Phase 2: Sekum API (Persuratan, Template, Absensi/QR, Inventaris, Pedoman)
// ---------------------------------------------------------------------------

export async function listSuratMasuk(
  token: string,
  filters: { status?: string; q?: string; dari?: string; sampai?: string } = {},
): Promise<SuratMasukItem[]> {
  const params = new URLSearchParams({ limit: "100" });
  if (filters.status) params.set("status", filters.status);
  if (filters.q?.trim()) params.set("q", filters.q.trim());
  if (filters.dari) params.set("dari", filters.dari);
  if (filters.sampai) params.set("sampai", filters.sampai);
  return authedJson(`/api/admin/surat-masuk?${params.toString()}`, token);
}

export async function createSuratMasuk(
  token: string,
  input: {
    tanggal_terima: string;
    tanggal_surat?: string;
    pengirim: string;
    perihal: string;
    klasifikasi?: string;
    isi?: string;
    file_id?: number | null;
    status?: string;
  },
): Promise<SuratMasukItem> {
  return authedJson("/api/admin/surat-masuk", token, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function patchSuratMasuk(
  token: string,
  id: number,
  input: {
    pengirim?: string;
    perihal?: string;
    status?: string;
    klasifikasi?: string;
    isi?: string;
    file_id?: number | null;
  },
): Promise<SuratMasukItem> {
  return authedJson(`/api/admin/surat-masuk/${id}`, token, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}

export async function listDisposisi(token: string, suratMasukId: number): Promise<DisposisiItem[]> {
  return authedJson(`/api/admin/surat-masuk/${suratMasukId}/disposisi`, token);
}

export async function createDisposisi(
  token: string,
  suratMasukId: number,
  input: { tujuan: string; instruksi?: string; batas_waktu?: string },
): Promise<DisposisiItem> {
  return authedJson(`/api/admin/surat-masuk/${suratMasukId}/disposisi`, token, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function listSuratKeluar(
  token: string,
  filters: { status?: string; q?: string; dari?: string; sampai?: string } = {},
): Promise<SuratKeluarItem[]> {
  const params = new URLSearchParams({ limit: "100" });
  if (filters.status) params.set("status", filters.status);
  if (filters.q?.trim()) params.set("q", filters.q.trim());
  if (filters.dari) params.set("dari", filters.dari);
  if (filters.sampai) params.set("sampai", filters.sampai);
  return authedJson(`/api/admin/surat-keluar?${params.toString()}`, token);
}

export async function createSuratKeluar(
  token: string,
  input: {
    tanggal: string;
    tujuan: string;
    perihal: string;
    isi?: string;
    penandatangan?: string;
    template_id?: number | null;
    file_id?: number | null;
    status?: string;
  },
): Promise<SuratKeluarItem> {
  return authedJson("/api/admin/surat-keluar", token, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function patchSuratKeluar(
  token: string,
  id: number,
  input: {
    status?: string;
    isi?: string;
    penandatangan?: string;
    tujuan?: string;
    perihal?: string;
    file_id?: number | null;
  },
): Promise<SuratKeluarItem> {
  return authedJson(`/api/admin/surat-keluar/${id}`, token, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}

export async function getNomorSuratBerikutnya(
  token: string,
  jenis: "masuk" | "keluar" = "keluar",
  tanggal = "",
): Promise<{ jenis: string; nomor_berikutnya: string }> {
  const params = new URLSearchParams({ jenis });
  if (tanggal) params.set("tanggal", tanggal);
  return authedJson(`/api/admin/surat/nomor-berikutnya?${params.toString()}`, token);
}

export async function listTemplateSurat(token: string): Promise<TemplateSuratItem[]> {
  return authedJson("/api/admin/template-surat?limit=100", token);
}

export async function createTemplateSurat(
  token: string,
  input: { nama: string; jenis: string; isi: string },
): Promise<TemplateSuratItem> {
  return authedJson("/api/admin/template-surat", token, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function patchTemplateSurat(
  token: string,
  id: number,
  input: { nama?: string; jenis?: string; isi?: string },
): Promise<TemplateSuratItem> {
  return authedJson(`/api/admin/template-surat/${id}`, token, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}

export async function buatSuratDariTemplate(
  token: string,
  templateId: number,
  input: {
    tanggal: string;
    tujuan: string;
    perihal: string;
    penandatangan: string;
    variabel: Record<string, string>;
  },
): Promise<SuratKeluarItem> {
  return authedJson(`/api/admin/template-surat/${templateId}/buat-surat`, token, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function listAbsen(token: string, kegiatanId: number): Promise<AbsenItem[]> {
  return authedJson(`/api/admin/kegiatan/${kegiatanId}/absen`, token);
}

export async function createAbsen(
  token: string,
  kegiatanId: number,
  input: { nama: string; status: string; waktu?: string },
): Promise<AbsenItem> {
  return authedJson(`/api/admin/kegiatan/${kegiatanId}/absen`, token, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function patchAbsen(
  token: string,
  absenId: number,
  input: { status?: string; waktu?: string },
): Promise<AbsenItem> {
  return authedJson(`/api/admin/absen/${absenId}`, token, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}

export async function getPublicAbsenInfo(token: string): Promise<PublicAbsenInfo> {
  return fetchJson<PublicAbsenInfo>(`/api/absen/${encodeURIComponent(token)}`);
}

export async function submitPublicAbsen(
  token: string,
  input: { nama: string; status?: string },
): Promise<AbsenItem> {
  return fetchJson<AbsenItem>(`/api/absen/${encodeURIComponent(token)}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
}

export async function getRekapAbsen(token: string, kegiatanId: number): Promise<RekapAbsen> {
  return authedJson(`/api/admin/kegiatan/${kegiatanId}/absen/rekap`, token);
}

export async function getAbsenQr(token: string, kegiatanId: number): Promise<AbsenLink> {
  return authedJson(`/api/admin/kegiatan/${kegiatanId}/absen/qr`, token);
}

export async function createAbsenQr(
  token: string,
  kegiatanId: number,
  input: { tutup_setelah_jam?: number; regenerate?: boolean } = {},
): Promise<AbsenLink> {
  return authedJson(`/api/admin/kegiatan/${kegiatanId}/absen/qr`, token, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function listInventaris(
  token: string,
  filters: { kategori?: string; kondisi?: string; q?: string } = {},
): Promise<InventarisItem[]> {
  const params = new URLSearchParams({ limit: "100" });
  if (filters.kategori) params.set("kategori", filters.kategori);
  if (filters.kondisi) params.set("kondisi", filters.kondisi);
  if (filters.q?.trim()) params.set("q", filters.q.trim());
  return authedJson(`/api/admin/inventaris?${params.toString()}`, token);
}

export async function createInventaris(
  token: string,
  input: {
    kode: string;
    nama: string;
    kategori?: string;
    jumlah: number;
    kondisi?: string;
    lokasi?: string;
    tanggal_perolehan?: string;
    sumber_dana?: string;
  },
): Promise<InventarisItem> {
  return authedJson("/api/admin/inventaris", token, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function patchInventaris(
  token: string,
  id: number,
  input: Partial<{
    nama: string;
    kategori: string;
    jumlah: number;
    kondisi: string;
    lokasi: string;
  }>,
): Promise<InventarisItem> {
  return authedJson(`/api/admin/inventaris/${id}`, token, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}

export async function pinjamInventaris(
  token: string,
  id: number,
  jumlah: number,
  keterangan = "",
): Promise<InventarisItem> {
  return authedJson(`/api/admin/inventaris/${id}/peminjaman`, token, {
    method: "POST",
    body: JSON.stringify({ jumlah, keterangan }),
  });
}

export async function kembaliInventaris(
  token: string,
  id: number,
  jumlah: number,
  keterangan = "",
): Promise<InventarisItem> {
  return authedJson(`/api/admin/inventaris/${id}/pengembalian`, token, {
    method: "POST",
    body: JSON.stringify({ jumlah, keterangan }),
  });
}

export async function riwayatInventaris(
  token: string,
  id: number,
): Promise<InventarisRiwayatItem[]> {
  return authedJson(`/api/admin/inventaris/${id}/riwayat`, token);
}

export async function listPedoman(token: string): Promise<PedomanItem[]> {
  return authedJson("/api/admin/pedoman?limit=100", token);
}

export async function createPedoman(
  token: string,
  input: { judul: string; kategori?: string; file_id?: number | null; tanggal_berlaku?: string },
): Promise<PedomanItem> {
  return authedJson("/api/admin/pedoman", token, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function patchPedoman(
  token: string,
  id: number,
  input: { judul?: string; kategori?: string; file_id?: number | null; tanggal_berlaku?: string },
): Promise<PedomanItem> {
  return authedJson(`/api/admin/pedoman/${id}`, token, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}

export async function versiBaruPedoman(
  token: string,
  id: number,
  input: { judul?: string; kategori?: string; file_id?: number | null; tanggal_berlaku?: string },
): Promise<PedomanItem> {
  return authedJson(`/api/admin/pedoman/${id}/versi-baru`, token, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

// ---------------------------------------------------------------------------
// Phase 2: Bendum API (Kas, RAB, Arsip, OFA, SPJ, Laporan)
// ---------------------------------------------------------------------------

export async function listKas(token: string): Promise<KasItem[]> {
  return authedJson("/api/admin/kas?limit=100", token);
}

export async function getKasSaldo(token: string): Promise<SaldoKas> {
  return authedJson("/api/admin/kas/saldo", token);
}

export async function createKas(
  token: string,
  input: {
    tanggal: string;
    jenis: "masuk" | "keluar";
    jumlah: number;
    kategori: string;
    proker_id?: number | null;
    rab_item_id?: number | null;
    keterangan?: string;
    bukti_file_id?: number | null;
  },
): Promise<KasItem> {
  return authedJson("/api/admin/kas", token, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function batalKas(token: string, id: number, alasan: string): Promise<KasItem> {
  return authedJson(`/api/admin/kas/${id}/batal`, token, {
    method: "POST",
    body: JSON.stringify({ alasan }),
  });
}

export async function getRabByProker(token: string, prokerId: number): Promise<RabRecord> {
  return authedJson(`/api/admin/proker/${prokerId}/rab`, token);
}

export async function createRab(
  token: string,
  prokerId: number,
  input: { judul: string; catatan?: string },
): Promise<RabRecord> {
  return authedJson(`/api/admin/proker/${prokerId}/rab`, token, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function addRabItem(
  token: string,
  rabId: number,
  input: { uraian: string; volume: number; satuan: string; harga_satuan: number },
): Promise<RabRecord> {
  return authedJson(`/api/admin/rab/${rabId}/item`, token, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function deleteRabItem(token: string, itemId: number): Promise<RabRecord> {
  return authedJson(`/api/admin/rab/item/${itemId}`, token, { method: "DELETE" });
}

export async function ajukanRab(token: string, rabId: number): Promise<RabRecord> {
  return authedJson(`/api/admin/rab/${rabId}/ajukan`, token, { method: "POST" });
}

export async function setujuiRab(token: string, rabId: number): Promise<RabRecord> {
  return authedJson(`/api/admin/rab/${rabId}/setujui`, token, { method: "POST" });
}

export async function tolakRab(token: string, rabId: number, alasan: string): Promise<RabRecord> {
  return authedJson(`/api/admin/rab/${rabId}/tolak`, token, {
    method: "POST",
    body: JSON.stringify({ alasan }),
  });
}

export async function listArsip(token: string): Promise<ArsipItem[]> {
  return authedJson("/api/admin/arsip?limit=100", token);
}

export async function createArsip(
  token: string,
  input: { judul: string; kategori?: string; proker_id?: number | null; file_id?: number | null },
): Promise<ArsipItem> {
  return authedJson("/api/admin/arsip", token, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function listOfaMasuk(token: string): Promise<OfaMasukItem[]> {
  return authedJson("/api/admin/ofa/pemasukan?limit=100", token);
}

export async function createOfaMasuk(
  token: string,
  input: { tanggal: string; sumber: string; jumlah: number; keterangan?: string },
): Promise<OfaMasukItem> {
  return authedJson("/api/admin/ofa/pemasukan", token, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function listOfaBagi(token: string): Promise<OfaBagiItem[]> {
  return authedJson("/api/admin/ofa/pembagian?limit=100", token);
}

export async function createOfaBagi(
  token: string,
  input: {
    tanggal: string;
    penerima: string;
    proker_id?: number | null;
    mode: "nominal" | "persen";
    persen?: number | null;
    jumlah?: number | null;
    keterangan?: string;
  },
): Promise<OfaBagiItem> {
  return authedJson("/api/admin/ofa/pembagian", token, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function patchOfaBagi(
  token: string,
  id: number,
  status: string,
): Promise<OfaBagiItem> {
  return authedJson(`/api/admin/ofa/pembagian/${id}`, token, {
    method: "PATCH",
    body: JSON.stringify({ status }),
  });
}

export async function getOfaRekap(token: string): Promise<OfaRekap> {
  return authedJson("/api/admin/ofa/rekap", token);
}

export async function listOfaAturan(token: string): Promise<OfaAturan[]> {
  return authedJson("/api/admin/ofa/aturan", token);
}

export async function createOfaAturan(
  token: string,
  input: { nama: string; keterangan?: string; items: OfaAturanItem[] },
): Promise<OfaAturan> {
  return authedJson("/api/admin/ofa/aturan", token, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function deleteOfaAturan(
  token: string,
  id: number,
): Promise<{ deleted?: boolean }> {
  return authedJson(`/api/admin/ofa/aturan/${id}`, token, { method: "DELETE" });
}

export async function terapkanOfaAturan(
  token: string,
  id: number,
  input: { tanggal: string; keterangan?: string },
): Promise<OfaBagiItem[]> {
  return authedJson(`/api/admin/ofa/aturan/${id}/terapkan`, token, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function listSpj(token: string): Promise<SpjItem[]> {
  return authedJson("/api/admin/spj?limit=100", token);
}

export async function generateSpj(
  token: string,
  prokerId: number,
  periode: string,
): Promise<SpjItem> {
  return authedJson(`/api/admin/proker/${prokerId}/spj`, token, {
    method: "POST",
    body: JSON.stringify({ periode }),
  });
}

export async function setujuiSpj(token: string, id: number): Promise<SpjItem> {
  return authedJson(`/api/admin/spj/${id}/setujui`, token, { method: "POST" });
}

export async function getLaporanProker(token: string, prokerId: number): Promise<LaporanProker> {
  return authedJson(`/api/admin/laporan/proker/${prokerId}`, token);
}

export async function getLaporanBendahara(
  token: string,
  dari = "",
  sampai = "",
): Promise<LaporanBendahara> {
  const params = new URLSearchParams();
  if (dari) params.set("dari", dari);
  if (sampai) params.set("sampai", sampai);
  const qs = params.toString();
  return authedJson(`/api/admin/laporan/bendahara${qs ? `?${qs}` : ""}`, token);
}
