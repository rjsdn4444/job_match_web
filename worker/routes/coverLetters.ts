import { type CoverLetter, DOC_STATUSES, countChars } from "../../shared/types";
import { type Env, HttpError, type SessionCtx, json, now, optEnum, optInt, readJson, uuid } from "../lib";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const CL_SELECT = `
  SELECT c.*, j.company_name, j.title AS job_title, j.id AS job_posting_id, j.deadline_at, a.stage
  FROM cover_letters c
  JOIN applications a ON a.id = c.application_id
  JOIN job_postings j ON j.id = a.job_posting_id`;

/** GET /api/cover-letters — 공고별 자소서와 문항별 작성 진행률 */
export async function listCoverLetters(env: Env, ctx: SessionCtx) {
  const { results } = await env.DB.prepare(
    `SELECT c.id, c.status, c.updated_at, c.application_id, j.company_name, j.title AS job_title,
            j.id AS job_posting_id, j.deadline_at, a.stage,
            (SELECT COUNT(*) FROM cover_letter_items i WHERE i.cover_letter_id = c.id) AS item_count,
            (SELECT COUNT(*) FROM cover_letter_items i WHERE i.cover_letter_id = c.id AND i.char_count > 0) AS answered_count,
            (SELECT COALESCE(SUM(i.char_count), 0) FROM cover_letter_items i WHERE i.cover_letter_id = c.id) AS total_chars,
            (SELECT COALESCE(SUM(i.char_limit), 0) FROM cover_letter_items i WHERE i.cover_letter_id = c.id) AS total_limit
     FROM cover_letters c
     JOIN applications a ON a.id = c.application_id
     JOIN job_postings j ON j.id = a.job_posting_id
     WHERE c.workspace_id = ?
     ORDER BY j.deadline_at IS NULL, j.deadline_at, c.updated_at DESC`,
  )
    .bind(ctx.workspaceId)
    .all();
  return json({ cover_letters: results });
}

async function loadCoverLetter(env: Env, ctx: SessionCtx, id: string): Promise<CoverLetter> {
  const c = await env.DB.prepare(`${CL_SELECT} WHERE c.id = ? AND c.workspace_id = ?`)
    .bind(id, ctx.workspaceId)
    .first<Record<string, unknown>>();
  if (!c) throw new HttpError(404, "자기소개서를 찾을 수 없습니다.");
  const { results } = await env.DB.prepare(
    "SELECT id, question, char_limit, answer, char_count, sort_order FROM cover_letter_items WHERE cover_letter_id = ? ORDER BY sort_order",
  )
    .bind(id)
    .all();
  return {
    id: c.id as string,
    application_id: c.application_id as string,
    status: c.status as CoverLetter["status"],
    created_at: c.created_at as string,
    updated_at: c.updated_at as string,
    company_name: c.company_name as string,
    job_title: c.job_title as string,
    job_posting_id: c.job_posting_id as string,
    items: results as unknown as CoverLetter["items"],
  };
}

/** GET /api/cover-letters/:id */
export async function getCoverLetter(env: Env, ctx: SessionCtx, id: string) {
  return json({ cover_letter: await loadCoverLetter(env, ctx, id) });
}

/**
 * PUT /api/cover-letters/:id — 문항·답변 자동 저장.
 * { status?, items?: [{ id?, question, char_limit?, answer }] } — items 를 보내면 그 목록이 전체 문항이 된다.
 */
export async function putCoverLetter(req: Request, env: Env, ctx: SessionCtx, id: string) {
  const cl = await loadCoverLetter(env, ctx, id);
  if (cl.status === "submitted") throw new HttpError(409, "제출본은 잠겨 있어 편집할 수 없습니다.");
  const b = await readJson(req);
  const ts = now();
  const stmts: D1PreparedStatement[] = [];

  const status = optEnum(b.status, "status", DOC_STATUSES);
  if (status) stmts.push(env.DB.prepare("UPDATE cover_letters SET status = ? WHERE id = ?").bind(status, id));

  if (b.items !== undefined) {
    if (!Array.isArray(b.items) || b.items.length > 30) throw new HttpError(400, "items 는 30개 이하 배열이어야 합니다.");
    const existingIds = new Set(cl.items.map((i) => i.id));
    const keep = new Set<string>();
    b.items.forEach((raw: unknown, i: number) => {
      const it = (raw ?? {}) as Record<string, unknown>;
      const question = typeof it.question === "string" ? it.question.trim() : "";
      if (!question) throw new HttpError(400, `${i + 1}번 문항이 비어 있습니다.`);
      if (question.length > 2000) throw new HttpError(400, `${i + 1}번 문항이 너무 깁니다.`);
      const answer = typeof it.answer === "string" ? it.answer : "";
      if (answer.length > 50000) throw new HttpError(400, `${i + 1}번 답변이 너무 깁니다.`);
      const limit = optInt(it.char_limit, "char_limit", 1, 100000);
      const itemId = typeof it.id === "string" && existingIds.has(it.id) ? it.id : null;
      if (itemId) {
        keep.add(itemId);
        stmts.push(
          env.DB.prepare(
            `UPDATE cover_letter_items SET question = ?, char_limit = ?, answer = ?, char_count = ?, sort_order = ?, updated_at = ?
             WHERE id = ? AND cover_letter_id = ?`,
          ).bind(question, limit, answer, countChars(answer), i, ts, itemId, id),
        );
      } else {
        // 화면이 만든 UUID를 그대로 쓰면 다음 자동 저장 때 같은 문항으로 인식된다.
        const newId = typeof it.id === "string" && UUID_RE.test(it.id) ? it.id : uuid();
        keep.add(newId);
        stmts.push(
          env.DB.prepare(
            `INSERT INTO cover_letter_items (id, cover_letter_id, question, char_limit, answer, char_count, sort_order, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          ).bind(newId, id, question, limit, answer, countChars(answer), i, ts),
        );
      }
    });
    for (const old of existingIds)
      if (!keep.has(old)) stmts.push(env.DB.prepare("DELETE FROM cover_letter_items WHERE id = ?").bind(old));
  }

  stmts.push(env.DB.prepare("UPDATE cover_letters SET updated_at = ? WHERE id = ?").bind(ts, id));
  await env.DB.batch(stmts);
  return getCoverLetter(env, ctx, id);
}

/** DELETE /api/cover-letters/:id */
export async function deleteCoverLetter(env: Env, ctx: SessionCtx, id: string) {
  const cl = await loadCoverLetter(env, ctx, id);
  if (cl.status === "submitted") throw new HttpError(409, "제출본은 삭제할 수 없습니다.");
  await env.DB.prepare("DELETE FROM cover_letters WHERE id = ?").bind(id).run();
  return json({ ok: true });
}
