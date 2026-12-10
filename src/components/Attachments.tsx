import { useRef, useState } from "react";
import type { Attachment } from "../../shared/types";
import { api, fmtBytes, fmtDate } from "../api";
import { ConfirmButton, ErrorBox } from "./ui";

const ACCEPT = ".pdf,.docx,.pptx,.hwp,.hwpx,.png,.jpg,.jpeg";

export default function Attachments({
  items,
  target,
  onChange,
  readOnly,
}: {
  items: Attachment[];
  target: { application_id: string } | { resume_id: string };
  onChange: () => void;
  readOnly?: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function upload(files: FileList | null) {
    if (!files?.length) return;
    setBusy(true);
    setError(null);
    try {
      for (const file of Array.from(files)) {
        if (file.size > 10 * 1024 * 1024) throw new Error(`${file.name}: 10MB 이하만 올릴 수 있습니다.`);
        const form = new FormData();
        form.append("file", file);
        for (const [k, v] of Object.entries(target)) form.append(k, v);
        await api.upload("/api/attachments", form);
      }
      onChange();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }

  async function remove(a: Attachment) {
    try {
      await api.del(`/api/attachments/${a.id}`);
      onChange();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <div className="attachments">
      {items.length === 0 && <p className="muted">첨부 파일이 없습니다.</p>}
      <ul className="rows">
        {items.map((a) => (
          <li key={a.id} className="att">
            <a href={`/api/attachments/${a.id}/download`}>{a.file_name}</a>
            <span className="muted small">
              {fmtBytes(a.size_bytes)} · {fmtDate(a.created_at)}
              {a.uploaded_by_email ? ` · ${a.uploaded_by_email.split("@")[0]}` : ""}
            </span>
            {!readOnly && (
              <ConfirmButton label="삭제" message="삭제할까요? 되돌릴 수 없습니다." confirmLabel="삭제" onConfirm={() => remove(a)} />
            )}
          </li>
        ))}
      </ul>
      {!readOnly && (
        <>
          <input ref={input} type="file" accept={ACCEPT} multiple hidden onChange={(e) => upload(e.target.files)} />
          <button className="btn small" disabled={busy} onClick={() => input.current?.click()}>
            {busy ? "올리는 중…" : "파일 첨부"}
          </button>
          <span className="muted small"> PDF·DOCX·PPTX·HWP·이미지, 10MB 이하</span>
        </>
      )}
      <ErrorBox error={error} />
    </div>
  );
}
