import {
  COMPANY_SIZES,
  DEADLINE_TYPES,
  type JobListItem,
  STAGES,
} from "../../shared/types";
import {
  type AuthCtx,
  type Env,
  HttpError,
  type SessionCtx,
  json,
  now,
  optDate,
  optEnum,
  optInt,
  optString,
  parseJsonArray,
  reqString,
  stringArray,
  uuid,
} from "../lib";
import { listAttachments } from "./attachments";

// ---- 공고 + 지원 건을 한 번에 읽는 SELECT ----

const JOB_SELECT = `
  SELECT j.*,
    a.id AS app_id, a.stage AS app_stage, a.priority AS app_priority, a.submitted_at AS app_submitted_at,
    a.memo AS app_memo, a.created_at AS app_created_at, a.updated_at AS app_updated_at,
    (SELECT r.id FROM resumes r WHERE r.application_id = a.id) AS resume_id,
    (SELECT c.id FROM cover_letters c WHERE c.application_id = a.id) AS cover_letter_id
  FROM job_postings j
  JOIN applications a ON a.job_posting_id = j.id
`;

type Row = Record<string, unknown>;

export function rowToJob(r: Row): JobListItem {
  return {
    id: r.id as string,
    company_name: r.company_name as string,
    title: r.title as string,
    company_size: (r.company_size as JobListItem["company_size"]) ?? null,
    employment_type: (r.employment_type as string) ?? null,
    location: (r.location as string) ?? null,
    experience_min_years: (r.experience_min_years as number) ?? null,
    posted_at: (r.posted_at as string) ?? null,
    deadline_at: (r.deadline_at as string) ?? null,
    deadline_type: r.deadline_type as JobListItem["deadline_type"],
    source_url: (r.source_url as string) ?? null,
    source_name: (r.source_name as string) ?? null,
    responsibilities: parseJsonArray(r.responsibilities),
    requirements: parseJsonArray(r.requirements),
    preferred: parseJsonArray(r.preferred),
    fit_score: (r.fit_score as number) ?? null,
    fit_rank: (r.fit_rank as number) ?? null,
    fit_strengths: parseJsonArray(r.fit_strengths),
    fit_gaps: parseJsonArray(r.fit_gaps),
    created_at: r.created_at as string,
    updated_at: r.updated_at as string,
    application: {
      id: r.app_id as string,
      job_posting_id: r.id as string,
      stage: r.app_stage as JobListItem["application"]["stage"],
      priority: (r.app_priority as number) ?? null,
      submitted_at: (r.app_submitted_at as string) ?? null,
      memo: (r.app_memo as string) ?? "",
      created_at: r.app_created_at as string,
      updated_at: r.app_updated_at as string,
    },
    resume_id: (r.resume_id as string) ?? null,
    cover_letter_id: (r.cover_letter_id as string) ?? null,
  };
}

// ---- 중복 방지 키: 회사명 + 제목 + 마감일(한국 날짜) ----

function normalize(s: string): string {
  return s
    .toLowerCase()
    .replace(/\(주\)|㈜|주식회사|\(유\)|유한회사/g, "")
    .replace(/[\s\p{P}\p{S}]/gu, "");
}

function kstDate(iso: string | null): string {
  if (!iso) return "none";
  return new Date(new Date(iso).getTime() + 9 * 3600 * 1000).toISOString().slice(0, 10);
}

export function dedupeKey(company: string, title: string, deadlineIso: string | null): string {
  return `${normalize(company)}|${normalize(title)}|${kstDate(deadlineIso)}`;
}

// ---- 입력 검증 ----

interface JobInput {
  company_name: string;
  title: string;
  company_size: string | null;
  employment_type: string | null;
  location: string | null;
  experience_min_years: number | null;
  posted_at: string | null;
  deadline_at: string | null;
  deadline_type: string;
  source_url: string | null;
  source_name: string | null;
  responsibilities: string[];
  requirements: string[];
  preferred: string[];
  fit_score: number | null;
  fit_rank: number | null;
  fit_strengths: string[];
  fit_gaps: string[];
}

