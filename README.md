# PR 채용 관리 (job_match_web)

채용 공고·이력서·자기소개서·첨부 파일을 두 사람이 한 workspace에서 같이 관리하는 웹앱입니다.
설계서 `pr-app-design.pdf` (v0.2 확정안)의 0–3단계를 구현했습니다. MCP(4단계)는 아직 없습니다.

## 구성

| 부분 | 기술 | 위치 |
| --- | --- | --- |
| 화면 | React + Vite (정적 빌드) | `src/` |
| REST API | Cloudflare Workers | `worker/` |
| DB | Cloudflare D1 (SQLite) | `migrations/0001_init.sql` |
| 첨부 파일 | Cloudflare R2 비공개 버킷 | 바인딩 `FILES` |
| 로그인 | Cloudflare Access (이메일 일회용 코드) | `worker/auth.ts` |
| 공통 타입·상태 값 | TypeScript | `shared/types.ts` |

설계서의 "Pages + Workers"는 **Worker 하나에 정적 자산을 같이 올리는 방식**(Workers Static Assets)으로 구현했습니다.
Cloudflare가 Pages 대신 권장하는 방식이고 무료 한도와 기능은 같습니다. 배포가 `npm run deploy` 한 번으로 끝납니다.

### 설계서와 다르거나 추가한 점

- **로그인**: 매직 링크를 직접 만들지 않고 Cloudflare Access의 이메일 일회용 코드(무료, 50명까지)를 씁니다.
  메일 발송 서비스와 비밀번호 저장이 필요 없습니다. Worker는 Access가 붙여 주는 토큰을 직접 다시 검증하고,
  `ALLOWED_EMAILS`에 있는 이메일만 받아 줍니다.
- **자동 입력 경로**: `POST /api/ingest/jobs` (API 키 전용)를 추가했습니다. Access가 이 경로만 통과시키도록(Bypass)
  설정하기 위해서입니다. `POST /api/jobs`도 그대로 동작합니다(API 키 또는 로그인).
  여러 건을 한 번에 보낼 수 있습니다: `{"jobs": [...]}` (최대 50건).
- **`api_keys` 테이블** 추가 (설계서 10개 + 1). 키 원문은 저장하지 않고 SHA-256 해시만 둡니다.
- **버전 기록**: 자동 저장마다 버전을 남기면 너무 많아져서, 내용이 바뀌었고 마지막 버전이 10분 넘게 지났을 때,
  "버전 저장" 버튼, 복원, 제출 시에 버전을 남깁니다.
- **제출 잠금**: 지원 단계를 처음으로 제출 이후 단계(제출 완료·서류 통과·면접·최종)로 옮기면 연결된 이력서·자소서가
  제출본으로 잠기고, 이력서는 제출본 버전(`is_submitted=1`)이 남습니다. 잠긴 이력서는 "사본으로 새 초안 만들기"로 이어서 작업합니다.
- **첨부**: PDF·DOCX·PPTX·HWP·HWPX·PNG·JPG, 10MB 이하. 확장자·MIME·파일 앞부분(매직 넘버)을 모두 확인합니다.
  다운로드는 공개 링크 없이 Worker가 멤버십 확인 후 직접 내려줍니다.
- **중복 키**: 회사명(㈜·주식회사·공백·기호 제거) + 제목 + 마감일(한국 날짜). 같은 키가 다시 오면 빈 값이 아닌
  필드만 갱신하고, 지원 단계는 절대 건드리지 않습니다.

## 로컬에서 실행

Node.js는 `~/.local/node`에 설치되어 있습니다. 새 터미널에서는 `~/.zshrc`에 추가된 PATH가 적용됩니다.

```bash
cd ~/project/job_match_web
npm install
cp .dev.vars.example .dev.vars        # 로컬 전용 로그인 우회 (운영에는 적용되지 않음)
npm run db:migrate:local
npm run dev                           # http://localhost:8787
```

`.dev.vars`의 `AUTH_MODE=dev`는 localhost 요청에서만 동작하고, 배포된 Worker에서는 항상 거부됩니다.

## Cloudflare에 배포하기 (처음 한 번)

1. **계정**: <https://dash.cloudflare.com> 가입 (무료).
2. **로그인**: `npx wrangler login` — 브라우저가 열리면 허용.
3. **D1 만들기**: `npx wrangler d1 create pr_jobs` → 출력된 `database_id`를 `wrangler.jsonc`의 `database_id`에 붙여 넣기.
4. **R2 만들기**: 대시보드에서 R2를 한 번 활성화한 뒤(무료 한도 안이어도 결제 수단 등록을 요구할 수 있음)
   `npx wrangler r2 bucket create pr-job-files`.
5. **스키마 적용**: `npm run db:migrate:remote`.
6. **허용 이메일**: `wrangler.jsonc`의 `ALLOWED_EMAILS`에 두 사람의 이메일을 쉼표로 적기.
7. **첫 배포**: `npm run deploy` → `https://pr-job-manager.<내 하위도메인>.workers.dev` 주소가 나옵니다.
   (아직 Access 설정 전이라 화면은 "Access 설정이 비어 있습니다" 오류를 냅니다. 정상입니다.)
