-- PR 채용 관리 앱 초기 스키마 (D1 / SQLite)
-- 날짜·시각은 모두 ISO 8601 UTC 문자열로 저장하고, 화면에서 한국 시간으로 바꾼다.

PRAGMA foreign_keys = ON;

CREATE TABLE users (
  id            TEXT PRIMARY KEY,
  email         TEXT NOT NULL UNIQUE,
  display_name  TEXT,
  created_at    TEXT NOT NULL
);

CREATE TABLE workspaces (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  created_at  TEXT NOT NULL
);

CREATE TABLE workspace_members (
  workspace_id  TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  user_id       TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role          TEXT NOT NULL CHECK (role IN ('owner', 'member')),
  created_at    TEXT NOT NULL,
  PRIMARY KEY (workspace_id, user_id)
);

CREATE TABLE job_postings (
  id                    TEXT PRIMARY KEY,
  workspace_id          TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  company_name          TEXT NOT NULL,
  title                 TEXT NOT NULL,
  company_size          TEXT CHECK (company_size IN ('large', 'mid')),
  employment_type       TEXT,
  location              TEXT,
  experience_min_years  INTEGER,
  posted_at             TEXT,
  deadline_at           TEXT,
  deadline_type         TEXT NOT NULL DEFAULT 'fixed'
                          CHECK (deadline_type IN ('fixed', 'rolling', 'until_filled')),
  source_url            TEXT,
  source_name           TEXT,
  responsibilities      TEXT NOT NULL DEFAULT '[]',
  requirements          TEXT NOT NULL DEFAULT '[]',
  preferred             TEXT NOT NULL DEFAULT '[]',
  fit_score             INTEGER CHECK (fit_score BETWEEN 0 AND 100),
  fit_rank              INTEGER,
  fit_strengths         TEXT NOT NULL DEFAULT '[]',
  fit_gaps              TEXT NOT NULL DEFAULT '[]',
  dedupe_key            TEXT NOT NULL,
  created_at            TEXT NOT NULL,
  updated_at            TEXT NOT NULL,
  UNIQUE (workspace_id, dedupe_key)
);
CREATE INDEX idx_jobs_ws_deadline ON job_postings (workspace_id, deadline_at);
CREATE INDEX idx_jobs_ws_created ON job_postings (workspace_id, created_at);

CREATE TABLE applications (
  id              TEXT PRIMARY KEY,
  workspace_id    TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  job_posting_id  TEXT NOT NULL UNIQUE REFERENCES job_postings(id) ON DELETE CASCADE,
  stage           TEXT NOT NULL DEFAULT 'reviewing'
                    CHECK (stage IN ('reviewing', 'preparing', 'submitted', 'document_passed',
                                     'interview', 'final', 'rejected', 'on_hold')),
  priority        INTEGER,
  submitted_at    TEXT,
  memo            TEXT NOT NULL DEFAULT '',
  created_at      TEXT NOT NULL,
  updated_at      TEXT NOT NULL
);
CREATE INDEX idx_apps_ws_stage ON applications (workspace_id, stage);

CREATE TABLE resumes (
  id              TEXT PRIMARY KEY,
  workspace_id    TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  application_id  TEXT UNIQUE REFERENCES applications(id) ON DELETE SET NULL,
  title           TEXT NOT NULL,
  content         TEXT NOT NULL,
  status          TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'ready', 'submitted')),
  created_at      TEXT NOT NULL,
  updated_at      TEXT NOT NULL
);
CREATE INDEX idx_resumes_ws ON resumes (workspace_id);

CREATE TABLE resume_versions (
  id            TEXT PRIMARY KEY,
  resume_id     TEXT NOT NULL REFERENCES resumes(id) ON DELETE CASCADE,
  version_no    INTEGER NOT NULL,
  content       TEXT NOT NULL,
  is_submitted  INTEGER NOT NULL DEFAULT 0 CHECK (is_submitted IN (0, 1)),
  created_by    TEXT REFERENCES users(id),
  created_at    TEXT NOT NULL,
  UNIQUE (resume_id, version_no)
);

CREATE TABLE cover_letters (
  id              TEXT PRIMARY KEY,
  workspace_id    TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  application_id  TEXT NOT NULL UNIQUE REFERENCES applications(id) ON DELETE CASCADE,
  status          TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'ready', 'submitted')),
  created_at      TEXT NOT NULL,
  updated_at      TEXT NOT NULL
);

CREATE TABLE cover_letter_items (
  id               TEXT PRIMARY KEY,
  cover_letter_id  TEXT NOT NULL REFERENCES cover_letters(id) ON DELETE CASCADE,
  question         TEXT NOT NULL,
  char_limit       INTEGER,
  answer           TEXT NOT NULL DEFAULT '',
  char_count       INTEGER NOT NULL DEFAULT 0,
  sort_order       INTEGER NOT NULL DEFAULT 0,
  updated_at       TEXT NOT NULL
);
CREATE INDEX idx_cl_items ON cover_letter_items (cover_letter_id, sort_order);

CREATE TABLE attachments (
  id              TEXT PRIMARY KEY,
  workspace_id    TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  application_id  TEXT REFERENCES applications(id) ON DELETE CASCADE,
  resume_id       TEXT REFERENCES resumes(id) ON DELETE CASCADE,
  uploaded_by     TEXT REFERENCES users(id),
  file_name       TEXT NOT NULL,
  r2_key          TEXT NOT NULL UNIQUE,
  mime_type       TEXT NOT NULL,
  size_bytes      INTEGER NOT NULL,
  created_at      TEXT NOT NULL,
  CHECK (application_id IS NOT NULL OR resume_id IS NOT NULL)
);
CREATE INDEX idx_att_app ON attachments (application_id);
CREATE INDEX idx_att_resume ON attachments (resume_id);

-- 자동 입력용 API 키 (설정 > API 키). 원문은 저장하지 않고 SHA-256 해시만 둔다.
CREATE TABLE api_keys (
  id            TEXT PRIMARY KEY,
  workspace_id  TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  name          TEXT NOT NULL,
  key_prefix    TEXT NOT NULL,
  key_hash      TEXT NOT NULL UNIQUE,
  scope         TEXT NOT NULL DEFAULT 'jobs:write',
  created_by    TEXT REFERENCES users(id),
  created_at    TEXT NOT NULL,
  last_used_at  TEXT,
  revoked_at    TEXT
);
