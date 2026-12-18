import type { Session } from "@repo/shared";

export class Failure extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

export async function request<T>(
  url: string,
  data?: unknown,
  method = data === undefined ? "GET" : "POST",
  headers: Record<string, string> = {},
) {
  const form = data instanceof FormData;
  const response = await fetch(url, {
    method,
    cache: "no-store",
    credentials: "same-origin",
    headers: { ...headers, ...(!form && data !== undefined && { "Content-Type": "application/json" }) },
    body: form ? data : JSON.stringify(data),
  });
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new Failure(body?.error || "Couldn’t reach the workspace. Try again.", response.status);
  }
  return (response.status === 204 ? undefined : await response.json()) as T;
}

export const account = (action: string, data?: unknown) =>
  request<Session & { opened?: string }>(`/api/account/${action}`, data);

export const saveAvatar = (space: string, member: string, avatarBase64: string) =>
  request(`/api/w/${space}/profile`, { member, avatarBase64, avatarMimeType: "image/png" }, "PATCH");

export function errorText(error: unknown) {
  return error instanceof Failure ? error.message : "Connection interrupted. Please try again.";
}

export function cached<T>(key: string): T | null {
  try {
    return JSON.parse(localStorage.getItem("speakeasy:" + key) ?? "null");
  } catch {
    return null;
  }
}
export function remember(key: string, value: unknown) {
  try {
    if (value == null) localStorage.removeItem("speakeasy:" + key);
    else localStorage.setItem("speakeasy:" + key, JSON.stringify(value));
  } catch {
    /* Storage may be full or unavailable in a private tab. */
  }
}
export function forget() {
  try {
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith("speakeasy:") && key !== "speakeasy:theme") localStorage.removeItem(key);
    }
  } catch {
    /* No locally persisted session. */
  }
}

export const authOrigin = location.hostname === "127.0.0.1" ? "http://127.0.0.1:6210" : "https://auth.stf.lol";

export function frameOrigin() {
  const { hostname, protocol } = location;
  if (hostname.startsWith("speakeasy.")) return `${protocol}//${hostname.replace(".", "-pages.")}`;
  return `http://${hostname === "127.0.0.1" ? "localhost" : "127.0.0.1"}:${__FRAME_PORT__}`;
}
// Frames are cached as immutable. The build stamp drops those copies on every deploy, so changes to
// frame headers or the bootstrap reach browsers right away.
export const frameUrl = (key: string) => `${frameOrigin()}/api/page/${key}?v=${__BUILD__}`;

export function time(when: number) {
  return new Date(when).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}
export function day(when: number) {
  const date = new Date(when);
  const today = new Date();
  if (date.toDateString() === today.toDateString()) return "Today";
  today.setDate(today.getDate() - 1);
  if (date.toDateString() === today.toDateString()) return "Yesterday";
  return date.toLocaleDateString([], {
    month: "long",
    day: "numeric",
    year: date.getFullYear() !== today.getFullYear() ? "numeric" : undefined,
  });
}
export function size(bytes: number) {
  return bytes < 1024
    ? `${bytes} B`
    : bytes < 1048576
      ? `${Math.ceil(bytes / 1024)} KB`
      : `${(bytes / 1048576).toFixed(1)} MB`;
}
