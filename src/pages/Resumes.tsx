import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import type { Resume } from "../../shared/types";
import { api, fmtDate } from "../api";
import { Card, DocBadge, ErrorBox, DocTabs } from "../components/ui";
import { useFetch } from "../hooks";

type Item = Omit<Resume, "content"> & { job_posting_id: string | null };

export default function Resumes() {
  const nav = useNavigate();
  const { data, error } = useFetch<{ resumes: Item[] }>("/api/resumes", { cache: true });
  const [err, setErr] = useState<string | null>(null);
  const base = data?.resumes.filter((r) => !r.application_id) ?? [];
  const copies = data?.resumes.filter((r) => r.application_id) ?? [];
  const baseId = base.length ? [...base].sort((a, b) => a.created_at.localeCompare(b.created_at))[0].id : null;

  async function createBase() {
    try {
      const r = await api.post<{ id: string }>("/api/resumes", { title: "기본 이력서" });
      nav(`/resumes/${r.id}`);
    } catch (e) {
      setErr((e as Error).message);
    }
  }

  return (
    <div className="page">
      <div className="page-head">
        <h1>이력서</h1>
      </div>
      <DocTabs current="resumes" />
      <ErrorBox error={error ?? err} />
      <Card title="기본 이력서">
        {data && !baseId && (
          <p>
            아직 기본 이력서가 없습니다. 기본 이력서를 만들어 두면 공고마다 복사해서 다듬을 수 있어요.{" "}
            <button className="btn primary small" onClick={createBase}>
              기본 이력서 만들기
            </button>
          </p>
        )}
        <ul className="rows">
          {base.map((r) => (
            <li key={r.id}>
              <Link to={`/resumes/${r.id}`}>
                <span className="row-main">
                  <strong>{r.title}</strong> {r.id === baseId ? <span className="badge plain">기본</span> : <span className="badge plain">사본</span>}
                </span>
                <span className="row-side">
                  <DocBadge status={r.status} />
                  <span className="muted small">수정 {fmtDate(r.updated_at, true)}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </Card>
      <Card title="회사별 이력서">
        {data && !copies.length && <p className="muted">공고 상세에서 "이 공고용 이력서 만들기"를 누르면 여기에 생깁니다.</p>}
        <ul className="rows">
          {copies.map((r) => (
            <li key={r.id}>
              <Link to={`/resumes/${r.id}`}>
                <span className="row-main">
                  <strong>{r.title}</strong> <span className="muted">{r.job_title}</span>
                </span>
                <span className="row-side">
                  <DocBadge status={r.status} />
                  <span className="muted small">수정 {fmtDate(r.updated_at, true)}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