function validateJob(b: Record<string, unknown>): JobInput {
  const deadline_at = optDate(b.deadline_at, "deadline_at");
  const deadline_type =
    optEnum(b.deadline_type, "deadline_type", DEADLINE_TYPES) ?? (deadline_at ? "fixed" : "rolling");
  const source_url = optString(b.source_url, "source_url", 2000);
  if (source_url && !/^https?:\/\//i.test(source_url)) throw new HttpError(400, "source_url 은 http(s) 주소여야 합니다.");
  return {
    company_name: reqString(b.company_name, "company_name", 200),
    title: reqString(b.title, "title", 300),
    company_size: optEnum(b.company_size, "company_size", COMPANY_SIZES),
    employment_type: optString(b.employment_type, "employment_type", 100),
    location: optString(b.location, "location", 200),
    experience_min_years: optInt(b.experience_min_years, "experience_min_years", 0, 50),
    posted_at: optDate(b.posted_at, "posted_at"),
    deadline_at,
    deadline_type,
    source_url,
    source_name: optString(b.source_name, "source_name", 100),
    responsibilities: stringArray(b.responsibilities, "responsibilities"),
    requirements: stringArray(b.requirements, "requirements"),
    preferred: stringArray(b.preferred, "preferred"),
    fit_score: optInt(b.fit_score, "fit_score", 0, 100),
    fit_rank: optInt(b.fit_rank, "fit_rank", 1, 1000),
    fit_strengths: stringArray(b.fit_strengths, "fit_strengths"),
    fit_gaps: stringArray(b.fit_gaps, "fit_gaps"),
  };
}

/**
 * 공고 저장(upsert). 같은 dedupe_key 면 새로 만들지 않고 마감·분석 내용만 갱신한다.
 * 지원 건의 단계는 자동 수집이 절대 바꾸지 않는다.
 */
async function upsertJob(env: Env, workspaceId: string, input: JobInput) {
  const key = dedupeKey(input.company_name, input.title, input.deadline_at);
  const ts = now();
  const existing = await env.DB.prepare("SELECT id FROM job_postings WHERE workspace_id = ? AND dedupe_key = ?")
    .bind(workspaceId, key)
    .first<{ id: string }>();
  const arr = (a: string[]) => JSON.stringify(a);

  if (existing) {
    // 비어 있지 않은 값만 덮어쓰고, 빈 값은 기존 값을 유지한다.
    await env.DB.prepare(
      `UPDATE job_postings SET
         company_size = COALESCE(?, company_size),
         employment_type = COALESCE(?, employment_type),
         location = COALESCE(?, location),
         experience_min_years = COALESCE(?, experience_min_years),
         posted_at = COALESCE(?, posted_at),
         deadline_at = COALESCE(?, deadline_at),
         deadline_type = ?,
         source_url = COALESCE(?, source_url),
         source_name = COALESCE(?, source_name),
         responsibilities = CASE WHEN ? = '[]' THEN responsibilities ELSE ? END,
         requirements = CASE WHEN ? = '[]' THEN requirements ELSE ? END,
         preferred = CASE WHEN ? = '[]' THEN preferred ELSE ? END,
         fit_score = COALESCE(?, fit_score),
         fit_rank = COALESCE(?, fit_rank),
         fit_strengths = CASE WHEN ? = '[]' THEN fit_strengths ELSE ? END,
         fit_gaps = CASE WHEN ? = '[]' THEN fit_gaps ELSE ? END,
         updated_at = ?
       WHERE id = ?`,
    )
      .bind(
        input.company_size,
        input.employment_type,
        input.location,
        input.experience_min_years,
        input.posted_at,
        input.deadline_at,
        input.deadline_type,
        input.source_url,
        input.source_name,
        arr(input.responsibilities), arr(input.responsibilities),
        arr(input.requirements), arr(input.requirements),
        arr(input.preferred), arr(input.preferred),
        input.fit_score,
        input.fit_rank,
        arr(input.fit_strengths), arr(input.fit_strengths),
        arr(input.fit_gaps), arr(input.fit_gaps),
        ts,
        existing.id,
      )
      .run();
    const app = await env.DB.prepare("SELECT id FROM applications WHERE job_posting_id = ?")
      .bind(existing.id)
      .first<{ id: string }>();
    return { id: existing.id, application_id: app!.id, created: false };
  }

  const id = uuid();
  const appId = uuid();
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO job_postings (id, workspace_id, company_name, title, company_size, employment_type, location,
         experience_min_years, posted_at, deadline_at, deadline_type, source_url, source_name,
         responsibilities, requirements, preferred, fit_score, fit_rank, fit_strengths, fit_gaps,
         dedupe_key, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(
      id, workspaceId, input.company_name, input.title, input.company_size, input.employment_type, input.location,
      input.experience_min_years, input.posted_at, input.deadline_at, input.deadline_type, input.source_url,
      input.source_name, arr(input.responsibilities), arr(input.requirements), arr(input.preferred),
      input.fit_score, input.fit_rank, arr(input.fit_strengths), arr(input.fit_gaps), key, ts, ts,
    ),
    env.DB.prepare(
      `INSERT INTO applications (id, workspace_id, job_posting_id, stage, memo, created_at, updated_at)
       VALUES (?, ?, ?, 'reviewing', '', ?, ?)`,
    ).bind(appId, workspaceId, id, ts, ts),
  ]);
  return { id, application_id: appId, created: true };
}

