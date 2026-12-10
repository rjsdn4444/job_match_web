import { type FormEvent, useState } from "react";
import { useNavigate } from "react-router-dom";
import { COMPANY_SIZE_LABELS, COMPANY_SIZES, DEADLINE_TYPE_LABELS, DEADLINE_TYPES } from "../../shared/types";
import { api, kstLocalToIso } from "../api";
import { Card, ErrorBox, LinesInput, BackLink } from "../components/ui";

export default function JobNew() {
  const nav = useNavigate();
  const [f, setF] = useState({
    company_name: "",
    title: "",
    company_size: "",
    employment_type: "",
    location: "",
    experience_min_years: "",
    deadline_type: "fixed",
    deadline_at: "",
    source_url: "",
    source_name: "",
    fit_score: "",
  });
  const [lists, setLists] = useState({ responsibilities: [] as string[], requirements: [] as string[], preferred: [] as string[] });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const bind = (k: keyof typeof f) => ({
    value: f[k],
    onChange: (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value }),
  });

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await api.post<{ id: string; created: boolean }>("/api/jobs", {
        ...f,
        company_size: f.company_size || null,
        experience_min_years: f.experience_min_years === "" ? null : Number(f.experience_min_years),
        fit_score: f.fit_score === "" ? null : Number(f.fit_score),
        deadline_at: f.deadline_type === "fixed" ? kstLocalToIso(f.deadline_at) : null,
        ...lists,
      });
      nav(`/jobs/${res.id}`, { state: { notice: res.created ? "공고를 추가했습니다." : "같은 공고가 있어 내용을 갱신했습니다." } });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="page narrow">
      <BackLink to="/jobs" label="공고" />
      <div className="page-head">
        <h1>공고 직접 추가</h1>
      </div>
      <form onSubmit={submit}>
        <Card title="기본 정보">
          <div className="form-grid">
            <label>
              회사명 *
              <input required {...bind("company_name")} />
            </label>
            <label>
              공고 제목 *
              <input required {...bind("title")} />
            </label>
            <label>
              회사 규모
              <select {...bind("company_size")}>
                <option value="">모름</option>
                {COMPANY_SIZES.map((s) => (
                  <option key={s} value={s}>
                    {COMPANY_SIZE_LABELS[s]}
                  </option>
                ))}
              </select>
            </label>
            <label>
              고용 형태
              <input placeholder="정규직 등 (모르면 비워 두기)" {...bind("employment_type")} />
            </label>
            <label>
              근무지
              <input placeholder="서울 중구" {...bind("location")} />
            </label>
            <label>
              최소 경력(년)
              <input type="number" min={0} max={50} placeholder="신입 가능이면 0" {...bind("experience_min_years")} />
            </label>
            <label>
              마감 유형
              <select {...bind("deadline_type")}>
                {DEADLINE_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {DEADLINE_TYPE_LABELS[t]}
                  </option>
                ))}
              </select>
            </label>
            {f.deadline_type === "fixed" && (
              <label>
                마감 일시 (한국 시간)
                <input type="datetime-local" {...bind("deadline_at")} />
              </label>
            )}
            <label>
              원본 링크
              <input type="url" placeholder="https://" {...bind("source_url")} />
            </label>
            <label>
              출처
              <input placeholder="잡코리아, 사람인, 회사 홈페이지…" {...bind("source_name")} />
            </label>
            <label>
              적합도 점수 (0–100)
              <input type="number" min={0} max={100} {...bind("fit_score")} />
            </label>
          </div>
        </Card>
        <Card title="공고 내용 (한 줄에 하나씩)">
          <label>
            담당 업무
            <LinesInput value={lists.responsibilities} onChange={(v) => setLists({ ...lists, responsibilities: v })} />
          </label>
          <label>
            필수 요건
            <LinesInput value={lists.requirements} onChange={(v) => setLists({ ...lists, requirements: v })} />
          </label>
          <label>
            우대 요건
            <LinesInput value={lists.preferred} onChange={(v) => setLists({ ...lists, preferred: v })} />
          </label>
        </Card>
        <ErrorBox error={error} />
        <div className="form-actions">
          <button type="button" className="btn" onClick={() => nav(-1)}>
            취소
          </button>
          <button className="btn primary" disabled={busy}>
            {busy ? "저장 중…" : "저장"}
          </button>
        </div>
      </form>
    </div>
  );
}
