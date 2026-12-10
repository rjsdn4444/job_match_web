export default function Login({ error }: { error: string | null }) {
  return (
    <div className="login">
      <div className="login-box">
        <span className="mark" aria-hidden="true">
          PR
        </span>
        <h1>PR 채용 관리</h1>
        <p>허용된 이메일로만 로그인할 수 있습니다. 이메일로 받은 일회용 코드를 입력하면 들어갈 수 있어요.</p>
        {error && <div className="error">{error}</div>}
        <a className="btn primary" href="/cdn-cgi/access/login" onClick={() => setTimeout(() => location.reload(), 50)}>
          이메일로 로그인
        </a>
        <p className="muted small">
          로그인은 Cloudflare Access가 처리하며, 앱은 비밀번호를 저장하지 않습니다. 로그인 후에도 이 화면이 보이면
          새로고침하거나 관리자에게 이메일 허용 여부를 확인하세요.
        </p>
      </div>
    </div>
  );
}
