// 화면과 Worker가 함께 쓰는 상태 값과 타입. 설계서 2장 "상태 값은 처음부터 고정한다".

export const DEADLINE_TYPES = ["fixed", "rolling", "until_filled"] as const;
export type DeadlineType = (typeof DEADLINE_TYPES)[number];
export const DEADLINE_TYPE_LABELS: Record<DeadlineType, string> = {
  fixed: "마감일 확정",
  rolling: "수시채용",
  until_filled: "채용 시 마감",
};

export const STAGES = [
  "reviewing",
  "preparing",
  "submitted",
  "document_passed",
  "interview",
  "final",
  "rejected",
  "on_hold",
] as const;
export type Stage = (typeof STAGES)[number];
export const STAGE_LABELS: Record<Stage, string> = {
  reviewing: "검토 중",
  preparing: "준비 중",
  submitted: "제출 완료",
  document_passed: "서류 통과",
  interview: "면접",
  final: "최종",
  rejected: "불합격",
  on_hold: "보류",
};
/** 이 단계부터는 제출된 것으로 보고 자동 수집이 단계를 되돌리지 않는다. */
export const SUBMITTED_OR_LATER: Stage[] = ["submitted", "document_passed", "interview", "final", "rejected"];

export const DOC_STATUSES = ["draft", "ready", "submitted"] as const;
export type DocStatus = (typeof DOC_STATUSES)[number];
export const DOC_STATUS_LABELS: Record<DocStatus, string> = {
  draft: "초안",
  ready: "제출 준비 완료",
  submitted: "제출본(잠금)",
};

export const COMPANY_SIZES = ["large", "mid"] as const;
export type CompanySize = (typeof COMPANY_SIZES)[number];
export const COMPANY_SIZE_LABELS: Record<CompanySize, string> = { large: "대기업", mid: "중견기업" };

export interface JobPosting {
  id: string;
  company_name: string;
  title: string;
  company_size: CompanySize | null;
  employment_type: string | null;
  location: string | null;
  experience_min_years: number | null;
  posted_at: string | null;
  deadline_at: string | null;
  deadline_type: DeadlineType;
  source_url: string | null;
  source_name: string | null;
  responsibilities: string[];
  requirements: string[];
  preferred: string[];
  fit_score: number | null;
  fit_rank: number | null;
  fit_strengths: string[];
  fit_gaps: string[];
  created_at: string;
  updated_at: string;
}

export interface Application {
  id: string;
  job_posting_id: string;
  stage: Stage;
  priority: number | null;
  submitted_at: string | null;
  memo: string;
  created_at: string;
  updated_at: string;
}

/** 목록·칸반에서 쓰는 공고 + 지원 건 묶음 */
export interface JobListItem extends JobPosting {
  application: Application;
  resume_id: string | null;
  cover_letter_id: string | null;
}

export interface ResumeCareer {
  company: string;
  role: string;
  period: string;
  achievements: string[];
}
export interface ResumeContent {
  summary: string;
  careers: ResumeCareer[];
  skills: string[];
  certifications: string[];
  links: string[];
}
export const EMPTY_RESUME: ResumeContent = { summary: "", careers: [], skills: [], certifications: [], links: [] };

export interface Resume {
  id: string;
  application_id: string | null;
  title: string;
  content: ResumeContent;
  status: DocStatus;
  created_at: string;
  updated_at: string;
  company_name?: string | null;
  job_title?: string | null;
}

export interface ResumeVersion {
  id: string;
  version_no: number;
  is_submitted: boolean;
  created_at: string;
  created_by_email: string | null;
  content?: ResumeContent;
}

export interface CoverLetterItem {
  id: string;
  question: string;
  char_limit: number | null;
  answer: string;
  char_count: number;
  sort_order: number;
}

export interface CoverLetter {
  id: string;
  application_id: string;
  status: DocStatus;
  created_at: string;
  updated_at: string;
  company_name: string;
  job_title: string;
  job_posting_id: string;
  items: CoverLetterItem[];
}

export interface Attachment {
  id: string;
  application_id: string | null;
  resume_id: string | null;
  file_name: string;
  mime_type: string;
  size_bytes: number;
  created_at: string;
  uploaded_by_email: string | null;
}

export interface ApiKeyInfo {
  id: string;
  name: string;
  key_prefix: string;
  scope: string;
  created_at: string;
  last_used_at: string | null;
  revoked_at: string | null;
}

export interface Me {
  user: { id: string; email: string; display_name: string | null };
  workspace: { id: string; name: string };
  members: { user_id: string; email: string; display_name: string | null; role: "owner" | "member" }[];
  auth_mode: string;
}

/** 자기소개서 글자 수: 공백 포함, 이모지·한글도 한 글자로 센다. */
export function countChars(text: string): number {
  return Array.from(text.replace(/\r\n/g, "\n")).length;
}
