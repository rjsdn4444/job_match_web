import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { type CoverLetter, countChars } from "../../shared/types";
import { api, fmtDate } from "../api";
import { Card, ConfirmButton, DocBadge, ErrorBox, BackLink } from "../components/ui";
import { saveStateLabel, useAutosave, useFetch } from "../hooks";

interface DraftItem {
  id: string;
  question: string;
  char_limit: number | null;
  answer: string;
}
interface Draft {
  status: "draft" | "ready";
  items: DraftItem[];
}

function Counter({ text, limit }: { text: string; limit: number | null }) {
  const n = countChars(text);
  const noSpace = countChars(text.replace(/\s/g, ""));
  const over = limit !== null && n > limit;
  return (
    <span className={`counter ${over ? "over" : limit && n > limit * 0.9 ? "near" : ""}`}>
      {n.toLocaleString()}
      {limit ? ` / ${limit.toLocaleString()}자` : "자"} <span className="muted">(공백 제외 {noSpace.toLocaleString()})</span>
    </span>
  );
}

export default function CoverLetterEdit() {
  const { id } = useParams();
  const nav = useNavigate();
  const { data, error, setData } = useFetch<{ cover_letter: CoverLetter }>(`/api/cover-letters/${id}`);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const cl = data?.cover_letter;
  const locked = cl?.status === "submitted";

  useEffect(() => {
    if (cl && !draft)
      setDraft({
        status: cl.status === "ready" ? "ready" : "draft",
        items: cl.items.map(({ id, question, char_limit, answer }) => ({ id, question, char_limit, answer })),
      });
  }, [cl, draft]);

  const autosave = useAutosave(
    draft,
    async (d) => {
      // 문항이 빈 줄은 저장하지 않는다 (입력 중인 새 문항).
      const res = await api.put<{ cover_letter: CoverLetter }>(`/api/cover-letters/${id}`, {
        status: d.status,
        items: d.items.filter((i) => i.question.trim()),
      });
      setData((prev) => (prev ? { cover_letter: { ...prev.cover_letter, updated_at: res.cover_letter.updated_at } } : prev));
    },
    !!cl && !locked,
  );

  if (error) return <ErrorBox error={error} />;
  if (!cl || !draft) return <p className="muted">불러오는 중…</p>;

  const setItem = (i: number, patch: Partial<DraftItem>) =>
    setDraft({ ...draft, items: draft.items.map((x, j) => (j === i ? { ...x, ...patch } : x)) });
  const move = (i: number, d: -1 | 1) => {
    const a = [...draft.items];
    const j = i + d;
    if (j < 0 || j >= a.length) return;
    [a[i], a[j]] = [a[j], a[i]];
    setDraft({ ...draft, items: a });
  };

  async function remove() {
    try {
      await api.del(`/api/cover-letters/${id}`);
      nav("/cover-letters");
    } catch (e) {
      setErr((e as Error).message);
    }
  }

  return (
    <div className="page narrow">
      <BackLink to="/cover-letters" label="자기소개서" />
      <div className="page-head">
        <div>
          <h1>{cl.company_name} 자기소개서</h1>
          <Link className="muted small" to={`/jobs/${cl.job_posting_id}`}>
            {cl.job_title}
          </Link>
        </div>
        <div className="actions">
          <span className="muted small">{saveStateLabel(autosave.state, autosave.error)}</span>
          {locked ? (
            <DocBadge status="submitted" />
          ) : (
            <select aria-label="자기소개서 상태" value={draft.status} onChange={(e) => setDraft({ ...draft, status: e.target.value as Draft["status"] })}>
              <option value="draft">초안</option>
              <option value="ready">제출 준비 완료</option>
            </select>
          )}
        </div>
      </div>
      {locked && <div className="notice">제출본이라 잠겨 있습니다. 내용은 복사해서 다른 곳에 쓸 수 있어요.</div>}
      <ErrorBox error={err} />

      {draft.items.map((it, i) => (
        <Card
          key={it.id}
          title={`문항 ${i + 1}`}
          actions={
            !locked && (
              <>
                <button className="link" aria-label={`문항 ${i + 1} 위로 옮기기`} disabled={i === 0} onClick={() => move(i, -1)}>
                  ↑
                </button>
                <button className="link" aria-label={`문항 ${i + 1} 아래로 옮기기`} disabled={i === draft.items.length - 1} onClick={() => move(i, 1)}>
                  ↓
                </button>
                <ConfirmButton
                  label="삭제"
                  message="이 문항과 답변을 삭제할까요?"
                  confirmLabel="삭제"
                  onConfirm={() => setDraft({ ...draft, items: draft.items.filter((_, j) => j !== i) })}
                />
              </>
            )
          }
        >
          <div className="q-row">
            <textarea
              className="question"
              aria-label={`문항 ${i + 1} 질문`}
              rows={2}
              value={it.question}
              disabled={locked}
              placeholder="문항 원문을 그대로 붙여 넣으세요"
              onChange={(e) => setItem(i, { question: e.target.value })}
            />
            <label className="limit">
              글자 수 제한
              <input
                type="number"
                min={1}
                value={it.char_limit ?? ""}
                disabled={locked}
                placeholder="없음"
                onChange={(e) => setItem(i, { char_limit: e.target.value === "" ? null : Number(e.target.value) })}
              />
            </label>
          </div>
          <textarea
            className="answer"
            aria-label={`문항 ${i + 1} 답변`}
            rows={12}
            value={it.answer}
            disabled={locked}
            placeholder="답변 초안"
            onChange={(e) => setItem(i, { answer: e.target.value })}
          />
          <div className="answer-foot">
            <Counter text={it.answer} limit={it.char_limit} />
          </div>
        </Card>
      ))}

      {!locked && (
        <div className="form-actions">
          <button
            className="btn"
            onClick={() =>
              setDraft({ ...draft, items: [...draft.items, { id: crypto.randomUUID(), question: "", char_limit: null, answer: "" }] })
            }
          >
            + 문항 추가
          </button>
          <ConfirmButton label="자기소개서 삭제" message="모든 문항과 답변이 삭제됩니다." confirmLabel="삭제" onConfirm={remove} />
        </div>
      )}
      <p className="muted small">마지막 저장 {fmtDate(cl.updated_at, true)}</p>
    </div>
  );
}
