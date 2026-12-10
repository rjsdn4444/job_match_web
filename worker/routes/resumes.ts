import { DOC_STATUSES, EMPTY_RESUME, type Resume, type ResumeContent } from "../../shared/types";
import {
  type Env,
  HttpError,
  type SessionCtx,
  json,
  now,
  optEnum,
  optInt,
  optString,
  parseJsonObject,
  readJson,
  uuid,
} from "../lib";
import { listAttachments } from "./attachments";

/** 자동 저장 때는 마지막 스냅샷이 이 시간보다 오래됐을 때만 새 버전을 남긴다. */
const AUTO_SNAPSHOT_INTERVAL_MS = 10 * 60 * 1000;

type Row = Record<string, unknown>;

function rowToResume(r: Row): Resume {
  return {
    id: r.id as string,
    application_id: (r.application_id as string) ?? null,
    title: r.title as string,
    content: parseJsonObject<ResumeContent>(r.content, EMPTY_RESUME),
    status: r.status as Resume["status"],
    created_at: r.created_at as string,
    updated_at: r.updated_at as string,
    company_name: (r.company_name as string) ?? null,
    job_title: (r.job_title as string) ?? null,
  };
}

const RESUME_SELECT = `
  SELECT r.*, j.company_name, j.title AS job_title, j.id AS job_posting_id
  FROM resumes r
  LEFT JOIN applications a ON a.id = r.application_id
  LEFT JOIN job_postings j ON j.id = a.job_posting_id`;

async function loadResume(env: Env, ctx: SessionCtx, id: string) {
  const row = await env.DB.prepare(`${RESUME_SELECT} WHERE r.id = ? AND r.workspace_id = ?`)
    .bind(id, ctx.workspaceId)
    .first<Row>();
  if (!row) throw new HttpError(404, "이력서를 찾을 수 없습니다.");
  return { resume: rowToResume(row), jobPostingId: (row.job_posting_id as string) ?? null };
}

