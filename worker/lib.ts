export interface Env {
  DB: D1Database;
  FILES: R2Bucket;
  ASSETS: Fetcher;
  AUTH_MODE: string;
  ACCESS_TEAM_DOMAIN: string;
  ACCESS_AUD: string;
  ALLOWED_EMAILS: string;
  WORKSPACE_NAME: string;
  DEV_USER_EMAIL?: string;
}

export interface SessionCtx {
  kind: "session";
  userId: string;
  email: string;
  workspaceId: string;
}
export interface ApiKeyCtx {
  kind: "api_key";
  keyId: string;
  workspaceId: string;
  scope: string;
}
export type AuthCtx = SessionCtx | ApiKeyCtx;

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
    public details?: unknown,
  ) {
    super(message);
  }
}

export const json = (data: unknown, status = 200, headers: HeadersInit = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers },
  });

export const now = () => new Date().toISOString();
export const uuid = () => crypto.randomUUID();

export async function readJson<T = Record<string, unknown>>(req: Request): Promise<T> {
  try {
    const body = await req.json();
    if (body === null || typeof body !== "object") throw new Error();
    return body as T;
  } catch {
    throw new HttpError(400, "JSON 본문이 올바르지 않습니다.");
  }
}

export function parseJsonArray(v: unknown): string[] {
  if (typeof v !== "string") return [];
  try {
    const a = JSON.parse(v);
    return Array.isArray(a) ? a.map(String) : [];
  } catch {
    return [];
  }
}

export function parseJsonObject<T>(v: unknown, fallback: T): T {
  if (typeof v !== "string") return fallback;
  try {
    return JSON.parse(v) as T;
  } catch {
    return fallback;
  }
}

export async function sha256Hex(text: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// ---- 입력 검증 도우미 ----

export function optString(v: unknown, field: string, max = 2000): string | null {
  if (v === undefined || v === null || v === "") return null;
  if (typeof v !== "string") throw new HttpError(400, `${field} 는 문자열이어야 합니다.`);
  const t = v.trim();
  if (t.length > max) throw new HttpError(400, `${field} 가 너무 깁니다 (최대 ${max}자).`);
  return t || null;
}

export function reqString(v: unknown, field: string, max = 500): string {
  const s = optString(v, field, max);
  if (!s) throw new HttpError(400, `${field} 는 필수입니다.`);
  return s;
}

export function optInt(v: unknown, field: string, min?: number, max?: number): number | null {
  if (v === undefined || v === null || v === "") return null;
  const n = typeof v === "string" ? Number(v) : v;
  if (typeof n !== "number" || !Number.isInteger(n)) throw new HttpError(400, `${field} 는 정수여야 합니다.`);
  if ((min !== undefined && n < min) || (max !== undefined && n > max))
    throw new HttpError(400, `${field} 는 ${min}~${max} 사이여야 합니다.`);
  return n;
}

export function optEnum<T extends string>(v: unknown, field: string, values: readonly T[]): T | null {
  if (v === undefined || v === null || v === "") return null;
  if (typeof v !== "string" || !values.includes(v as T))
    throw new HttpError(400, `${field} 값은 ${values.join(", ")} 중 하나여야 합니다.`);
  return v as T;
}

export function stringArray(v: unknown, field: string, maxItems = 50): string[] {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v)) throw new HttpError(400, `${field} 는 문자열 배열이어야 합니다.`);
  if (v.length > maxItems) throw new HttpError(400, `${field} 항목이 너무 많습니다.`);
  return v.map((x) => String(x).trim()).filter(Boolean);
}

/** 날짜/일시 문자열을 UTC ISO로. "2026-12-17" 같은 날짜만 오면 한국 시간 23:59로 본다. */
export function optDate(v: unknown, field: string): string | null {
  const s = optString(v, field, 64);
  if (!s) return null;
  const input = /^\d{4}-\d{2}-\d{2}$/.test(s) ? `${s}T23:59:00+09:00` : s;
  const d = new Date(input);
  if (Number.isNaN(d.getTime())) throw new HttpError(400, `${field} 날짜 형식이 올바르지 않습니다.`);
  return d.toISOString();
}
