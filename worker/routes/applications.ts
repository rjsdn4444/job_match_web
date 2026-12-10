import { EMPTY_RESUME, STAGES, type Stage, SUBMITTED_OR_LATER } from "../../shared/types";
import {
  type Env,
  HttpError,
  type SessionCtx,
  json,
  now,
  optEnum,
  optInt,
  readJson,
  uuid,
} from "../lib";
import { loadJob } from "./jobs";
import { snapshotResume } from "./resumes";

async function loadApp(env: Env, ctx: SessionCtx, id: string) {
  const app = await env.DB.prepare(
    `SELECT a.*, j.company_name, j.title AS job_title FROM applications a
     JOIN job_postings j ON j.id = a.job_posting_id
     WHERE a.id = ? AND a.workspace_id = ?`,
  )
    .bind(id, ctx.workspaceId)
    .first<{ id: string; stage: Stage; job_posting_id: string; company_name: string; job_title: string }>();
  if (!app) throw new HttpError(404, "지원 건을 찾을 수 없습니다.");
  return app;
}

/** 제출하면 이 지원 건의 이력서·자소서를 제출본으로 잠근다. */
async function lockDocuments(env: Env, ctx: SessionCtx, applicationId: string) {
  const resume = await env.DB.prepare("SELECT id, status FROM resumes WHERE application_id = ?")
    .bind(applicationId)
    .first<{ id: string; status: string }>();
  if (resume && resume.status !== "submitted") {
    await env.DB.prepare("UPDATE resumes SET status = 'submitted', updated_at = ? WHERE id = ?")
      .bind(now(), resume.id)
      .run();
    await snapshotResume(env, ctx, resume.id, true);
  }
  await env.DB.prepare(
    "UPDATE cover_letters SET status = 'submitted', updated_at = ? WHERE application_id = ? AND status != 'submitted'",
  )
    .bind(now(), applicationId)
    .run();
}

/** PATCH /api/applications/:id — 단계·우선순위·메모 */
export async function patchApplication(req: Request, env: Env, ctx: SessionCtx, id: string) {
  const app = await loadApp(env, ctx, id);
  const b = await readJson(req);
  const sets: string[] = [];
  const binds: unknown[] = [];

  const stage = optEnum(b.stage, "stage", STAGES);
  let lock = false;
  if (stage) {
    sets.push("stage = ?");
    binds.push(stage);
    const becameSubmitted = SUBMITTED_OR_LATER.includes(stage) && !SUBMITTED_OR_LATER.includes(app.stage);
    if (becameSubmitted && stage !== "rejected") {
      lock = true;
      sets.push("submitted_at = COALESCE(submitted_at, ?)");
      binds.push(now());
    }
  }
  if ("priority" in b) {
    sets.push("priority = ?");
    binds.push(optInt(b.priority, "priority", 1, 99));
  }
  if ("memo" in b) {
    if (typeof b.memo !== "string" || b.memo.length > 20000) throw new HttpError(400, "memo 형식이 올바르지 않습니다.");
    sets.push("memo = ?");
    binds.push(b.memo);
  }
  if (!sets.length) throw new HttpError(400, "바꿀 값이 없습니다.");
  sets.push("updated_at = ?");
  binds.push(now());
  await env.DB.prepare(`UPDATE applications SET ${sets.join(", ")} WHERE id = ?`).bind(...binds, id).run();

  if (lock) await lockDocuments(env, ctx, id);
  const job = await loadJob(env, ctx.workspaceId, app.job_posting_id);
  return json({ application: job.application });
}

/** POST /api/applications/:id/resume — 기본 이력서를 복사해 이 공고용 이력서를 만든다 */
export async function createApplicationResume(env: Env, ctx: SessionCtx, id: string) {
  const app = await loadApp(env, ctx, id);
  const existing = await env.DB.prepare("SELECT id FROM resumes WHERE application_id = ?").bind(id).first<{ id: string }>();
  if (existing) return json({ id: existing.id, created: false });

  const base = await env.DB.prepare(
    "SELECT content FROM resumes WHERE workspace_id = ? AND application_id IS NULL ORDER BY created_at LIMIT 1",
  )
    .bind(ctx.workspaceId)
    .first<{ content: string }>();
  const resumeId = uuid();
  const ts = now();
  await env.DB.prepare(
    `INSERT INTO resumes (id, workspace_id, application_id, title, content, status, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, 'draft', ?, ?)`,
  )
    .bind(resumeId, ctx.workspaceId, id, `${app.company_name}용`, base?.content ?? JSON.stringify(EMPTY_RESUME), ts, ts)
    .run();
  await snapshotResume(env, ctx, resumeId, false);
  return json({ id: resumeId, created: true }, 201);
}

