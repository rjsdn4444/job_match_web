import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "./api";

/** GET 한 번 불러오고, reload 로 다시 부른다. */
export function useFetch<T>(path: string | null) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const reload = useCallback(async () => {
    if (!path) return;
    setLoading(true);
    try {
      setData(await api.get<T>(path));
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [path]);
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