8. **Cloudflare Access 설정** (대시보드 → Zero Trust, 처음이면 팀 이름을 정하고 Free 플랜 선택):
   - *Settings → Authentication*: Login methods에 **One-time PIN**이 있는지 확인.
   - *Access → Applications → Add an application → Self-hosted*
     - 이름: `PR 채용 관리`, 도메인: 7번에서 받은 workers.dev 주소
     - Policy: Action **Allow**, Include → **Emails** → 두 사람 이메일
     - 저장 후 애플리케이션의 **Application Audience (AUD) Tag**를 복사.
   - 같은 방법으로 애플리케이션을 하나 더 만들어 경로를 `api/ingest`로 지정하고 Policy Action을 **Bypass**, Include → **Everyone**.
     (자동 입력은 이 경로로만 들어오고, Worker가 API 키로 따로 검사합니다.)
   - 대시보드의 Worker 설정(Settings → Domains & Routes)에서 workers.dev에 Access를 켜는 메뉴가 보이면 그걸로 1번째
     애플리케이션을 만들어도 됩니다. workers.dev 주소에 Bypass 경로 설정이 안 되면, 내 도메인을 Cloudflare에 연결해
     Custom Domain으로 같은 설정을 하면 됩니다.
9. **Access 값 넣기**: `wrangler.jsonc`에
   - `ACCESS_TEAM_DOMAIN`: `<팀 이름>.cloudflareaccess.com`
   - `ACCESS_AUD`: 8번에서 복사한 AUD 태그
   를 적고 `npm run deploy`를 다시 실행.
10. **확인**: 두 사람이 각각 주소로 들어가 이메일 코드로 로그인 → 같은 빈 대시보드가 보이면 0단계 완료.
    설정 → API 키 관리에서 키를 발급해 아래처럼 보내 보면 1단계 완료.

## 매일 아침 정리 → 앱 자동 입력

```bash
curl -X POST https://<앱 주소>/api/ingest/jobs \
  -H "Authorization: Bearer <API 키>" \
  -H "Content-Type: application/json" \
  -d '{"jobs": [{
        "company_name": "신세계프라퍼티",
        "title": "홍보(PR) 경력 채용",
        "company_size": "large",
        "deadline_type": "fixed",
        "deadline_at": "2026-12-17T23:59:00+09:00",
        "responsibilities": ["언론홍보 전략 기획·실행"],
        "requirements": ["홍보·PR 경력 4년 이상"],
        "preferred": ["부동산개발·리테일 업계 경험"],
        "fit_score": 92, "fit_rank": 1,
        "fit_strengths": ["기자 경력 5년 7개월"],
        "fit_gaps": ["부동산·리테일 경험 없음"],
        "source_url": "https://...", "source_name": "잡코리아"
      }]}'
```

응답: 한 건이면 `{"ok":true,"id":…,"application_id":…,"created":true|false}`, 여러 건이면 `{"results":[…]}`.
필드: `company_name`·`title` 필수. `deadline_at`은 ISO 일시 또는 `YYYY-MM-DD`(한국 시간 23:59로 처리).
`company_size`는 `large`·`mid`, `deadline_type`은 `fixed`·`rolling`·`until_filled`. 확인 안 된 값은 비워 둡니다.

## API 목록

| 메서드 | 경로 | 인증 |
| --- | --- | --- |
| POST | `/api/ingest/jobs` | API 키 |
| POST | `/api/jobs` | API 키 또는 세션 |
| GET | `/api/jobs?sort=fit\|deadline\|recent&company_size=&stage=&q=&include_closed=1` | 세션 |
| GET / DELETE | `/api/jobs/:id` | 세션 |
| PATCH | `/api/applications/:id` (`stage`, `priority`, `memo`) | 세션 |
| POST | `/api/applications/:id/resume` · `/api/applications/:id/cover-letter` | 세션 |
| GET / POST | `/api/resumes` | 세션 |
| GET / PUT / DELETE | `/api/resumes/:id` | 세션 |
| GET | `/api/resumes/:id/versions/:no` | 세션 |
| POST | `/api/resumes/:id/restore` · `/api/resumes/:id/duplicate` | 세션 |
| GET | `/api/cover-letters` | 세션 |
| GET / PUT / DELETE | `/api/cover-letters/:id` | 세션 |
| POST | `/api/attachments` (multipart: `file` + `application_id` 또는 `resume_id`) | 세션 |
| GET | `/api/attachments/:id/download` | 세션 |
| DELETE | `/api/attachments/:id` | 세션 |
| GET | `/api/dashboard` · `/api/me` · `/api/export` | 세션 |
| GET / POST / DELETE | `/api/api-keys[/:id]` | 세션 |

세션 요청 중 GET이 아닌 것은 화면이 붙이는 `x-app-request: 1` 헤더가 있어야 합니다(CSRF 방지).

## 다음 단계 (설계서 4단계)

MCP 래퍼: `save_job`, `list_jobs`, `update_application_stage`, `save_cover_letter_draft`를 같은 Worker 핸들러 위에
Streamable HTTP로 얹습니다. 인증은 API 키(권한 범위 확장 필요) 또는 OAuth.
