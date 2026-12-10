import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "./api";

// ---- 목록 화면 캐시: 마지막으로 받은 값을 바로 보여 주고 뒤에서 새로 받는다 ----
// 서버가 멀리(미국 서부 edge) 있어 요청 하나가 0.7초 넘게 걸리므로, 화면을 기다리게 하지 않는다.
// 편집 화면은 쓰지 않는다: 오래된 값 위에서 고치다가 새 값이 덮어쓰면 안 되기 때문.

const CACHE_PREFIX = "prj-cache:";
const memCache = new Map<string, unknown>();
/** 지금 받고 있거나 방금(10초 안) 받은 경로: 미리 받기가 같은 요청을 또 보내지 않게 */
const recent = new Map<string, number>();
const isRecent = (p: string) => Date.now() - (recent.get(p) ?? 0) < 10_000;

export function readCache<T>(path: string): T | null {
  if (memCache.has(path)) return memCache.get(path) as T;
  try {
    const raw = localStorage.getItem(CACHE_PREFIX + path);
    if (raw) {
      const v = JSON.parse(raw) as T;
      memCache.set(path, v);
      return v;
    }
  } catch {
    /* 저장소를 못 쓰면 캐시 없이 동작 */
  }
  return null;
}

export function writeCache(path: string, value: unknown) {
  memCache.set(path, value);
  try {
    localStorage.setItem(CACHE_PREFIX + path, JSON.stringify(value));
  } catch {
    /* 용량 초과 등은 무시 */
  }
}

/** 로그아웃·권한 오류 때 지운다 */
export function clearCache() {
  memCache.clear();
  try {
    for (const k of Object.keys(localStorage)) if (k.startsWith(CACHE_PREFIX)) localStorage.removeItem(k);
  } catch {
    /* 무시 */
  }
}

/** 화면이 열리면 다른 탭 데이터를 미리 받아 둔다 */
export function prefetch(paths: string[]) {
  for (const p of paths) {
    if (isRecent(p)) continue;
    recent.set(p, Date.now());
    api
      .get(p)
      .then((v) => writeCache(p, v))
      .catch(() => {});
  }
}

/** GET 한 번 불러오고, reload 로 다시 부른다. cache: 마지막 값을 먼저 보여 준다(목록 화면 전용). */
export function useFetch<T>(path: string | null, opts: { cache?: boolean } = {}) {
  const useCache = !!opts.cache;
  const initial = useCache && path ? readCache<T>(path) : null;
  const [data, setDataRaw] = useState<T | null>(initial);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(initial === null);
  const [shownPath, setShownPath] = useState(path);

  // 경로(필터)가 바뀌면 그 경로의 캐시를 바로 보여 준다
  if (shownPath !== path) {
    setShownPath(path);
    const c = useCache && path ? readCache<T>(path) : null;
    setDataRaw(c);
    setLoading(c === null);
  }

  const setData = useCallback(
    (v: T | null | ((prev: T | null) => T | null)) => {
      setDataRaw((prev) => {
        const next = typeof v === "function" ? (v as (p: T | null) => T | null)(prev) : v;
        if (useCache && path && next !== null) writeCache(path, next);
        return next;
      });
    },
    [path, useCache],
  );

  const reload = useCallback(async () => {
    if (!path) return;
    if (!useCache || readCache(path) === null) setLoading(true);
    recent.set(path, Date.now());
    try {
      const v = await api.get<T>(path);
      if (useCache) writeCache(path, v);
      setDataRaw(v);
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [path, useCache]);
  useEffect(() => {
    void reload();
  }, [reload]);
  return { data, setData, error, loading, reload };
}

export type SaveState = "idle" | "dirty" | "saving" | "saved" | "error";

/**
 * 값이 바뀌면 delay 뒤 자동 저장한다. 저장 중 새 변경이 오면 끝난 뒤 한 번 더 저장한다.
 * 페이지를 떠날 때 저장 안 된 변경이 있으면 경고한다.
 */
export function useAutosave<T>(value: T | null, save: (v: T) => Promise<void>, enabled: boolean, delay = 1200) {
  const [state, setState] = useState<SaveState>("idle");
  const [error, setError] = useState<string | null>(null);
  const first = useRef(true);
  const pending = useRef<T | null>(null);
  const running = useRef(false);
  const saveRef = useRef(save);
  saveRef.current = save;

  const flush = useCallback(async () => {
    if (running.current || pending.current === null) return;
    running.current = true;
    while (pending.current !== null) {
      const v = pending.current;
      pending.current = null;
      setState("saving");
      try {
        await saveRef.current(v);
        setState(pending.current === null ? "saved" : "saving");
        setError(null);
      } catch (e) {
        setState("error");
        setError((e as Error).message);
        break;
      }
    }
    running.current = false;
  }, []);

  useEffect(() => {
    if (value === null || !enabled) return;
    if (first.current) {
      first.current = false;
      return;
    }
    pending.current = value;
    setState("dirty");
    const t = setTimeout(() => void flush(), delay);
    return () => clearTimeout(t);
  }, [value, enabled, delay, flush]);

  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (pending.current !== null || running.current) e.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, []);

  /** 처음 불러온 값은 저장 대상이 아니다: 새 문서를 불러올 때 호출 */
  const reset = useCallback(() => {
    first.current = true;
    pending.current = null;
    setState("idle");
  }, []);

  return { state, error, flushNow: flush, reset };
}

export function saveStateLabel(s: SaveState, error?: string | null): string {
  return { idle: "", dirty: "수정됨…", saving: "저장 중…", saved: "자동 저장됨", error: `저장 실패: ${error ?? ""}` }[s];
}
