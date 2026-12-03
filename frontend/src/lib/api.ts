import type {
  AlertItem,
  EventItem,
  HomepagePayload,
  InquiryInput,
  InquiryRecord,
  NewsItem,
  ProgramItem,
  SearchResults,
  ShellPayload,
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
      const payload = (await res.json()) as { error?: string; fields?: string[] };
      if (payload?.error) message = payload.error;
      if (Array.isArray(payload?.fields)) fields = payload.fields;
    } catch {
      // Ignore non-JSON error body and keep HTTP status fallback.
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
