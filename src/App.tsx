import { type ComponentType, createContext, useContext, useEffect, useState } from "react";
import { NavLink, Navigate, Route, Routes, useLocation, useParams } from "react-router-dom";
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

const MeContext = createContext<Me | null>(null);
export const useMe = () => useContext(MeContext);

/** :id 가 바뀌면 화면을 새로 만든다 (이전 문서의 편집 상태가 섞이지 않게). */
function Keyed({ C }: { C: ComponentType }) {
  const { id } = useParams();
  return <C key={id} />;
}

const NAV = [
  ["/", "대시보드"],
  ["/jobs", "공고"],
  ["/applications", "지원 현황"],
  ["/resumes", "이력서"],
  ["/cover-letters", "자기소개서"],
  ["/settings", "설정"],
] as const;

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
        <header className="topbar">
          <div className="brand">PR 채용 관리</div>
          <nav>
            {NAV.map(([to, label]) => (
              <NavLink key={to} to={to} end={to === "/"}>
                {label}
              </NavLink>
            ))}
          </nav>
          <div className="who">{me.user.display_name || me.user.email}</div>
        </header>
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
      </div>
    </MeContext.Provider>
  );
}
