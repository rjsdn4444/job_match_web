import { useState } from "react";
import type { ApiKeyInfo } from "../../shared/types";
import { api, fmtDate } from "../api";
import { Card, ConfirmButton, ErrorBox, BackLink } from "../components/ui";
import { useFetch } from "../hooks";

export default function ApiKeys() {
  const { data, error, reload } = useFetch<{ api_keys: ApiKeyInfo[] }>("/api/api-keys");
  const [name, setName] = useState("매일 아침 정리");
  const [created, setCreated] = useState<{ name: string; key: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function create() {
    setErr(null);
    try {
      const r = await api.post<{ name: string; key: string }>("/api/api-keys", { name });
      setCreated(r);
      setCopied(false);
      void reload();
    } catch (e) {
      setErr((e as Error).message);
    }
  }

  async function revoke(id: string) {
    try {
      await api.del(`/api/api-keys/${id}`);
      void reload();
    } catch (e) {
      setErr((e as Error).message);
    }
  }

  const origin = window.location.origin;
  return (
    <div className="page narrow">
      <BackLink to="/settings" label="설정" />
      <div className="page-head">
        <h1>API 키 관리</h1>
      </div>
      <Card title="새 키 발급">
        <p className="muted small">키는 공고 저장(POST /api/ingest/jobs)만 할 수 있습니다. 원문은 발급 직후 한 번만 보여 줍니다.</p>
        <label htmlFor="key-name">키 이름</label>
        <div className="inline">
          <input id="key-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder="예: Muse 매일 아침 정리" />
          <button className="btn primary small" onClick={create}>
            발급
          </button>
        </div>
        {created && (
          <div className="key-once">
            <p>
              <strong>{created.name}</strong> 키입니다. 지금 복사해 두세요. 이 화면을 떠나면 다시 볼 수 없습니다.
            </p>
            <code>{created.key}</code>
            <button
              className="btn small"
              onClick={async () => {
                await navigator.clipboard.writeText(created.key);
                setCopied(true);
              }}
            >
              {copied ? "복사됨" : "복사"}
            </button>
            <pre className="example">{`curl -X POST ${origin}/api/ingest/jobs \\
  -H "Authorization: Bearer <API 키>" \\
  -H "Content-Type: application/json" \\
  -d '{"company_name":"회사","title":"홍보(PR) 경력 채용","deadline_at":"2026-12-17T23:59:00+09:00"}'`}</pre>
          </div>
        )}
        <ErrorBox error={err ?? error} />
      </Card>
      <Card title="발급된 키">
        {data && !data.api_keys.length && <p className="muted">발급된 키가 없습니다.</p>}
        <table className="table">
          <tbody>
            {data?.api_keys.map((k) => (
              <tr key={k.id} className={k.revoked_at ? "revoked" : ""}>
                <td>
                  <strong>{k.name}</strong>
                  <div className="muted small">
                    <code>{k.key_prefix}…</code> · {k.scope}
                  </div>
                </td>
                <td className="small">
                  발급 {fmtDate(k.created_at)}
                  <br />
                  마지막 사용 {k.last_used_at ? fmtDate(k.last_used_at, true) : "없음"}
                </td>
                <td>
                  {k.revoked_at ? (
                    <span className="muted small">폐기됨 {fmtDate(k.revoked_at)}</span>
                  ) : (
                    <ConfirmButton
                      label="폐기"
                      message="이 키로 오는 요청이 바로 거부됩니다."
                      confirmLabel="폐기"
                      onConfirm={() => revoke(k.id)}
                    />
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </div>
  );
}
