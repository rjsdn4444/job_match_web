import { Link, useSearchParams } from "react-router-dom";
import { COMPANY_SIZE_LABELS, COMPANY_SIZES, type JobListItem, STAGE_LABELS, STAGES } from "../../shared/types";
import { fmtDate } from "../api";
import { DDay, ErrorBox, Score, SizeBadge, StageBadge } from "../components/ui";
import { useFetch } from "../hooks";

export default function Jobs() {
  const [params, setParams] = useSearchParams();
  const sort = params.get("sort") ?? "fit";
  const query = new URLSearchParams(params);
  if (!query.get("sort")) query.set("sort", "fit");
  const { data, error, loading } = useFetch<{ jobs: JobListItem[] }>(`/api/jobs?${query}`, { cache: true });

  const set = (k: string, v: string) => {
    const p = new URLSearchParams(params);
    if (v) p.set(k, v);
    else p.delete(k);
    setParams(p, { replace: true });
  };

  return (
    <div className="page">
      <div className="page-head">
        <h1>공고</h1>
        <Link className="btn primary" to="/jobs/new">
          + 공고 직접 추가
        </Link>
      </div>
      <div className="filters">
        <label>
          정렬
          <select value={sort} onChange={(e) => set("sort", e.target.value)}>
            <option value="fit">적합도순</option>
            <option value="deadline">마감 임박순</option>
            <option value="recent">최근 등록순</option>
          </select>
        </label>
        <label>
          회사 규모
          <select value={params.get("company_size") ?? ""} onChange={(e) => set("company_size", e.target.value)}>
            <option value="">전체</option>
            {COMPANY_SIZES.map((s) => (
              <option key={s} value={s}>
                {COMPANY_SIZE_LABELS[s]}
              </option>
            ))}
          </select>
        </label>
        <label>
          단계
          <select value={params.get("stage") ?? ""} onChange={(e) => set("stage", e.target.value)}>
            <option value="">전체</option>
            {STAGES.map((s) => (
              <option key={s} value={s}>
                {STAGE_LABELS[s]}
              </option>
            ))}
          </select>
        </label>
        <label className="search">
          검색
          <input
            type="search"
            enterKeyHint="search"
            defaultValue={params.get("q") ?? ""}
            placeholder="회사명·제목"
            onKeyDown={(e) => e.key === "Enter" && set("q", (e.target as HTMLInputElement).value)}
          />
        </label>
        <label className="check">
          <input
            type="checkbox"
            checked={params.get("include_closed") === "1"}
            onChange={(e) => set("include_closed", e.target.checked ? "1" : "")}
          />
          마감된 공고 포함
        </label>
      </div>
      <ErrorBox error={error} />
      {loading && !data && <p className="muted">불러오는 중…</p>}
      {data && !data.jobs.length && <p className="muted">조건에 맞는 공고가 없습니다.</p>}
      {data && data.jobs.length > 0 && (
        <table className="table jobs-table">
          <thead>
            <tr>
              <th>적합도</th>
              <th>회사 / 공고</th>
              <th>마감</th>
              <th>단계</th>
              <th>등록</th>
            </tr>
          </thead>
          <tbody>
            {data.jobs.map((j) => (
              <tr key={j.id}>
                <td className="c-score">
                  <Score score={j.fit_score} rank={j.fit_rank} />
                </td>
                <td className="c-job">
                  <Link to={`/jobs/${j.id}`} className="job-cell">
                    <span className="company">
                      <strong>{j.company_name}</strong> <SizeBadge size={j.company_size} />
                    </span>
                    <span>{j.title}</span>
                  </Link>
                </td>
                <td className="c-deadline">
                  <DDay iso={j.deadline_at} type={j.deadline_type} />
                  <div className="muted small">{j.deadline_at ? fmtDate(j.deadline_at) : ""}</div>
                </td>
                <td className="c-stage">
                  <StageBadge stage={j.application.stage} />
                </td>
                <td className="c-created muted small">{fmtDate(j.created_at)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
