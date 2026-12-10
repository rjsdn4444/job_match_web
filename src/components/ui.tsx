import { type ReactNode, useState } from "react";
import {
  COMPANY_SIZE_LABELS,
  type CompanySize,
  DOC_STATUS_LABELS,
  type DocStatus,
  STAGE_LABELS,
  type Stage,
} from "../../shared/types";
import { Link } from "react-router-dom";
import { dday, ddayLabel } from "../api";
import { Icon } from "./icons";

export function StageBadge({ stage }: { stage: Stage }) {
  return <span className={`badge stage-${stage}`}>{STAGE_LABELS[stage]}</span>;
}

export function DocBadge({ status }: { status: DocStatus }) {
  return <span className={`badge doc-${status}`}>{DOC_STATUS_LABELS[status]}</span>;
}

export function SizeBadge({ size }: { size: CompanySize | null }) {
  if (!size) return null;
  return <span className="badge plain">{COMPANY_SIZE_LABELS[size]}</span>;
}

export function DDay({ iso, type }: { iso: string | null; type?: string }) {
  const d = dday(iso);
  const cls = d === null ? "dday rolling" : d < 0 ? "dday closed" : d <= 3 ? "dday urgent" : "dday";
  return <span className={cls}>{ddayLabel(iso, type)}</span>;
}

export function Score({ score, rank }: { score: number | null; rank?: number | null }) {
  if (score === null) return <span className="score none">-</span>;
  const cls = score >= 80 ? "high" : score >= 60 ? "mid" : "low";
  return (
    <span className={`score ${cls}`} title={rank ? `그날 순위 ${rank}위` : undefined}>
      {score}
      {rank ? <small>{rank}위</small> : null}
    </span>
  );
}

export function Card({ title, actions, children }: { title?: ReactNode; actions?: ReactNode; children: ReactNode }) {
  return (
    <section className="card">
      {(title || actions) && (
        <div className="card-head">
          {title && <h2>{title}</h2>}
          {actions && <div className="actions">{actions}</div>}
        </div>
      )}
      {children}
    </section>
  );
}

export function ErrorBox({ error }: { error: string | null }) {
  if (!error) return null;
  return <div className="error">{error}</div>;
}

export function BulletList({ items, empty = "없음" }: { items: string[]; empty?: string }) {
  if (!items.length) return <p className="muted">{empty}</p>;
  return (
    <ul className="bullets">
      {items.map((x, i) => (
        <li key={i}>{x}</li>
      ))}
    </ul>
  );
}

/** 한 줄에 하나씩 입력하는 목록 편집기 */
export function LinesInput({
  value,
  onChange,
  placeholder,
  rows = 4,
  disabled,
  label,
}: {
  value: string[];
  label?: string;
  onChange: (v: string[]) => void;
  placeholder?: string;
  rows?: number;
  disabled?: boolean;
}) {
  const [text, setText] = useState(value.join("\n"));
  return (
    <textarea
      aria-label={label}
      rows={rows}
      value={text}
      placeholder={placeholder}
      disabled={disabled}
      onChange={(e) => {
        setText(e.target.value);
        onChange(
          e.target.value
            .split("\n")
            .map((s) => s.trim())
            .filter(Boolean),
        );
      }}
    />
  );
}

/**
 * 되돌릴 수 없는 동작용 버튼. window.confirm 대신 화면 안에서 한 번 더 확인한다
 * (일부 내장 브라우저는 confirm 창을 막는다).
 */
export function ConfirmButton({
  label,
  message,
  confirmLabel = "확인",
  onConfirm,
  className = "link danger",
  disabled,
}: {
  label: ReactNode;
  message: ReactNode;
  confirmLabel?: string;
  onConfirm: () => void | Promise<void>;
  className?: string;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  if (!open)
    return (
      <button type="button" className={className} disabled={disabled} onClick={() => setOpen(true)}>
        {label}
      </button>
    );
  return (
    <span className="confirm">
      <span>{message}</span>
      <button
        type="button"
        className="btn small danger"
        onClick={async () => {
          setOpen(false);
          await onConfirm();
        }}
      >
        {confirmLabel}
      </button>
      <button type="button" className="btn small" onClick={() => setOpen(false)}>
        취소
      </button>
    </span>
  );
}

/** 상세 화면 맨 위 '뒤로' (휴대폰 앱의 뒤로 버튼처럼) */
export function BackLink({ to, label }: { to: string; label: string }) {
  return (
    <Link className="back" to={to}>
      <Icon name="back" size={20} />
      {label}
    </Link>
  );
}

/** 휴대폰 '서류' 탭 안에서 이력서 ↔ 자기소개서 전환 */
export function DocTabs({ current }: { current: "resumes" | "cover-letters" }) {
  return (
    <div className="segmented mobile-only" role="tablist" aria-label="서류 종류">
      <Link role="tab" aria-selected={current === "resumes"} to="/resumes">
        이력서
      </Link>
      <Link role="tab" aria-selected={current === "cover-letters"} to="/cover-letters">
        자기소개서
      </Link>
    </div>
  );
}
