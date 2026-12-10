import { apiKeyAuth, bearer, sessionAuth } from "./auth";
import { type AuthCtx, type Env, HttpError, type SessionCtx, json } from "./lib";
import {
  createApplicationCoverLetter,
  createApplicationResume,
  dashboard,
  patchApplication,
} from "./routes/applications";
import { deleteAttachment, downloadAttachment, uploadAttachment } from "./routes/attachments";
import { deleteCoverLetter, getCoverLetter, listCoverLetters, putCoverLetter } from "./routes/coverLetters";
import { deleteJob, getJob, listJobs, postJobs } from "./routes/jobs";
import {
  createBaseResume,
  deleteResume,
  duplicateResume,
  getResume,
  getResumeVersion,
  listResumes,
  putResume,
  restoreResume,
} from "./routes/resumes";
import { createApiKey, exportData, listApiKeys, me, patchMe, revokeApiKey } from "./routes/settings";

type Handler = (req: Request, env: Env, ctx: SessionCtx, p: string[]) => Promise<Response>;

/** 세션(로그인)으로만 접근하는 경로. [메서드, 경로 패턴, 처리기] */
const routes: [string, RegExp, Handler][] = [
  ["GET", /^\/api\/me$/, (_r, e, c) => me(e, c)],
  ["PATCH", /^\/api\/me$/, (r, e, c) => patchMe(r, e, c)],
  ["GET", /^\/api\/dashboard$/, (_r, e, c) => dashboard(e, c)],

  ["GET", /^\/api\/jobs$/, (r, e, c) => listJobs(r, e, c)],
  ["GET", /^\/api\/jobs\/([\w-]+)$/, (_r, e, c, p) => getJob(e, c, p[0])],
  ["DELETE", /^\/api\/jobs\/([\w-]+)$/, (_r, e, c, p) => deleteJob(e, c, p[0])],

  ["PATCH", /^\/api\/applications\/([\w-]+)$/, (r, e, c, p) => patchApplication(r, e, c, p[0])],
  ["POST", /^\/api\/applications\/([\w-]+)\/resume$/, (_r, e, c, p) => createApplicationResume(e, c, p[0])],
  ["POST", /^\/api\/applications\/([\w-]+)\/cover-letter$/, (r, e, c, p) => createApplicationCoverLetter(r, e, c, p[0])],

  ["GET", /^\/api\/resumes$/, (_r, e, c) => listResumes(e, c)],
  ["POST", /^\/api\/resumes$/, (r, e, c) => createBaseResume(r, e, c)],
  ["GET", /^\/api\/resumes\/([\w-]+)$/, (_r, e, c, p) => getResume(e, c, p[0])],
  ["PUT", /^\/api\/resumes\/([\w-]+)$/, (r, e, c, p) => putResume(r, e, c, p[0])],
  ["DELETE", /^\/api\/resumes\/([\w-]+)$/, (_r, e, c, p) => deleteResume(e, c, p[0])],
  ["GET", /^\/api\/resumes\/([\w-]+)\/versions\/(\d+)$/, (_r, e, c, p) => getResumeVersion(e, c, p[0], p[1])],
  ["POST", /^\/api\/resumes\/([\w-]+)\/restore$/, (r, e, c, p) => restoreResume(r, e, c, p[0])],
  ["POST", /^\/api\/resumes\/([\w-]+)\/duplicate$/, (_r, e, c, p) => duplicateResume(e, c, p[0])],

  ["GET", /^\/api\/cover-letters$/, (_r, e, c) => listCoverLetters(e, c)],
  ["GET", /^\/api\/cover-letters\/([\w-]+)$/, (_r, e, c, p) => getCoverLetter(e, c, p[0])],
  ["PUT", /^\/api\/cover-letters\/([\w-]+)$/, (r, e, c, p) => putCoverLetter(r, e, c, p[0])],
  ["DELETE", /^\/api\/cover-letters\/([\w-]+)$/, (_r, e, c, p) => deleteCoverLetter(e, c, p[0])],

  ["POST", /^\/api\/attachments$/, (r, e, c) => uploadAttachment(r, e, c)],
  ["GET", /^\/api\/attachments\/([\w-]+)\/download$/, (_r, e, c, p) => downloadAttachment(e, c, p[0])],
  ["DELETE", /^\/api\/attachments\/([\w-]+)$/, (_r, e, c, p) => deleteAttachment(e, c, p[0])],

  ["GET", /^\/api\/api-keys$/, (_r, e, c) => listApiKeys(e, c)],
  ["POST", /^\/api\/api-keys$/, (r, e, c) => createApiKey(r, e, c)],
  ["DELETE", /^\/api\/api-keys\/([\w-]+)$/, (_r, e, c, p) => revokeApiKey(e, c, p[0])],

  ["GET", /^\/api\/export$/, (_r, e, c) => exportData(e, c)],
];

/** 로그인 쿠키로 오는 상태 변경 요청은 화면이 붙이는 헤더가 있어야 한다 (CSRF 방지). */
function checkCsrf(req: Request) {
  if (req.method === "GET" || req.method === "HEAD") return;
  const origin = req.headers.get("origin");
  if (origin && origin !== new URL(req.url).origin) throw new HttpError(403, "다른 출처의 요청입니다.");
  if (req.headers.get("x-app-request") !== "1") throw new HttpError(403, "앱 화면에서 보낸 요청이 아닙니다.");
}

async function handleApi(req: Request, env: Env): Promise<Response> {
  const { pathname } = new URL(req.url);

  // 자동 입력(매일 아침 정리) 전용 경로. Access 앞단에서 우회되며 API 키로만 인증한다.
  if (pathname === "/api/ingest/jobs") {
    if (req.method !== "POST") throw new HttpError(405, "POST 만 지원합니다.");
    const token = bearer(req);
    if (!token) throw new HttpError(401, "Authorization: Bearer <API 키> 가 필요합니다.");
    return postJobs(req, env, await apiKeyAuth(token, env));
  }

  // POST /api/jobs 는 API 키 또는 로그인 세션 둘 다 받는다.
  if (pathname === "/api/jobs" && req.method === "POST") {
    const token = bearer(req);
    let ctx: AuthCtx;
    if (token) ctx = await apiKeyAuth(token, env);
    else {
      checkCsrf(req);
      ctx = await sessionAuth(req, env);
    }
    return postJobs(req, env, ctx);
  }

  for (const [method, pattern, handler] of routes) {
    const m = pathname.match(pattern);
    if (!m) continue;
    if (method !== req.method) continue;
    checkCsrf(req);
    const ctx = await sessionAuth(req, env);
    return handler(req, env, ctx, m.slice(1));
  }
  if (routes.some(([, p]) => p.test(pathname))) throw new HttpError(405, "지원하지 않는 메서드입니다.");
  throw new HttpError(404, "없는 API 경로입니다.");
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(req.url);
    if (!pathname.startsWith("/api/")) return env.ASSETS.fetch(req);
    try {
      return await handleApi(req, env);
    } catch (e) {
      if (e instanceof HttpError) return json({ error: e.message, details: e.details }, e.status);
      console.error(e);
      return json({ error: "서버 오류가 발생했습니다." }, 500);
    }
  },
} satisfies ExportedHandler<Env>;