/** POST /api/applications/:id/cover-letter — 자소서 만들기 (문항을 같이 넣을 수 있다) */
export async function createApplicationCoverLetter(req: Request, env: Env, ctx: SessionCtx, id: string) {
  await loadApp(env, ctx, id);
  const existing = await env.DB.prepare("SELECT id FROM cover_letters WHERE application_id = ?")
    .bind(id)
    .first<{ id: string }>();
  if (existing) return json({ id: existing.id, created: false });

  const b = await req.json<{ questions?: { question: string; char_limit?: number | null }[] }>().catch(() => ({}) as never);
  const questions = Array.isArray(b?.questions) ? b.questions.slice(0, 30) : [];
  const clId = uuid();
  const ts = now();
  const stmts = [
    env.DB.prepare(
      `INSERT INTO cover_letters (id, workspace_id, application_id, status, created_at, updated_at)
       VALUES (?, ?, ?, 'draft', ?, ?)`,
    ).bind(clId, ctx.workspaceId, id, ts, ts),
    ...questions
      .filter((q) => typeof q?.question === "string" && q.question.trim())
      .map((q, i) =>
        env.DB.prepare(
          `INSERT INTO cover_letter_items (id, cover_letter_id, question, char_limit, answer, char_count, sort_order, updated_at)
           VALUES (?, ?, ?, ?, '', 0, ?, ?)`,
        ).bind(uuid(), clId, q.question.trim(), optInt(q.char_limit, "char_limit", 1, 100000), i, ts),
      ),
  ];
  await env.DB.batch(stmts);
  return json({ id: clId, created: true }, 201);
}

/** GET /api/dashboard — 마감 임박, 오늘 들어온 공고, 준비 중, 단계별 개수 */
export async function dashboard(env: Env, ctx: SessionCtx) {
  const nowIso = now();
  const in3days = new Date(Date.now() + 3 * 86400 * 1000).toISOString();
  // 한국 날짜 기준 오늘 0시(UTC로 변환)
  const kstNow = new Date(Date.now() + 9 * 3600 * 1000);
  const todayStart = new Date(Date.UTC(kstNow.getUTCFullYear(), kstNow.getUTCMonth(), kstNow.getUTCDate()) - 9 * 3600 * 1000).toISOString();

  const base = `
    SELECT j.id, j.company_name, j.title, j.deadline_at, j.deadline_type, j.fit_score, j.fit_rank, j.created_at,
           a.id AS application_id, a.stage, a.priority
    FROM job_postings j JOIN applications a ON a.job_posting_id = j.id
    WHERE j.workspace_id = ?`;
  const [urgent, today, preparing, counts] = await env.DB.batch([
    env.DB.prepare(
      `${base} AND j.deadline_at >= ? AND j.deadline_at <= ? AND a.stage IN ('reviewing','preparing','on_hold')
       ORDER BY j.deadline_at`,
    ).bind(ctx.workspaceId, nowIso, in3days),
    env.DB.prepare(`${base} AND j.created_at >= ? ORDER BY COALESCE(j.fit_score,-1) DESC`).bind(ctx.workspaceId, todayStart),
    env.DB.prepare(
      `${base} AND a.stage = 'preparing' ORDER BY COALESCE(a.priority, 99), j.deadline_at IS NULL, j.deadline_at`,
    ).bind(ctx.workspaceId),
    env.DB.prepare("SELECT stage, COUNT(*) AS n FROM applications WHERE workspace_id = ? GROUP BY stage").bind(
      ctx.workspaceId,
    ),
  ]);
  const stageCounts: Record<string, number> = Object.fromEntries(STAGES.map((s) => [s, 0]));
  for (const r of counts.results as { stage: string; n: number }[]) stageCounts[r.stage] = r.n;
  return json({
    urgent: urgent.results,
    today: today.results,
    preparing: preparing.results,
    stage_counts: stageCounts,
  });
}
