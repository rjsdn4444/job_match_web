import type { Attachment } from "../../shared/types";
import { type Env, HttpError, type SessionCtx, json, now, uuid } from "../lib";

const MAX_BYTES = 10 * 1024 * 1024; // 10MB

/** 허용 형식: 확장자와 MIME 둘 다 확인한다. */
const ALLOWED: Record<string, string[]> = {
  pdf: ["application/pdf"],
  docx: ["application/vnd.openxmlformats-officedocument.wordprocessingml.document"],
  pptx: ["application/vnd.openxmlformats-officedocument.presentationml.presentation"],
  hwp: ["application/x-hwp", "application/haansofthwp", "application/vnd.hancom.hwp", "application/octet-stream"],
  hwpx: ["application/vnd.hancom.hwpx", "application/haansofthwpx", "application/octet-stream", "application/zip"],
  png: ["image/png"],
  jpg: ["image/jpeg"],
  jpeg: ["image/jpeg"],
};

/** 파일 앞부분(매직 넘버)으로 실제 형식을 한 번 더 확인한다. */
function sniffOk(ext: string, head: Uint8Array): boolean {
  const starts = (...b: number[]) => b.every((x, i) => head[i] === x);
  switch (ext) {
    case "pdf":
      return starts(0x25, 0x50, 0x44, 0x46); // %PDF
    case "png":
      return starts(0x89, 0x50, 0x4e, 0x47);
    case "jpg":
    case "jpeg":
      return starts(0xff, 0xd8, 0xff);
    case "docx":
    case "pptx":
    case "hwpx":
      return starts(0x50, 0x4b, 0x03, 0x04); // zip
    case "hwp":
      return starts(0xd0, 0xcf, 0x11, 0xe0); // OLE
    default:
      return false;
  }
}

export async function listAttachments(
  env: Env,
  workspaceId: string,
  by: { applicationId?: string; resumeId?: string },
): Promise<Attachment[]> {
  const col = by.applicationId ? "application_id" : "resume_id";
  const { results } = await env.DB.prepare(
    `SELECT t.id, t.application_id, t.resume_id, t.file_name, t.mime_type, t.size_bytes, t.created_at,
            u.email AS uploaded_by_email
     FROM attachments t LEFT JOIN users u ON u.id = t.uploaded_by
     WHERE t.workspace_id = ? AND t.${col} = ? ORDER BY t.created_at DESC`,
  )
    .bind(workspaceId, by.applicationId ?? by.resumeId)
    .all<Attachment>();
  return results;
}

/** POST /api/attachments — multipart: file, application_id 또는 resume_id */
export async function uploadAttachment(req: Request, env: Env, ctx: SessionCtx) {
  const len = Number(req.headers.get("content-length") ?? 0);
  if (len > MAX_BYTES + 64 * 1024) throw new HttpError(413, "파일은 10MB 이하만 올릴 수 있습니다.");
  const form = await req.formData().catch(() => {
    throw new HttpError(400, "multipart/form-data 로 보내야 합니다.");
  });
  const raw = form.get("file") as unknown;
  if (!raw || typeof raw === "string") throw new HttpError(400, "file 이 없습니다.");
  const file = raw as File;
  const applicationId = (form.get("application_id") as string | null) || null;
  const resumeId = (form.get("resume_id") as string | null) || null;
  if (!applicationId === !resumeId) throw new HttpError(400, "application_id 와 resume_id 중 하나만 지정하세요.");

  // 연결 대상이 이 workspace 것인지 확인
  const table = applicationId ? "applications" : "resumes";
  const owner = await env.DB.prepare(`SELECT id FROM ${table} WHERE id = ? AND workspace_id = ?`)
    .bind(applicationId ?? resumeId, ctx.workspaceId)
    .first();
  if (!owner) throw new HttpError(404, "연결할 지원 건 또는 이력서를 찾을 수 없습니다.");

  if (file.size === 0) throw new HttpError(400, "빈 파일입니다.");
  if (file.size > MAX_BYTES) throw new HttpError(413, "파일은 10MB 이하만 올릴 수 있습니다.");
  const name = file.name.replace(/[\\/\u0000-\u001f]/g, "_").slice(0, 200) || "file";
  const ext = name.split(".").pop()?.toLowerCase() ?? "";
  const mimes = ALLOWED[ext];
  const mime = file.type || "application/octet-stream";
  if (!mimes) throw new HttpError(415, `허용되지 않는 형식입니다. (${Object.keys(ALLOWED).join(", ")})`);
  if (!mimes.includes(mime) && mime !== "application/octet-stream")
    throw new HttpError(415, "파일 확장자와 형식이 맞지 않습니다.");
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!sniffOk(ext, bytes.subarray(0, 8))) throw new HttpError(415, "파일 내용이 확장자와 맞지 않습니다.");

  const id = uuid();
  const key = `${ctx.workspaceId}/${id}`;
  const storedMime = mimes[0];
  await env.FILES.put(key, bytes, { httpMetadata: { contentType: storedMime } });
  await env.DB.prepare(
    `INSERT INTO attachments (id, workspace_id, application_id, resume_id, uploaded_by, file_name, r2_key, mime_type, size_bytes, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(id, ctx.workspaceId, applicationId, resumeId, ctx.userId, name, key, storedMime, bytes.byteLength, now())
    .run();
  return json({ id, file_name: name, mime_type: storedMime, size_bytes: bytes.byteLength }, 201);
}

async function loadAttachment(env: Env, ctx: SessionCtx, id: string) {
  const a = await env.DB.prepare("SELECT * FROM attachments WHERE id = ? AND workspace_id = ?")
    .bind(id, ctx.workspaceId)
    .first<{ r2_key: string; file_name: string; mime_type: string }>();
  if (!a) throw new HttpError(404, "첨부 파일을 찾을 수 없습니다.");
  return a;
}

/** GET /api/attachments/:id/download — 멤버십 확인 후 Worker가 직접 스트리밍 (공개 링크 없음) */
export async function downloadAttachment(env: Env, ctx: SessionCtx, id: string) {
  const a = await loadAttachment(env, ctx, id);
  const obj = await env.FILES.get(a.r2_key);
  if (!obj) throw new HttpError(404, "저장소에서 파일을 찾을 수 없습니다.");
  const ascii = a.file_name.replace(/[^\x20-\x7e]/g, "_").replace(/"/g, "");
  return new Response(obj.body, {
    headers: {
      "content-type": a.mime_type,
      "content-length": String(obj.size),
      "content-disposition": `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(a.file_name)}`,
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
    },
  });
}

/** DELETE /api/attachments/:id — R2 객체와 메타데이터 삭제 */
export async function deleteAttachment(env: Env, ctx: SessionCtx, id: string) {
  const a = await loadAttachment(env, ctx, id);
  await env.FILES.delete(a.r2_key);
  await env.DB.prepare("DELETE FROM attachments WHERE id = ?").bind(id).run();
  return json({ ok: true });
}
