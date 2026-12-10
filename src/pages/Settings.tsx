import { useState } from "react";
import { Link } from "react-router-dom";
import { useMe } from "../App";
import { api } from "../api";
import { Card, ErrorBox } from "../components/ui";

export default function Settings() {
  const me = useMe()!;
  const [name, setName] = useState(me.user.display_name ?? "");
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  async function saveName() {
    try {
      await api.patch("/api/me", { display_name: name });
      setMsg("저장했습니다. 새로고침하면 위쪽 이름에 반영됩니다.");
    } catch (e) {
      setErr((e as Error).message);
    }
  }

  return (
    <div className="page narrow">
      <div className="page-head">
        <h1>설정</h1>
      </div>
      <Card title="내 정보">
        <dl className="facts">
          <dt>이메일</dt>
          <dd>{me.user.email}</dd>
          <dt>
            <label htmlFor="display-name">표시 이름</label>
          </dt>
          <dd className="field-row">
            <input id="display-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={50} />
            <button className="btn small" onClick={saveName}>
              저장
            </button>
          </dd>
        </dl>
        {msg && <p className="muted small">{msg}</p>}
        <ErrorBox error={err} />
        {me.auth_mode === "access" && (
          <a className="btn small" href="/cdn-cgi/access/logout">
            로그아웃
          </a>
        )}
        {me.auth_mode === "dev" && <p className="muted small">로컬 개발 모드로 로그인되어 있습니다.</p>}
      </Card>

      <Card title={`공유 workspace: ${me.workspace.name}`}>
        <ul className="rows">
          {me.members.map((m) => (
            <li key={m.user_id} className="att">
              <span>{m.display_name || m.email}</span>
              <span className="muted small">
                {m.email} · {m.role === "owner" ? "소유자" : "멤버"}
              </span>
            </li>
          ))}
        </ul>
        <p className="muted small">
          허용된 이메일로 처음 로그인하면 자동으로 이 workspace에 들어옵니다. 공고·이력서·자소서·첨부는 멤버 모두가 같이 봅니다.
        </p>
      </Card>

      <Card title="자동 입력 API 키">
        <p>매일 아침 공고 정리를 앱에 자동으로 넣을 때 쓰는 키를 발급·폐기합니다.</p>
        <Link className="btn small" to="/settings/api-keys">
          API 키 관리
        </Link>
      </Card>

      <Card title="백업">
        <p>공고·지원 건·이력서(버전 포함)·자기소개서·첨부 목록을 JSON 파일 하나로 내려받습니다. 첨부 파일 자체는 포함되지 않습니다.</p>
        <a className="btn small" href="/api/export" download>
          JSON 내보내기
        </a>
        <p className="muted small">무료 서비스 정책이 바뀌어도 데이터가 손에 남도록 주기적으로 받아 두세요.</p>
      </Card>
    </div>
  );
}
