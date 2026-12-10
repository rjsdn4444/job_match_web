import { type ComponentType, createContext, useContext, useEffect, useState } from "react";
import { Link, NavLink, Navigate, Route, Routes, useLocation, useParams } from "react-router-dom";
import type { Me } from "../shared/types";
import { api } from "./api";
import ApiKeys from "./pages/ApiKeys";
import Applications from "./pages/Applications";
import CoverLetterEdit from "./pages/CoverLetterEdit";
import CoverLetters from "./pages/CoverLetters";
import Dashboard from "./pages/Dashboard";
import JobDetail from "./pages/JobDetail";
import JobNew from "./pages/JobNew";
import Jobs from "./pages/Jobs";
import Login from "./pages/Login";
import ResumeEdit from "./pages/ResumeEdit";
import Resumes from "./pages/Resumes";
import Settings from "./pages/Settings";
import { Icon, type IconName } from "./components/icons";

const MeContext = createContext<Me | null>(null);
export const useMe = () => useContext(MeContext);

/** :id 가 바뀌면 화면을 새로 만든다 (이전 문서의 편집 상태가 섞이지 않게). */
function Keyed({ C }: { C: ComponentType }) {
  const { id } = useParams();
  return <C key={id} />;
}

/** 컴퓨터: 왼쪽 메뉴 */
const NAV: [string, string, IconName][] = [
  ["/", "홈", "home"],
  ["/jobs", "공고", "briefcase"],
  ["/applications", "지원 현황", "board"],
  ["/resumes", "이력서", "file"],
  ["/cover-letters", "자기소개서", "pen"],
  ["/settings", "설정", "settings"],
];

/** 휴대폰: 아래 탭 (5개). 이력서·자기소개서는 '서류' 탭 하나로 묶는다. */
const TABS: { to: string; label: string; icon: IconName; match: string[] }[] = [
  { to: "/", label: "홈", icon: "home", match: [] },
  { to: "/jobs", label: "공고", icon: "briefcase", match: ["/jobs"] },
  { to: "/applications", label: "지원", icon: "board", match: ["/applications"] },
  { to: "/resumes", label: "서류", icon: "file", match: ["/resumes", "/cover-letters"] },
  { to: "/settings", label: "설정", icon: "settings", match: ["/settings"] },
];

function isTabActive(path: string, t: (typeof TABS)[number]) {
  return t.match.length ? t.match.some((m) => path === m || path.startsWith(m + "/")) : path === "/";
}

export default function App() {
  const [me, setMe] = useState<Me | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [checked, setChecked] = useState(false);
  const location = useLocation();

  useEffect(() => {
    api
      .get<Me>("/api/me")
      .then((m) => setMe(m))
      .catch((e: Error) => setAuthError(e.message))
      .finally(() => setChecked(true));
    const onAuth = () => setMe(null);
    window.addEventListener("auth-required", onAuth);
    return () => window.removeEventListener("auth-required", onAuth);
  }, []);

  if (!checked) return <div className="boot">불러오는 중…</div>;
  if (!me) {
    return (
      <Routes>
        <Route path="/login" element={<Login error={authError} />} />
        <Route path="*" element={<Navigate to="/login" replace state={{ from: location.pathname }} />} />
      </Routes>
    );
  }

  return (
    <MeContext.Provider value={me}>
      <div className="shell">
        <aside className="sidebar">
          <div className="brand">
            <span className="mark" aria-hidden="true">PR</span>
            <span>
              <strong>{me.workspace.name}</strong>
              <small>채용 관리</small>
            </span>
          </div>
          <nav aria-label="메뉴">
            {NAV.map(([to, label, icon]) => (
              <NavLink key={to} to={to} end={to === "/"}>
                <Icon name={icon} />
                {label}
              </NavLink>
            ))}
          </nav>
          <div className="who">
            <span className="avatar" aria-hidden="true">
              {(me.user.display_name || me.user.email).slice(0, 1).toUpperCase()}
            </span>
            <span>{me.user.display_name || me.user.email}</span>
          </div>
        </aside>
        <main>
          <Routes>
            <Route path="/" element={<Dashboard />} />
            <Route path="/login" element={<Navigate to="/" replace />} />
            <Route path="/jobs" element={<Jobs />} />
            <Route path="/jobs/new" element={<JobNew />} />
            <Route path="/jobs/:id" element={<Keyed C={JobDetail} />} />
            <Route path="/applications" element={<Applications />} />
            <Route path="/resumes" element={<Resumes />} />
            <Route path="/resumes/:id" element={<Keyed C={ResumeEdit} />} />
            <Route path="/cover-letters" element={<CoverLetters />} />
            <Route path="/cover-letters/:id" element={<Keyed C={CoverLetterEdit} />} />
            <Route path="/settings" element={<Settings />} />
            <Route path="/settings/api-keys" element={<ApiKeys />} />
            <Route path="*" element={<p className="muted">없는 화면입니다.</p>} />
          </Routes>
        </main>
        <nav className="tabbar" aria-label="메뉴">
          {TABS.map((t) => {
            const active = isTabActive(location.pathname, t);
            return (
              <Link key={t.to} to={t.to} className={active ? "active" : undefined} aria-current={active ? "page" : undefined}>
                <Icon name={t.icon} size={24} />
                <span>{t.label}</span>
              </Link>
            );
          })}
        </nav>
      </div>
    </MeContext.Provider>
  );
}
