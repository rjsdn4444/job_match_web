// 화면 → Worker API 호출 도우미

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = { "x-app-request": "1" };
  let payload: BodyInit | undefined;
  if (body instanceof FormData) payload = body;
  else if (body !== undefined) {
    headers["content-type"] = "application/json";
    payload = JSON.stringify(body);
  }
  const res = await fetch(path, { method, headers, body: payload, credentials: "same-origin" });
  const data = res.headers.get("content-type")?.includes("application/json") ? await res.json() : null;
  if (!res.ok) {
    if (res.status === 401) window.dispatchEvent(new CustomEvent("auth-required"));
    throw new ApiError(res.status, (data as { error?: string } | null)?.error ?? `요청 실패 (${res.status})`);
  }
  return data as T;
}

export const api = {
  get: <T>(path: string) => request<T>("GET", path),
  post: <T>(path: string, body?: unknown) => request<T>("POST", path, body ?? {}),
  put: <T>(path: string, body: unknown) => request<T>("PUT", path, body),
  patch: <T>(path: string, body: unknown) => request<T>("PATCH", path, body),
  del: <T>(path: string) => request<T>("DELETE", path),
  upload: <T>(path: string, form: FormData) => request<T>("POST", path, form),
};

// ---- 표시 도우미 (한국 시간) ----

const KST = "Asia/Seoul";

export function fmtDate(iso: string | null | undefined, withTime = false): string {
  if (!iso) return "-";
  const d = new Date(iso);
  return new Intl.DateTimeFormat("ko-KR", {
    timeZone: KST,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    ...(withTime ? { hour: "2-digit", minute: "2-digit", hour12: false } : {}),
  }).format(d);
}

/** 한국 날짜 기준 D-day. 마감일이 없으면 null */
export function dday(iso: string | null | undefined): number | null {
  if (!iso) return null;
  const day = (t: number) => Math.floor((t + 9 * 3600 * 1000) / 86400000);
  return day(new Date(iso).getTime()) - day(Date.now());
}

export function ddayLabel(iso: string | null | undefined, deadlineType?: string): string {
  const d = dday(iso);
  if (d === null) return deadlineType === "until_filled" ? "채용 시 마감" : "수시채용";
  if (d < 0) return "마감";
  if (d === 0) return "D-Day";
  return `D-${d}`;
}

export function fmtBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

/** <input type="datetime-local"> 값(한국 시간)을 +09:00 ISO 문자열로 */
export function kstLocalToIso(v: string): string | null {
  if (!v) return null;
  return `${v.length === 16 ? `${v}:00` : v}+09:00`;
}
