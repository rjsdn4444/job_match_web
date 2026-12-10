import { Link } from "react-router-dom";
import { STAGE_LABELS, STAGES, type Stage } from "../../shared/types";
import { fmtDate } from "../api";
import { Card, DDay, ErrorBox, Score, StageBadge } from "../components/ui";
import { useFetch } from "../hooks";

interface Row {
  id: string;
  company_name: string;
  title: string;
  deadline_at: string | null;
  deadline_type: string;
  fit_score: number | null;
  fit_rank: number | null;
  created_at: string;
  stage: Stage;
  priority: number | null;
}
interface Data {
  urgent: Row[];
  today: Row[];
  preparing: Row[];
  stage_counts: Record<Stage, number>;
}

function JobRows({ rows, empty }: { rows: Row[]; empty: string }) {
  if (!rows.length) return <p className="muted">{empty}</p>;
  return (
    <ul className="rows">
      {rows.map((r) => (
        <li key={r.id}>
          <Link to={`/jobs/${r.id}`}>
            <span className="row-main stack">
              <strong>{r.company_name}</strong>
              <span className="muted">{r.title}</span>
            </span>
            <span className="row-side">
              <Score score={r.fit_score} rank={r.fit_rank} />
              <DDay iso={r.deadline_at} type={r.deadline_type} />
              <StageBadge stage={r.stage} />
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

export default function Dashboard() {
  const { data, error } = useFetch<Data>("/api/dashboard", { cache: true });
  return (
    <div className="page">
      <div className="page-head">
        <h1>홈</h1>
        <span className="muted">{fmtDate(new Date().toISOString())} 기준</span>
      </div>
      <ErrorBox error={error} />
      {data && (
        <>
          <div className="stat-row" aria-label="단계별 지원 건수">
            {STAGES.map((s) => (
              <Link key={s} to={`/jobs?stage=${s}`} className="stat">
                <span>{STAGE_LABELS[s]}</span>
                <strong>{data.stage_counts[s] ?? 0}</strong>
              </Link>
            ))}
          </div>
          <div className="grid2">
            <Card title="마감 임박 (D-3 이내)">
              <JobRows rows={data.urgent} empty="3일 안에 마감되는 공고가 없습니다." />
            </Card>
            <Card title="오늘 새로 들어온 공고">
              <JobRows rows={data.today} empty="오늘 들어온 공고가 없습니다." />
            </Card>
          </div>
          <Card title="준비 중인 지원 건">
            <JobRows rows={data.preparing} empty="준비 중인 지원 건이 없습니다." />
          </Card>
        </>
      )}
    </div>
  );
}