/** POST /api/jobs — 한 건({...}) 또는 여러 건([...] / {"jobs":[...]}) */
export async function postJobs(req: Request, env: Env, ctx: AuthCtx) {
  if (ctx.kind === "api_key" && ctx.scope !== "jobs:write") throw new HttpError(403, "이 키에는 공고 저장 권한이 없습니다.");
  const body = (await req.json().catch(() => null)) as unknown;
  if (!body || typeof body !== "object") throw new HttpError(400, "JSON 본문이 올바르지 않습니다.");
  const list: unknown[] = Array.isArray(body)
    ? body
    : Array.isArray((body as { jobs?: unknown }).jobs)
      ? (body as { jobs: unknown[] }).jobs
      : [body];
  if (list.length === 0) throw new HttpError(400, "저장할 공고가 없습니다.");
  if (list.length > 50) throw new HttpError(400, "한 번에 최대 50건까지 저장할 수 있습니다.");

  const results = [];
  for (const [i, item] of list.entries()) {
    try {
      if (!item || typeof item !== "object") throw new HttpError(400, "공고 형식이 올바르지 않습니다.");
      results.push({ ok: true, ...(await upsertJob(env, ctx.workspaceId, validateJob(item as Record<string, unknown>))) });
    } catch (e) {
      if (!(e instanceof HttpError) || list.length === 1) throw e;
      results.push({ ok: false, index: i, error: e.message });
    }
  }
  if (!Array.isArray(body) && !(body as { jobs?: unknown }).jobs) return json(results[0], results[0].created ? 201 : 200);
  return json({ results });
}

/** GET /api/jobs?sort=fit|deadline|recent&company_size=&stage=&q=&include_closed=1 */
export async function listJobs(req: Request, env: Env, ctx: SessionCtx) {
  const url = new URL(req.url);
  const where = ["j.workspace_id = ?"];
  const binds: unknown[] = [ctx.workspaceId];

  const size = optEnum(url.searchParams.get("company_size"), "company_size", COMPANY_SIZES);
  if (size) (where.push("j.company_size = ?"), binds.push(size));
  const stage = optEnum(url.searchParams.get("stage"), "stage", STAGES);
  if (stage) (where.push("a.stage = ?"), binds.push(stage));
  const q = url.searchParams.get("q")?.trim();
  if (q) (where.push("(j.company_name LIKE ? OR j.title LIKE ?)"), binds.push(`%${q}%`, `%${q}%`));
  if (url.searchParams.get("include_closed") !== "1") {
    // 마감일이 없는 수시채용·채용 시 마감은 항상 보인다.
    where.push("(j.deadline_at IS NULL OR j.deadline_at >= ?)");
    binds.push(now());
  }

  const order =
    {
      deadline: "CASE WHEN j.deadline_at IS NULL THEN 1 ELSE 0 END, j.deadline_at ASC, j.fit_score DESC",
      recent: "j.created_at DESC",
      fit: "COALESCE(j.fit_score, -1) DESC, j.deadline_at ASC",
    }[url.searchParams.get("sort") ?? "fit"] ?? "COALESCE(j.fit_score, -1) DESC";

  const { results } = await env.DB.prepare(`${JOB_SELECT} WHERE ${where.join(" AND ")} ORDER BY ${order} LIMIT 500`)
    .bind(...binds)
    .all<Row>();
  return json({ jobs: results.map(rowToJob) });
}

export async function loadJob(env: Env, workspaceId: string, id: string): Promise<JobListItem> {
  const row = await env.DB.prepare(`${JOB_SELECT} WHERE j.workspace_id = ? AND j.id = ?`)
    .bind(workspaceId, id)
    .first<Row>();
  if (!row) throw new HttpError(404, "공고를 찾을 수 없습니다.");
  return rowToJob(row);
}

/** GET /api/jobs/:id — 공고 상세 + 지원 건 + 연결 문서 + 첨부 */
export async function getJob(env: Env, ctx: SessionCtx, id: string) {
  const job = await loadJob(env, ctx.workspaceId, id);
  const resume = job.resume_id
    ? await env.DB.prepare("SELECT id, title, status, updated_at FROM resumes WHERE id = ?").bind(job.resume_id).first()
    : null;
  const cover = job.cover_letter_id
    ? await env.DB.prepare(
        `SELECT c.id, c.status, c.updated_at,
           (SELECT COUNT(*) FROM cover_letter_items i WHERE i.cover_letter_id = c.id) AS item_count
         FROM cover_letters c WHERE c.id = ?`,
      )
        .bind(job.cover_letter_id)
        .first()
    : null;
  const attachments = await listAttachments(env, ctx.workspaceId, { applicationId: job.application.id });
  return json({ job, resume, cover_letter: cover, attachments });
}

/** DELETE /api/jobs/:id — 공고와 연결된 지원 건·자소서·첨부를 지운다 (이력서 복사본은 연결만 끊긴다) */
export async function deleteJob(env: Env, ctx: SessionCtx, id: string) {
  const job = await loadJob(env, ctx.workspaceId, id);
  const { results } = await env.DB.prepare(
    `SELECT r2_key FROM attachments WHERE workspace_id = ? AND application_id = ?`,
  )
    .bind(ctx.workspaceId, job.application.id)
    .all<{ r2_key: string }>();
  if (results.length) await env.FILES.delete(results.map((r) => r.r2_key));
  await env.DB.prepare("DELETE FROM job_postings WHERE id = ? AND workspace_id = ?").bind(id, ctx.workspaceId).run();
  return json({ ok: true });
}

