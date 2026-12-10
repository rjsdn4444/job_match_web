import { type ApiKeyCtx, type Env, HttpError, type SessionCtx, now, sha256Hex, uuid } from "./lib";

// ---------------------------------------------------------------------------
// 화면 로그인: Cloudflare Access(이메일 일회용 코드)가 앞단에서 막고,
// Worker는 Access가 붙여 주는 JWT를 다시 검증한다. 비밀번호는 어디에도 저장하지 않는다.
// ---------------------------------------------------------------------------

interface Jwk extends JsonWebKey {
  kid: string;
}
let certCache: { at: number; keys: Jwk[] } | null = null;

async function accessKeys(env: Env): Promise<Jwk[]> {
  if (certCache && Date.now() - certCache.at < 10 * 60 * 1000) return certCache.keys;
  const res = await fetch(`https://${env.ACCESS_TEAM_DOMAIN}/cdn-cgi/access/certs`);
  if (!res.ok) throw new HttpError(503, "Access 인증서를 가져오지 못했습니다.");
  const body = (await res.json()) as { keys: Jwk[] };
  certCache = { at: Date.now(), keys: body.keys };
  return body.keys;
}

function b64urlToBytes(s: string): Uint8Array {
  const b64 = s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4);
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
}

async function verifyAccessJwt(token: string, env: Env): Promise<string> {
  const parts = token.split(".");
  if (parts.length !== 3) throw new HttpError(401, "로그인이 필요합니다.");
  const [h, p, sig] = parts;
  const header = JSON.parse(new TextDecoder().decode(b64urlToBytes(h))) as { kid?: string; alg?: string };
  if (header.alg !== "RS256") throw new HttpError(401, "지원하지 않는 토큰입니다.");
  const jwk = (await accessKeys(env)).find((k) => k.kid === header.kid);
  if (!jwk) throw new HttpError(401, "토큰 서명 키를 찾을 수 없습니다.");
  const key = await crypto.subtle.importKey("jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, [
    "verify",
  ]);
  const ok = await crypto.subtle.verify(
    "RSASSA-PKCS1-v1_5",
    key,
    b64urlToBytes(sig),
    new TextEncoder().encode(`${h}.${p}`),
  );
  if (!ok) throw new HttpError(401, "토큰 서명이 올바르지 않습니다.");
  const payload = JSON.parse(new TextDecoder().decode(b64urlToBytes(p))) as {
    aud?: string | string[];
    exp?: number;
    iss?: string;
    email?: string;
  };
  const aud = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
  if (!aud.includes(env.ACCESS_AUD)) throw new HttpError(401, "다른 애플리케이션의 토큰입니다.");
  if (!payload.exp || payload.exp * 1000 < Date.now()) throw new HttpError(401, "로그인이 만료되었습니다.");
  if (payload.iss !== `https://${env.ACCESS_TEAM_DOMAIN}`) throw new HttpError(401, "토큰 발급자가 다릅니다.");
  if (!payload.email) throw new HttpError(401, "이메일 정보가 없는 토큰입니다.");
  return payload.email.toLowerCase();
}

function cookie(req: Request, name: string): string | null {
  const raw = req.headers.get("cookie") ?? "";
  for (const part of raw.split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return v.join("=");
  }
  return null;
}

