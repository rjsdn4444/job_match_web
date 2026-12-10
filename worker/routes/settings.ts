import { API_KEY_PREFIX, generateApiKey } from "../auth";
import { type Env, HttpError, type SessionCtx, json, now, optString, readJson, sha256Hex, uuid } from "../lib";

/** GET /api/me — 내 정보와 공유 workspace 멤버 */
export async function me(env: Env, ctx: SessionCtx) {
  const [user, ws, members] = await env.DB.batch([
    env.DB.prepare("SELECT id, email, display_name FROM users WHERE id = ?").bind(ctx.userId),
    env.DB.prepare("SELECT id, name FROM workspaces WHERE id = ?").bind(ctx.workspaceId),
    env.DB.prepare(
      `SELECT m.user_id, u.email, u.display_name, m.role FROM workspace_members m
       JOIN users u ON u.id = m.user_id WHERE m.workspace_id = ? ORDER BY m.created_at`,
    ).bind(ctx.workspaceId),
  ]);
  return json({
    user: user.results[0],
    workspace: ws.results[0],
    members: members.results,
    auth_mode: env.AUTH_MODE,
  });
}

/** PATCH /api/me — 표시 이름 변경 */
export async function patchMe(req: Request, env: Env, ctx: SessionCtx) {
  const b = await readJson(req);
  const name = optString(b.display_name, "display_name", 50);
  await env.DB.prepare("UPDATE users SET display_name = ? WHERE id = ?").bind(name, ctx.userId).run();
  return me(env, ctx);
}

/** GET /api/api-keys */
export async function listApiKeys(env: Env, ctx: SessionCtx) {
  const { results } = await env.DB.prepare(
    `SELECT id, name, key_prefix, scope, created_at, last_used_at, revoked_at FROM api_keys
     WHERE workspace_id = ? ORDER BY revoked_at IS NOT NULL, created_at DESC`,
  )
    .bind(ctx.workspaceId)
    .all();
  return json({ api_keys: results });
}

/** POST /api/api-keys — 발급. 원문은 이 응답에서 한 번만 돌려준다. */
export async function createApiKey(req: Request, env: Env, ctx: SessionCtx) {
  const b = await readJson(req);
  const name = optString(b.name, "name", 60) ?? "매일 아침 정리";
  const active = await env.DB.prepare("SELECT COUNT(*) AS n FROM api_keys WHERE workspace_id = ? AND revoked_at IS NULL")
    .bind(ctx.workspaceId)
    .first<{ n: number }>();
  if ((active?.n ?? 0) >= 10) throw new HttpError(400, "활성 키는 10개까지 둘 수 있습니다.");
  const key = generateApiKey();
  const id = uuid();
  await env.DB.prepare(
    `INSERT INTO api_keys (id, workspace_id, name, key_prefix, key_hash, scope, created_by, created_at)
     VALUES (?, ?, ?, ?, ?, 'jobs:write', ?, ?)`,
  )
    .bind(id, ctx.workspaceId, name, key.slice(0, API_KEY_PREFIX.length + 6), await sha256Hex(key), ctx.userId, now())
    .run();
  return json({ id, name, key }, 201);
}

/** DELETE /api/api-keys/:id — 폐기 (기록은 남긴다) */
export async function revokeApiKey(env: Env, ctx: SessionCtx, id: string) {
  const r = await env.DB.prepare(
    "UPDATE api_keys SET revoked_at = ? WHERE id = ? AND workspace_id = ? AND revoked_at IS NULL",
  )
    .bind(now(), id, ctx.workspaceId)
    .run();
  if (!r.meta.changes) throw new HttpError(404, "활성 키를 찾을 수 없습니다.");
  return json({ ok: true });
}

/** GET /api/export — workspace 데이터 JSON 백업 (첨부는 메타데이터만) */
export async function exportData(env: Env, ctx: SessionCtx) {
  const ws = ctx.workspaceId;
  const q = (sql: string) => env.DB.prepare(sql).bind(ws);
  const [workspace, members, jobs, apps, resumes, versions, cls, items, atts] = await env.DB.batch([
    q("SELECT * FROM workspaces WHERE id = ?"),
    q(
      `SELECT u.email, u.display_name, m.role, m.created_at FROM workspace_members m
       JOIN users u ON u.id = m.user_id WHERE m.workspace_id = ?`,
    ),
    q("SELECT * FROM job_postings WHERE workspace_id = ?"),
    q("SELECT * FROM applications WHERE workspace_id = ?"),
    q("SELECT * FROM resumes WHERE workspace_id = ?"),
    q("SELECT v.* FROM resume_versions v JOIN resumes r ON r.id = v.resume_id WHERE r.workspace_id = ?"),
    q("SELECT * FROM cover_letters WHERE workspace_id = ?"),
    q(
      `SELECT i.* FROM cover_letter_items i JOIN cover_letters c ON c.id = i.cover_letter_id
       WHERE c.workspace_id = ?`,
    ),
    q("SELECT id, application_id, resume_id, file_name, mime_type, size_bytes, created_at FROM attachments WHERE workspace_id = ?"),
  ]);
  const stamp = new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);
  return json(
    {
      exported_at: now(),
      format: "pr-job-manager/v1",
      workspace: workspace.results[0],
      members: members.results,
      job_postings: jobs.results,
      applications: apps.results,
      resumes: resumes.results,
      resume_versions: versions.results,
      cover_letters: cls.results,
      cover_letter_items: items.results,
      attachments: atts.results,
    },
    200,
    { "content-disposition": `attachment; filename="pr-jobs-backup-${stamp}.json"` },
  );
}