/** 현재 이력서 내용을 새 버전으로 남긴다. */
export async function snapshotResume(env: Env, ctx: SessionCtx, resumeId: string, submitted: boolean) {
  const r = await env.DB.prepare("SELECT content FROM resumes WHERE id = ?").bind(resumeId).first<{ content: string }>();
  if (!r) return;
  const last = await env.DB.prepare("SELECT COALESCE(MAX(version_no), 0) AS n FROM resume_versions WHERE resume_id = ?")
    .bind(resumeId)
    .first<{ n: number }>();
  await env.DB.prepare(
    `INSERT INTO resume_versions (id, resume_id, version_no, content, is_submitted, created_by, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(uuid(), resumeId, (last?.n ?? 0) + 1, r.content, submitted ? 1 : 0, ctx.userId, now())
    .run();
}

function validateContent(v: unknown): ResumeContent {
  if (!v || typeof v !== "object" || Array.isArray(v)) throw new HttpError(400, "content 는 객체여야 합니다.");
  const c = v as Record<string, unknown>;
  const strs = (x: unknown) => (Array.isArray(x) ? x.map(String) : []);
  const careers = Array.isArray(c.careers) ? c.careers : [];
  const out: ResumeContent = {
    summary: typeof c.summary === "string" ? c.summary : "",
    careers: careers.map((k) => {
      const o = (k ?? {}) as Record<string, unknown>;
      return {
        company: String(o.company ?? ""),
        role: String(o.role ?? ""),
        period: String(o.period ?? ""),
        achievements: strs(o.achievements),
      };
    }),
    skills: strs(c.skills),
    certifications: strs(c.certifications),
    links: strs(c.links),
  };
  if (JSON.stringify(out).length > 200_000) throw new HttpError(400, "이력서 내용이 너무 깁니다.");
  return out;
}

/** GET /api/resumes */
export async function listResumes(env: Env, ctx: SessionCtx) {
  const { results } = await env.DB.prepare(
    `${RESUME_SELECT} WHERE r.workspace_id = ? ORDER BY r.application_id IS NOT NULL, r.updated_at DESC`,
  )
    .bind(ctx.workspaceId)
    .all<Row>();
  return json({
    resumes: results.map((r) => {
      const { content: _c, ...rest } = rowToResume(r);
      return { ...rest, job_posting_id: (r.job_posting_id as string) ?? null };
    }),
  });
}

/** POST /api/resumes — 기본 이력서 만들기 (workspace에 하나) */
export async function createBaseResume(req: Request, env: Env, ctx: SessionCtx) {
  const exists = await env.DB.prepare("SELECT id FROM resumes WHERE workspace_id = ? AND application_id IS NULL LIMIT 1")
    .bind(ctx.workspaceId)
    .first<{ id: string }>();
  if (exists) throw new HttpError(409, "기본 이력서가 이미 있습니다.", { id: exists.id });
  const b = await req.json<Record<string, unknown>>().catch(() => ({}) as Record<string, unknown>);
  const id = uuid();
  const ts = now();
  const content = b.content ? validateContent(b.content) : EMPTY_RESUME;
  await env.DB.prepare(
    `INSERT INTO resumes (id, workspace_id, application_id, title, content, status, created_at, updated_at)
     VALUES (?, ?, NULL, ?, ?, 'draft', ?, ?)`,
  )
    .bind(id, ctx.workspaceId, optString(b.title, "title", 200) ?? "기본 이력서", JSON.stringify(content), ts, ts)
    .run();
  await snapshotResume(env, ctx, id, false);
  return json({ id }, 201);
}

async function versionsOf(env: Env, resumeId: string) {
  const { results } = await env.DB.prepare(
    `SELECT v.id, v.version_no, v.is_submitted, v.created_at, u.email AS created_by_email
     FROM resume_versions v LEFT JOIN users u ON u.id = v.created_by
     WHERE v.resume_id = ? ORDER BY v.version_no DESC`,
  )
    .bind(resumeId)
    .all<Row>();
  return results.map((v) => ({ ...v, is_submitted: v.is_submitted === 1 }));
}

/** GET /api/resumes/:id */
export async function getResume(env: Env, ctx: SessionCtx, id: string) {
  const { resume, jobPostingId } = await loadResume(env, ctx, id);
  return json({
    resume,
    job_posting_id: jobPostingId,
    versions: await versionsOf(env, id),
    attachments: await listAttachments(env, ctx.workspaceId, { resumeId: id }),
  });
}

/**
 * PUT /api/resumes/:id — 저장. { title?, content?, status?, snapshot? }
 * 화면의 자동 저장은 snapshot 없이 보내고, "버전 저장" 버튼은 snapshot: true 로 보낸다.
 * 제출본(submitted)은 편집할 수 없다.
 */
export async function putResume(req: Request, env: Env, ctx: SessionCtx, id: string) {
  const { resume } = await loadResume(env, ctx, id);
  if (resume.status === "submitted") throw new HttpError(409, "제출본은 잠겨 있어 편집할 수 없습니다.");
  const b = await readJson(req);
  const title = optString(b.title, "title", 200) ?? resume.title;
  const content = b.content !== undefined ? validateContent(b.content) : resume.content;
  const status = optEnum(b.status, "status", DOC_STATUSES) ?? resume.status;
  const contentChanged = JSON.stringify(content) !== JSON.stringify(resume.content);

  await env.DB.prepare("UPDATE resumes SET title = ?, content = ?, status = ?, updated_at = ? WHERE id = ?")
    .bind(title, JSON.stringify(content), status, now(), id)
    .run();

  let snapshot = b.snapshot === true || status === "submitted";
  if (!snapshot && contentChanged) {
    const last = await env.DB.prepare("SELECT MAX(created_at) AS t FROM resume_versions WHERE resume_id = ?")
      .bind(id)
      .first<{ t: string | null }>();
    snapshot = !last?.t || Date.now() - new Date(last.t).getTime() > AUTO_SNAPSHOT_INTERVAL_MS;
  }
  if (snapshot) await snapshotResume(env, ctx, id, status === "submitted");
  return getResume(env, ctx, id);
}

/** GET /api/resumes/:id/versions/:no — 그 버전의 전체 스냅샷 */
export async function getResumeVersion(env: Env, ctx: SessionCtx, id: string, no: string) {
  await loadResume(env, ctx, id);
  const v = await env.DB.prepare("SELECT * FROM resume_versions WHERE resume_id = ? AND version_no = ?")
    .bind(id, optInt(no, "version_no", 1))
    .first<Row>();
  if (!v) throw new HttpError(404, "버전을 찾을 수 없습니다.");
  return json({
    version_no: v.version_no,
    is_submitted: v.is_submitted === 1,
    created_at: v.created_at,
    content: parseJsonObject(v.content, EMPTY_RESUME),
  });
}

/** POST /api/resumes/:id/restore { version_no } — 그 버전 내용으로 되돌린다 (되돌리기 전 상태도 버전으로 남김) */
export async function restoreResume(req: Request, env: Env, ctx: SessionCtx, id: string) {
  const { resume } = await loadResume(env, ctx, id);
  if (resume.status === "submitted") throw new HttpError(409, "제출본은 잠겨 있습니다. 새 복사본에서 작업하세요.");
  const b = await readJson(req);
  const v = await env.DB.prepare("SELECT content FROM resume_versions WHERE resume_id = ? AND version_no = ?")
    .bind(id, optInt(b.version_no, "version_no", 1))
    .first<{ content: string }>();
  if (!v) throw new HttpError(404, "버전을 찾을 수 없습니다.");
  await snapshotResume(env, ctx, id, false);
  await env.DB.prepare("UPDATE resumes SET content = ?, updated_at = ? WHERE id = ?").bind(v.content, now(), id).run();
  await snapshotResume(env, ctx, id, false);
  return getResume(env, ctx, id);
}

/** POST /api/resumes/:id/duplicate — 제출본 등에서 새 초안 만들기 (기본 이력서로 쓰지 않고, 연결 없는 사본) */
export async function duplicateResume(env: Env, ctx: SessionCtx, id: string) {
  const { resume } = await loadResume(env, ctx, id);
  const newId = uuid();
  const ts = now();
  await env.DB.prepare(
    `INSERT INTO resumes (id, workspace_id, application_id, title, content, status, created_at, updated_at)
     VALUES (?, ?, NULL, ?, ?, 'draft', ?, ?)`,
  )
    .bind(newId, ctx.workspaceId, `${resume.title} 사본`, JSON.stringify(resume.content), ts, ts)
    .run();
  await snapshotResume(env, ctx, newId, false);
  return json({ id: newId }, 201);
}

/** DELETE /api/resumes/:id — 제출본은 지울 수 없다 */
export async function deleteResume(env: Env, ctx: SessionCtx, id: string) {
  const { resume } = await loadResume(env, ctx, id);
  if (resume.status === "submitted") throw new HttpError(409, "제출본은 삭제할 수 없습니다.");
  const { results } = await env.DB.prepare("SELECT r2_key FROM attachments WHERE resume_id = ?").bind(id).all<{ r2_key: string }>();
  if (results.length) await env.FILES.delete(results.map((r) => r.r2_key));
  await env.DB.prepare("DELETE FROM resumes WHERE id = ?").bind(id).run();
  return json({ ok: true });
}