function allowedEmails(env: Env): string[] {
  return env.ALLOWED_EMAILS.split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

async function requestEmail(req: Request, env: Env): Promise<string> {
  if (env.AUTH_MODE === "dev") {
    // 로컬 개발 전용: .dev.vars 에서만 켜진다. 운영 설정(wrangler.jsonc)은 항상 access.
    const host = new URL(req.url).hostname;
    if (host !== "localhost" && host !== "127.0.0.1") throw new HttpError(403, "dev 인증은 로컬에서만 동작합니다.");
    if (!env.DEV_USER_EMAIL) throw new HttpError(500, "DEV_USER_EMAIL 이 비어 있습니다.");
    return env.DEV_USER_EMAIL.toLowerCase();
  }
  if (env.AUTH_MODE !== "access" || !env.ACCESS_TEAM_DOMAIN || !env.ACCESS_AUD)
    throw new HttpError(500, "Access 설정(ACCESS_TEAM_DOMAIN, ACCESS_AUD)이 비어 있습니다.");
  const token = req.headers.get("cf-access-jwt-assertion") ?? cookie(req, "CF_Authorization");
  if (!token) throw new HttpError(401, "로그인이 필요합니다.");
  return verifyAccessJwt(token, env);
}

/**
 * 로그인한 사용자를 찾고, 처음 보는 허용 이메일이면 사용자와 공유 workspace 멤버십을 만든다.
 * workspace는 하나만 두고 허용된 두 사람을 모두 같은 곳에 넣는다.
 */
export async function sessionAuth(req: Request, env: Env): Promise<SessionCtx> {
  const email = await requestEmail(req, env);
  const allowed = allowedEmails(env);
  if (!allowed.includes(email)) throw new HttpError(403, "허용되지 않은 이메일입니다.");

  const db = env.DB;
  // 대부분의 요청은 이미 가입된 사용자: 사용자와 workspace를 쿼리 한 번으로 찾는다 (DB 왕복 1회).
  const known = await db
    .prepare(
      `SELECT u.id AS user_id,
              (SELECT m.workspace_id FROM workspace_members m WHERE m.user_id = u.id ORDER BY m.created_at LIMIT 1) AS workspace_id
         FROM users u WHERE u.email = ?`,
    )
    .bind(email)
    .first<{ user_id: string; workspace_id: string | null }>();
  if (known?.workspace_id) return { kind: "session", userId: known.user_id, email, workspaceId: known.workspace_id };

  let user = known ? { id: known.user_id } : null;
  if (!user) {
    user = { id: uuid() };
    await db
      .prepare("INSERT INTO users (id, email, display_name, created_at) VALUES (?, ?, ?, ?) ON CONFLICT(email) DO NOTHING")
      .bind(user.id, email, email.split("@")[0], now())
      .run();
    user = (await db.prepare("SELECT id FROM users WHERE email = ?").bind(email).first<{ id: string }>())!;
  }

  const member = await db
    .prepare("SELECT workspace_id FROM workspace_members WHERE user_id = ? ORDER BY created_at LIMIT 1")
    .bind(user.id)
    .first<{ workspace_id: string }>();
  if (member) return { kind: "session", userId: user.id, email, workspaceId: member.workspace_id };

  let ws = await db.prepare("SELECT id FROM workspaces ORDER BY created_at LIMIT 1").first<{ id: string }>();
  let role: "owner" | "member" = "member";
  if (!ws) {
    ws = { id: uuid() };
    role = "owner";
    await db
      .prepare("INSERT INTO workspaces (id, name, created_at) VALUES (?, ?, ?)")
      .bind(ws.id, env.WORKSPACE_NAME || "PR 채용", now())
      .run();
  }
  await db
    .prepare(
      "INSERT INTO workspace_members (workspace_id, user_id, role, created_at) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING",
    )
    .bind(ws.id, user.id, role, now())
    .run();
  return { kind: "session", userId: user.id, email, workspaceId: ws.id };
}

// ---------------------------------------------------------------------------
// 자동 입력: workspace에 묶인 API 키. 공고 저장(jobs:write) 권한만 있다.
// ---------------------------------------------------------------------------

export const API_KEY_PREFIX = "prj_";

export function bearer(req: Request): string | null {
  const h = req.headers.get("authorization");
  if (!h?.toLowerCase().startsWith("bearer ")) return null;
  return h.slice(7).trim() || null;
}

export async function apiKeyAuth(token: string, env: Env): Promise<ApiKeyCtx> {
  if (!token.startsWith(API_KEY_PREFIX)) throw new HttpError(401, "API 키가 올바르지 않습니다.");
  const hash = await sha256Hex(token);
  const row = await env.DB.prepare(
    "SELECT id, workspace_id, scope FROM api_keys WHERE key_hash = ? AND revoked_at IS NULL",
  )
    .bind(hash)
    .first<{ id: string; workspace_id: string; scope: string }>();
  if (!row) throw new HttpError(401, "API 키가 올바르지 않거나 폐기되었습니다.");
  await env.DB.prepare("UPDATE api_keys SET last_used_at = ? WHERE id = ?").bind(now(), row.id).run();
  return { kind: "api_key", keyId: row.id, workspaceId: row.workspace_id, scope: row.scope };
}

export function generateApiKey(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  const b64 = btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  return API_KEY_PREFIX + b64;
}
