import { useState } from "react";
import { Link } from "react-router-dom";
import { type JobListItem, STAGE_LABELS, STAGES, type Stage } from "../../shared/types";
import { api } from "../api";
import { DDay, ErrorBox, Score } from "../components/ui";
import { useFetch } from "../hooks";

const PRE_SUBMIT: Stage[] = ["reviewing", "preparing", "on_hold"];

/** 지원 현황 칸반: 카드를 다른 칸으로 끌어 놓으면 단계가 바뀐다. */
export default function Applications() {
  const { data, error, setData, reload } = useFetch<{ jobs: JobListItem[] }>("/api/jobs?sort=deadline&include_closed=1", { cache: true });
  const [dragId, setDragId] = useState<string | null>(null);
  const [over, setOver] = useState<Stage | null>(null);
  const [pending, setPending] = useState<{ job: JobListItem; stage: Stage } | null>(null);
  const [moveError, setMoveError] = useState<string | null>(null);

  async function move(job: JobListItem, stage: Stage) {
    setMoveError(null);
    // 화면 먼저 바꾸고, 실패하면 다시 불러온다.
    setData((d) =>
      d ? { jobs: d.jobs.map((j) => (j.id === job.id ? { ...j, application: { ...j.application, stage } } : j)) } : d,
    );
    try {
      await api.patch(`/api/applications/${job.application.id}`, { stage });
    } catch (e) {
      setMoveError((e as Error).message);
      void reload();
    }
  }

  function drop(stage: Stage) {
    setOver(null);
    const job = data?.jobs.find((j) => j.id === dragId);
    setDragId(null);
    if (job) requestMove(job, stage);
  }

  function requestMove(job: JobListItem, stage: Stage) {
    if (job.application.stage === stage) return;
    if (PRE_SUBMIT.includes(job.application.stage) && !PRE_SUBMIT.includes(stage) && stage !== "rejected") {
      setPending({ job, stage });
      return;
    }
    void move(job, stage);
  }

  return (
    <div className="page wide">
      <div className="page-head">
        <h1>지원 현황</h1>
        <span className="muted small">카드를 다른 칸으로 끌거나 카드의 단계 메뉴를 바꾸면 단계가 바뀝니다. 마감된 공고도 함께 보입니다.</span>
      </div>
      <ErrorBox error={error ?? moveError} />
      {pending && (
        <div className="confirm-box">
          <strong>{pending.job.company_name}</strong>을(를) <strong>{STAGE_LABELS[pending.stage]}</strong>(으)로 옮기면 이력서·자기소개서가
          제출본으로 잠깁니다.{" "}
          <button
            className="btn small primary"
            onClick={() => {
              void move(pending.job, pending.stage);
              setPending(null);
            }}
          >
            옮기고 잠그기
          </button>{" "}
          <button className="btn small" onClick={() => setPending(null)}>
            취소
          </button>
        </div>
      )}
      <div className="kanban">
        {STAGES.map((stage) => {
          const cards = data?.jobs.filter((j) => j.application.stage === stage) ?? [];
          return (
            <div
              key={stage}
              className={`column ${over === stage ? "over" : ""}`}
              onDragOver={(e) => {
                e.preventDefault();
                setOver(stage);
              }}
              onDragLeave={() => setOver((o) => (o === stage ? null : o))}
              onDrop={(e) => {
                e.preventDefault();
                drop(stage);
              }}
            >
              <div className="column-head">
                {STAGE_LABELS[stage]} <span className="muted">{cards.length}</span>
              </div>
              {cards.map((j) => (
                <div
                  key={j.id}
                  className="kcard"
                  draggable
                  onDragStart={(e) => {
                    setDragId(j.id);
                    e.dataTransfer.effectAllowed = "move";
                  }}
                  onDragEnd={() => setDragId(null)}
                >
                  <Link to={`/jobs/${j.id}`}>
                    <strong>{j.company_name}</strong>
                    <span>{j.title}</span>
                  </Link>
                  <div className="kcard-foot">
                    <Score score={j.fit_score} />
                    <DDay iso={j.deadline_at} type={j.deadline_type} />
                    {j.application.priority && <span className="badge plain">P{j.application.priority}</span>}
                  </div>
                  <select
                    className="kcard-move"
                    aria-label="단계 변경"
                    value={stage}
                    onChange={(e) => requestMove(j, e.target.value as Stage)}
                  >
                    {STAGES.map((s) => (
                      <option key={s} value={s}>
                        {STAGE_LABELS[s]}
                      </option>
                    ))}
                  </select>
                </div>
              ))}
            </div>
          );
        })}
      </div>
    </div>
  );
}
