import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import {
  type Attachment,
  DEADLINE_TYPE_LABELS,
  type DocStatus,
  type JobListItem,
  STAGE_LABELS,
  STAGES,
  type Stage,
} from "../../shared/types";
import { api, fmtDate } from "../api";
import Attachments from "../components/Attachments";
import { BulletList, Card, ConfirmButton, DDay, DocBadge, ErrorBox, Score, SizeBadge, BackLink } from "../components/ui";
import { saveStateLabel, useAutosave, useFetch } from "../hooks";

interface Detail {
  job: JobListItem;
  resume: { id: string; title: string; status: DocStatus; updated_at: string } | null;
  cover_letter: { id: string; status: DocStatus; updated_at: string; item_count: number } | null;
  attachments: Attachment[];
}

/** "지원동기 (500자)" 같은 줄에서 글자 수 제한을 읽는다. */
function parseQuestions(text: string) {
  return text
    .split("\n")
    .map((s) => s.trim())
    .filter(Boolean)
    .map((line) => {
      const m = line.match(/[(（\[]\s*(?:최대\s*)?([\d,]+)\s*자(?:\s*이내)?\s*[)）\]]\s*$/);
      return { question: line, char_limit: m ? Number(m[1].replace(/,/g, "")) : null };
    });
}

export default function JobDetail() {
  const { id } = useParams();
  const nav = useNavigate();
  const location = useLocation();
  const notice = (location.state as { notice?: string } | null)?.notice;
  const { data, error, reload, setData } = useFetch<Detail>(`/api/jobs/${id}`);
  const [actionError, setActionError] = useState<string | null>(null);
  const [memo, setMemo] = useState<string | null>(null);
  const [questions, setQuestions] = useState<string | null>(null);
  const [pendingStage, setPendingStage] = useState<Stage | null>(null);

  useEffect(() => {
    if (data && memo === null) setMemo(data.job.application.memo);
  }, [data, memo]);

  const appId = data?.job.application.id;
  const memoSave = useAutosave(
    memo,
    async (v) => {
      await api.patch(`/api/applications/${appId}`, { memo: v });
    },
    !!appId,
  );

  if (error) return <ErrorBox error={error} />;
  if (!data) return <p className="muted">불러오는 중…</p>;
  const { job } = data;
  const app = job.application;

  async function patch(body: Record<string, unknown>) {
    setActionError(null);
    try {
      const res = await api.patch<{ application: JobListItem["application"] }>(`/api/applications/${app.id}`, body);
      setData((d) => (d ? { ...d, job: { ...d.job, application: res.application } } : d));
      if (body.stage) void reload();
    } catch (e) {
      setActionError((e as Error).message);
    }
  }

  const PRE_SUBMIT: Stage[] = ["reviewing", "preparing", "on_hold"];
  async function changeStage(stage: Stage) {
    // 처음 제출 단계로 넘어가면 문서가 잠기므로 한 번 더 확인한다.
    if (PRE_SUBMIT.includes(app.stage) && !PRE_SUBMIT.includes(stage) && stage !== "rejected") {
      setPendingStage(stage);
      return;
    }
    await patch({ stage });
  }

  async function makeResume() {
    try {
      const r = await api.post<{ id: string }>(`/api/applications/${app.id}/resume`);
      nav(`/resumes/${r.id}`);
    } catch (e) {
      setActionError((e as Error).message);
    }
  }

  async function makeCoverLetter() {
    try {
      const r = await api.post<{ id: string }>(`/api/applications/${app.id}/cover-letter`, {
        questions: parseQuestions(questions ?? ""),
      });
      nav(`/cover-letters/${r.id}`);
    } catch (e) {
      setActionError((e as Error).message);
    }
  }

  async function removeJob() {
    try {
      await api.del(`/api/jobs/${job.id}`);
      nav("/jobs");
    } catch (e) {
      setActionError((e as Error).message);
    }
  }

  return (
    <div className="page">
      <BackLink to="/jobs" label="공고" />
      {notice && <div className="notice">{notice}</div>}
      <div className="detail">
        <div className="detail-main">
          <Card>
            <div className="job-title">
              <div>
                <div className="muted">
                  {job.company_name} <SizeBadge size={job.company_size} />
                </div>
                <h1>{job.title}</h1>
              </div>
              <DDay iso={job.deadline_at} type={job.deadline_type} />
            </div>
            <dl className="facts">
              <dt>마감</dt>
              <dd>
                {job.deadline_at ? fmtDate(job.deadline_at, true) : DEADLINE_TYPE_LABELS[job.deadline_type]}
              </dd>
              <dt>근무지</dt>
              <dd>{job.location ?? "-"}</dd>
              <dt>고용 형태</dt>
              <dd>{job.employment_type ?? "확인 안 됨"}</dd>
              <dt>경력</dt>
              <dd>
                {job.experience_min_years === null ? "-" : job.experience_min_years === 0 ? "신입 가능" : `${job.experience_min_years}년 이상`}
              </dd>
              <dt>출처</dt>
              <dd>
                {job.source_url ? (
                  <a href={job.source_url} target="_blank" rel="noreferrer noopener">
                    {job.source_name ?? "원본 공고"} ↗
                  </a>
                ) : (
                  job.source_name ?? "-"
                )}
              </dd>
              <dt>등록 / 갱신</dt>
              <dd>
                {fmtDate(job.created_at)} / {fmtDate(job.updated_at)}
              </dd>
            </dl>
          </Card>
          <Card title="담당 업무">
            <BulletList items={job.responsibilities} />
          </Card>
          <div className="grid2">
            <Card title="필수 요건">
              <BulletList items={job.requirements} />
            </Card>
            <Card title="우대 요건">
              <BulletList items={job.preferred} />
            </Card>
          </div>
        </div>

        <aside className="detail-side">
          <Card title="적합도">
            <div className="big-score">
              <Score score={job.fit_score} rank={job.fit_rank} />
            </div>
            <h3>강점</h3>
            <BulletList items={job.fit_strengths} />
            <h3>부족한 점</h3>
            <BulletList items={job.fit_gaps} />
          </Card>

          <Card title="지원 건">
            <label>
              단계
              <select value={app.stage} onChange={(e) => changeStage(e.target.value as Stage)}>
                {STAGES.map((s) => (
                  <option key={s} value={s}>
                    {STAGE_LABELS[s]}
                  </option>
                ))}
              </select>
            </label>
            <label>
              우선순위 (1이 가장 급함)
              <input
                type="number"
                min={1}
                max={99}
                value={app.priority ?? ""}
                onChange={(e) => patch({ priority: e.target.value === "" ? null : Number(e.target.value) })}
              />
            </label>
            {pendingStage && (
              <div className="confirm-box">
                <p>
                  <strong>{STAGE_LABELS[pendingStage]}</strong>(으)로 바꾸면 연결된 이력서·자기소개서가 제출본으로 잠깁니다.
                </p>
                <button
                  className="btn small primary"
                  onClick={async () => {
                    const s = pendingStage;
                    setPendingStage(null);
                    await patch({ stage: s });
                  }}
                >
                  바꾸고 잠그기
                </button>{" "}
                <button className="btn small" onClick={() => setPendingStage(null)}>
                  취소
                </button>
              </div>
            )}
            {app.submitted_at && <p className="muted small">제출 일시: {fmtDate(app.submitted_at, true)}</p>}
            <label>
              메모 <span className="muted small">{saveStateLabel(memoSave.state, memoSave.error)}</span>
              <textarea rows={5} value={memo ?? ""} onChange={(e) => setMemo(e.target.value)} placeholder="추천 경로, 담당자, 면접 일정 등" />
            </label>
          </Card>

          <Card title="서류">
            <div className="doc-line">
              <span>이력서</span>
              {data.resume ? (
                <>
                  <Link to={`/resumes/${data.resume.id}`}>{data.resume.title}</Link>
                  <DocBadge status={data.resume.status} />
                </>
              ) : (
                <button className="btn small" onClick={makeResume}>
                  이 공고용 이력서 만들기
                </button>
              )}
            </div>
            <div className="doc-line">
              <span>자기소개서</span>
              {data.cover_letter ? (
                <>
                  <Link to={`/cover-letters/${data.cover_letter.id}`}>문항 {data.cover_letter.item_count}개</Link>
                  <DocBadge status={data.cover_letter.status} />
                </>
              ) : questions === null ? (
                <button className="btn small" onClick={() => setQuestions("")}>
                  자기소개서 작성
                </button>
              ) : null}
            </div>
            {!data.cover_letter && questions !== null && (
              <div className="q-box">
                <label>
                  문항 (한 줄에 하나, 끝에 "(500자)"처럼 적으면 글자 수 제한으로 인식)
                  <textarea rows={4} value={questions} onChange={(e) => setQuestions(e.target.value)} />
                </label>
                <button className="btn primary small" onClick={makeCoverLetter}>
                  만들고 편집하기
                </button>
              </div>
            )}
          </Card>

          <Card title="첨부 파일">
            <Attachments items={data.attachments} target={{ application_id: app.id }} onChange={reload} />
          </Card>
          <ErrorBox error={actionError} />
          <ConfirmButton
            label="이 공고 삭제"
            message="공고·지원 건·자기소개서·첨부 파일이 모두 삭제됩니다. 되돌릴 수 없습니다."
            confirmLabel="삭제"
            onConfirm={removeJob}
          />
        </aside>
      </div>
    </div>
  );
}
