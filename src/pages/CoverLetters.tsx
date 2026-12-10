import { Link } from "react-router-dom";
import type { DocStatus, Stage } from "../../shared/types";
import { fmtDate } from "../api";
import { Card, DDay, DocBadge, ErrorBox, StageBadge, DocTabs } from "../components/ui";
import { useFetch } from "../hooks";

interface Item {
  id: string;
  status: DocStatus;
  updated_at: string;
  company_name: string;
  job_title: string;
  job_posting_id: string;
  deadline_at: string | null;
  stage: Stage;
  item_count: number;
  answered_count: number;
  total_chars: number;
  total_limit: number;
}

export default function CoverLetters() {
  const { data, error } = useFetch<{ cover_letters: Item[] }>("/api/cover-letters", { cache: true });
  return (
    <div className="page">
      <div className="page-head">
        <h1>자기소개서</h1>
      </div>
      <DocTabs current="cover-letters" />
      <ErrorBox error={error} />
      <Card>
        {data && !data.cover_letters.length && (
          <p className="muted">공고 상세에서 "자기소개서 작성"을 누르면 공고별 자기소개서가 생깁니다.</p>
        )}
        <ul className="rows">
          {data?.cover_letters.map((c) => {
            const pct = c.item_count ? Math.round((c.answered_count / c.item_count) * 100) : 0;
            return (
              <li key={c.id}>
                <Link to={`/cover-letters/${c.id}`}>
                  <span className="row-main">
                    <strong>{c.company_name}</strong> <span className="muted">{c.job_title}</span>
                    <span className="progress" title={`${c.answered_count}/${c.item_count} 문항 작성`}>
                      <span style={{ width: `${pct}%` }} />
                    </span>
                    <span className="small muted">
                      {c.answered_count}/{c.item_count} 문항
                      {c.total_limit ? ` · ${c.total_chars.toLocaleString()}/${c.total_limit.toLocaleString()}자` : ""}
                    </span>
                  </span>
                  <span className="row-side">
                    <DDay iso={c.deadline_at} />
                    <StageBadge stage={c.stage} />
                    <DocBadge status={c.status} />
                    <span className="muted small">{fmtDate(c.updated_at, true)}</span>
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      </Card>
    </div>
  );
}
