import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import type { Attachment, Resume, ResumeContent, ResumeVersion } from "../../shared/types";
import { api, fmtDate } from "../api";
import Attachments from "../components/Attachments";
import { Card, ConfirmButton, DocBadge, ErrorBox, LinesInput, BackLink } from "../components/ui";
import { saveStateLabel, useAutosave, useFetch } from "../hooks";

interface Data {
  resume: Resume;
  job_posting_id: string | null;
  versions: ResumeVersion[];
  attachments: Attachment[];
}
type Draft = { title: string; status: "draft" | "ready"; content: ResumeContent };

export default function ResumeEdit() {
  const { id } = useParams();
  const nav = useNavigate();
  const { data, error, setData, reload } = useFetch<Data>(`/api/resumes/${id}`);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [rev, setRev] = useState(0); // 버전 복원 시 입력칸을 새로 그리기 위한 값
  const [preview, setPreview] = useState<{ no: number; content: ResumeContent } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const loadedId = useRef<string | null>(null);
  const ready = !!data && data.resume.id === id && loadedId.current === id;
  const locked = data?.resume.status === "submitted";

  const autosave = useAutosave(
    draft,
    async (d) => {
      const res = await api.put<Data>(`/api/resumes/${id}`, d);
      setData((prev) => (prev ? { ...prev, versions: res.versions, resume: { ...prev.resume, updated_at: res.resume.updated_at } } : prev));
    },
    ready && !locked,
  );

  useEffect(() => {
    // 다른 이력서로 이동하면 새 데이터가 도착한 뒤에만 편집 상태를 바꾼다.
    if (data && data.resume.id === id && loadedId.current !== id) {
      loadedId.current = id;
      autosave.reset();
      setDraft({
        title: data.resume.title,
        status: data.resume.status === "ready" ? "ready" : "draft",
        content: data.resume.content,
      });
      setRev((r) => r + 1);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data?.resume.id, id]);

  if (error) return <ErrorBox error={error} />;
  if (!data || !draft || data.resume.id !== id) return <p className="muted">불러오는 중…</p>;
  const c = draft.content;
  const setC = (patch: Partial<ResumeContent>) => setDraft({ ...draft, content: { ...c, ...patch } });

  async function snapshot() {
    try {
      await autosave.flushNow();
      const res = await api.put<Data>(`/api/resumes/${id}`, { ...draft, snapshot: true });
      setData(res);
    } catch (e) {
      setErr((e as Error).message);
    }
  }

  async function showVersion(no: number) {
    try {
      const v = await api.get<{ content: ResumeContent }>(`/api/resumes/${id}/versions/${no}`);
      setPreview({ no, content: v.content });
    } catch (e) {
      setErr((e as Error).message);
    }
  }

  async function restore(no: number) {
    try {
      await autosave.flushNow();
      const res = await api.post<Data>(`/api/resumes/${id}/restore`, { version_no: no });
      autosave.reset();
      setData(res);
      setDraft({ ...draft!, content: res.resume.content });
      setRev((r) => r + 1);
      setPreview(null);
    } catch (e) {
      setErr((e as Error).message);
    }
  }

  async function duplicate() {
    try {
      const r = await api.post<{ id: string }>(`/api/resumes/${id}/duplicate`);
      setDraft(null);
      nav(`/resumes/${r.id}`);
    } catch (e) {
      setErr((e as Error).message);
    }
  }

  async function remove() {
    try {
      await api.del(`/api/resumes/${id}`);
      nav("/resumes");
    } catch (e) {
      setErr((e as Error).message);
    }
  }

  return (
    <div className="page">
      <BackLink to="/resumes" label="이력서" />
      <div className="page-head">
        <div>
          <h1 className="sr-only">{draft.title || "이력서"}</h1>
          <input
            className="title-input"
            aria-label="이력서 제목"
            value={draft.title}
            disabled={locked}
            onChange={(e) => setDraft({ ...draft, title: e.target.value })}
          />
          <div className="muted small">
            {data.resume.company_name ? (
              <Link to={`/jobs/${data.job_posting_id}`}>
                {data.resume.company_name} · {data.resume.job_title}
              </Link>
            ) : (
              "공고 연결 없음"
            )}
          </div>
        </div>
        <div className="actions">
          <span className="muted small">{saveStateLabel(autosave.state, autosave.error)}</span>
          {locked ? (
            <>
              <DocBadge status="submitted" />
              <button className="btn" onClick={duplicate}>
                사본으로 새 초안 만들기
              </button>
            </>
          ) : (
            <>
              <select aria-label="이력서 상태" value={draft.status} onChange={(e) => setDraft({ ...draft, status: e.target.value as Draft["status"] })}>
                <option value="draft">초안</option>
                <option value="ready">제출 준비 완료</option>
              </select>
              <button className="btn" onClick={snapshot}>
                버전 저장
              </button>
            </>
          )}
        </div>
      </div>
      {locked && <div className="notice">제출본이라 잠겨 있습니다. 고치려면 사본을 만들어 작업하세요.</div>}
      <ErrorBox error={err} />

      <div className="detail">
        <div className="detail-main" key={rev}>
          <Card title="한 줄 소개">
            <textarea aria-label="한 줄 소개" rows={2} value={c.summary} disabled={locked} onChange={(e) => setC({ summary: e.target.value })} />
          </Card>

          <Card
            title="경력"
            actions={
              !locked && (
                <button
                  className="btn small"
                  onClick={() => setC({ careers: [...c.careers, { company: "", role: "", period: "", achievements: [] }] })}
                >
                  + 경력 추가
                </button>
              )
            }
          >
            {c.careers.length === 0 && <p className="muted">경력이 없습니다. 없는 경력·수치는 빈칸으로 두세요.</p>}
            {c.careers.map((k, i) => {
              const setK = (patch: Partial<typeof k>) =>
                setC({ careers: c.careers.map((x, j) => (j === i ? { ...x, ...patch } : x)) });
              return (
                <div className="career" key={i}>
                  <div className="form-grid three">
                    <label>
                      회사
                      <input value={k.company} disabled={locked} onChange={(e) => setK({ company: e.target.value })} />
                    </label>
                    <label>
                      역할
                      <input value={k.role} disabled={locked} onChange={(e) => setK({ role: e.target.value })} />
                    </label>
                    <label>
                      기간
                      <input
                        value={k.period}
                        placeholder="2019.03 – 2024.10"
                        disabled={locked}
                        onChange={(e) => setK({ period: e.target.value })}
                      />
                    </label>
                  </div>
                  <label>
                    성과 (한 줄에 하나)
                    <LinesInput value={k.achievements} disabled={locked} onChange={(v) => setK({ achievements: v })} />
                  </label>
                  {!locked && (
                    <div className="career-actions">
                      <button
                        className="link"
                        disabled={i === 0}
                        onClick={() => {
                          const a = [...c.careers];
                          [a[i - 1], a[i]] = [a[i], a[i - 1]];
                          setC({ careers: a });
                          setRev((r) => r + 1);
                        }}
                      >
                        ↑ 위로
                      </button>
                      <ConfirmButton
                        label="이 경력 삭제"
                        message="삭제할까요?"
                        onConfirm={() => {
                          setC({ careers: c.careers.filter((_, j) => j !== i) });
                          setRev((r) => r + 1);
                        }}
                      />
                    </div>
                  )}
                </div>
              );
            })}
          </Card>

          <div className="grid2">
            <Card title="기술 (한 줄에 하나)">
              <LinesInput label="기술" value={c.skills} disabled={locked} onChange={(v) => setC({ skills: v })} />
            </Card>
            <Card title="자격증 (한 줄에 하나)">
              <LinesInput label="자격증" value={c.certifications} disabled={locked} onChange={(v) => setC({ certifications: v })} />
            </Card>
          </div>
          <Card title="링크 (포트폴리오, 기사 등 한 줄에 하나)">
            <LinesInput label="링크" value={c.links} disabled={locked} onChange={(v) => setC({ links: v })} />
          </Card>
        </div>

        <aside className="detail-side">
          <Card title="버전 기록">
            <ul className="rows versions">
              {data.versions.map((v) => (
                <li key={v.id}>
                  <button className="link" onClick={() => showVersion(v.version_no)}>
                    v{v.version_no}
                  </button>
                  {v.is_submitted && <span className="badge doc-submitted">제출본</span>}
                  <span className="muted small">
                    {fmtDate(v.created_at, true)}
                    {v.created_by_email ? ` · ${v.created_by_email.split("@")[0]}` : ""}
                  </span>
                </li>
              ))}
            </ul>
            <p className="muted small">자동 저장은 10분마다 버전을 남깁니다. 지금 상태를 남기려면 "버전 저장"을 누르세요.</p>
          </Card>
          {preview && (
            <Card
              title={`v${preview.no} 미리보기`}
              actions={
                <button className="link" onClick={() => setPreview(null)}>
                  닫기
                </button>
              }
            >
              <VersionPreview content={preview.content} />
              {!locked && (
                <ConfirmButton
                  className="btn small"
                  label="이 버전으로 복원"
                  message="현재 내용은 새 버전으로 남기고 복원합니다."
                  confirmLabel="복원"
                  onConfirm={() => restore(preview.no)}
                />
              )}
            </Card>
          )}
          <Card title="첨부 (포트폴리오 PDF 등)">
            <Attachments items={data.attachments} target={{ resume_id: data.resume.id }} onChange={reload} />
          </Card>
          {!locked && (
            <ConfirmButton
              label="이 이력서 삭제"
              message="이력서와 버전 기록, 첨부가 모두 삭제됩니다."
              confirmLabel="삭제"
              onConfirm={remove}
            />
          )}
        </aside>
      </div>
    </div>
  );
}

function VersionPreview({ content }: { content: ResumeContent }) {
  return (
    <div className="preview">
      {content.summary && <p>{content.summary}</p>}
      {content.careers.map((k, i) => (
        <div key={i}>
          <strong>{k.company}</strong> {k.role} <span className="muted">{k.period}</span>
          <ul className="bullets">
            {k.achievements.map((a, j) => (
              <li key={j}>{a}</li>
            ))}
          </ul>
        </div>
      ))}
      {content.skills.length > 0 && <p className="small">기술: {content.skills.join(", ")}</p>}
      {content.certifications.length > 0 && <p className="small">자격증: {content.certifications.join(", ")}</p>}
    </div>
  );
}
