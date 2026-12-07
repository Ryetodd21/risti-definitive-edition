// Runtime /api/* proxy reading process.env.API_INTERNAL_URL on each request so prebuilt .next builds are not pinned to build-time URLs.
// shortcut: buffers <=10 MiB proxy bodies in memory; stream Request.body with duplex if larger uploads are added
const MAX_PROXY_BODY_BYTES = 10 * 1024 * 1024;

const HOP_BY_HOP_REQ_HEADERS = new Set([
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
  "host",
  "content-length",
]);

const STRIP_RES_HEADERS = new Set([
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
  "content-encoding",
  "content-length",
]);

export const dynamic = "force-dynamic";

export function getBackendBaseUrl(): string {
  return (process.env.API_INTERNAL_URL?.trim() || "http://127.0.0.1:8080").replace(/\/+$/, "");
}

type RouteContext = { params: Promise<{ path: string[] }> };

export async function proxyApiRequest(req: Request, context: RouteContext): Promise<Response> {
  const { path } = await context.params;
  const incoming = new URL(req.url);
  const safePath = (path ?? []).map((seg) => encodeURIComponent(seg)).join("/");
  const target = `${getBackendBaseUrl()}/api/${safePath}${incoming.search}`;

  const headers = new Headers();
  req.headers.forEach((value, key) => {
    if (!HOP_BY_HOP_REQ_HEADERS.has(key.toLowerCase())) {
      headers.set(key, value);
    }
  });

  let body: ArrayBuffer | undefined;
  if (req.method !== "GET" && req.method !== "HEAD") {
    const contentLen = Number(req.headers.get("content-length") || "0");
    if (Number.isFinite(contentLen) && contentLen > MAX_PROXY_BODY_BYTES) {
      return Response.json(
        { error: "Payload terlalu besar untuk proxy." },
        { status: 413 },
      );
    }
    const buf = await req.arrayBuffer();
    if (buf.byteLength > MAX_PROXY_BODY_BYTES) {
      return Response.json(
        { error: "Payload terlalu besar untuk proxy." },
        { status: 413 },
      );
    }
    if (buf.byteLength > 0) {
      body = buf;
    }
  }

  try {
    const upstream = await fetch(target, {
      method: req.method,
      headers,
      body,
      cache: "no-store",
      redirect: "manual",
    });
    const outHeaders = new Headers();
    upstream.headers.forEach((value, key) => {
      if (!STRIP_RES_HEADERS.has(key.toLowerCase())) {
        outHeaders.append(key, value);
      }
    });
    return new Response(upstream.body, {
      status: upstream.status,
      statusText: upstream.statusText,
      headers: outHeaders,
    });
  } catch {
    return Response.json(
      { error: "Backend API tidak dapat dijangkau oleh proxy runtime." },
      { status: 502 },
    );
  }
}

export const GET = proxyApiRequest;
export const HEAD = proxyApiRequest;
export const POST = proxyApiRequest;
export const PUT = proxyApiRequest;
export const PATCH = proxyApiRequest;
export const DELETE = proxyApiRequest;
export const OPTIONS = proxyApiRequest;
