import type { Session, Space, TimeFormat } from "@repo/shared";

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
  cache: RequestCache = "no-store",
) {
  const form = data instanceof FormData;
  const response = await fetch(url, {
    method,
    cache,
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

export const saveIcon = (id: string, imageBase64: string) =>
  request<Space[]>("/api/account/workspace-icon", { id, imageBase64, imageMimeType: "image/png" });

export function errorText(error: unknown) {
  return error instanceof Failure ? error.message : "Connection interrupted. Please try again.";
}

const roomLruKey = "speakeasy:room-lru";
const forgetListeners = new Set<() => void>();

export function onForget(listener: () => void) {
  forgetListeners.add(listener);
  return () => {
    forgetListeners.delete(listener);
  };
}

function isRoomSnapshotKey(storageKey: string) {
  return /^speakeasy:room:[^:]+:[^:]+$/.test(storageKey);
}

function recordRoomLru(storageKey: string) {
  try {
    const current = JSON.parse(localStorage.getItem(roomLruKey) ?? "[]");
    const list = Array.isArray(current) ? current.filter((k): k is string => typeof k === "string" && k !== storageKey) : [];
    list.push(storageKey);
    localStorage.setItem(roomLruKey, JSON.stringify(list));
  } catch {
    /* Non-critical metadata. */
  }
}

function evictRoomSnapshot(protectedKey: string) {
  try {
    const current = JSON.parse(localStorage.getItem(roomLruKey) ?? "[]");
    const order = Array.isArray(current) ? current.filter((k): k is string => typeof k === "string") : [];
    const candidates = new Set<string>(order);
    for (const k of Object.keys(localStorage)) {
      if (isRoomSnapshotKey(k)) candidates.add(k);
    }
    for (const candidate of candidates) {
      if (candidate === protectedKey) continue;
      localStorage.removeItem(candidate);
      const remaining = order.filter(k => k !== candidate);
      try {
        localStorage.setItem(roomLruKey, JSON.stringify(remaining));
      } catch {
        /* Storage is still tight. */
      }
      return true;
    }
  } catch {
    /* Storage unavailable. */
  }
  return false;
}

export function cached<T>(key: string): T | null {
  try {
    return JSON.parse(localStorage.getItem("speakeasy:" + key) ?? "null");
  } catch {
    return null;
  }
}
export function remember(key: string, value: unknown) {
  const storageKey = "speakeasy:" + key;
  try {
    if (value == null) {
      localStorage.removeItem(storageKey);
      return;
    }
    const serialized = JSON.stringify(value);
    for (let attempt = 0; attempt < 6; attempt++) {
      try {
        localStorage.setItem(storageKey, serialized);
        if (isRoomSnapshotKey(storageKey)) recordRoomLru(storageKey);
        return;
      } catch {
        // Evict the oldest cached workspace snapshot so the active workspace still persists.
        if (!evictRoomSnapshot(storageKey)) return;
      }
    }
  } catch {
    /* Storage may be full or unavailable in a private tab. */
  }
}
/** Kept when someone signs out. `switching` is set by signing out of a development server to become someone else. */
const kept = ["speakeasy:theme", "speakeasy:switching"];
export function forget() {
  for (const listener of forgetListeners) listener();
  try {
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith("speakeasy:") && !kept.includes(key)) localStorage.removeItem(key);
    }
  } catch {
    /* No locally persisted session. */
  }
}

export const authOrigin = location.hostname === "127.0.0.1" ? "http://127.0.0.1:6210" : "https://auth.stf.lol";

function frameOrigin(host: string, port: number) {
  const { hostname, protocol } = location;
  if (hostname.startsWith("speakeasy.")) return `${protocol}//${hostname.replace("speakeasy.", host + ".")}`;
  return `http://${hostname === "127.0.0.1" ? "localhost" : "127.0.0.1"}:${port}`;
}
export const cardOrigin = frameOrigin("speakeasy-pages", __FRAME_PORT__);
export const artifactOrigin = frameOrigin("speakeasy-artifacts", __FRAME_PORT__ + 1);

const timeFormatDefault = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });
const timeFormat12 = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit", hour12: true });
const timeFormat24 = new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const fullDateTimeDefault = new Intl.DateTimeFormat(undefined, { dateStyle: "short", timeStyle: "medium" });
const fullDateTime12 = new Intl.DateTimeFormat(undefined, { dateStyle: "short", timeStyle: "medium", hour12: true });
const fullDateTime24 = new Intl.DateTimeFormat(undefined, { dateStyle: "short", timeStyle: "medium", hourCycle: "h23" });
const shortDateTimeDefault = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const shortDateTime12 = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", hour12: true });
const shortDateTime24 = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const dayFormat = new Intl.DateTimeFormat(undefined, { month: "long", day: "numeric" });
const dayYearFormat = new Intl.DateTimeFormat(undefined, { month: "long", day: "numeric", year: "numeric" });
let todayStart = 0;
let tomorrowStart = 0;
let yesterdayStart = 0;
let currentYear = 0;

function ensureDayBounds() {
  const now = Date.now();
  if (now >= todayStart && now < tomorrowStart) return;
  const today = new Date(now);
  currentYear = today.getFullYear();
  today.setHours(0, 0, 0, 0);
  todayStart = today.getTime();
  const tomorrow = new Date(todayStart);
  tomorrow.setDate(tomorrow.getDate() + 1);
  tomorrowStart = tomorrow.getTime();
  const yesterday = new Date(todayStart);
  yesterday.setDate(yesterday.getDate() - 1);
  yesterdayStart = yesterday.getTime();
}

export function time(when: number, format?: TimeFormat | "") {
  const formatter = format === "12h" ? timeFormat12 : format === "24h" ? timeFormat24 : timeFormatDefault;
  return formatter.format(when);
}
export function fullDateTime(when: number, format?: TimeFormat | "") {
  const formatter = format === "12h" ? fullDateTime12 : format === "24h" ? fullDateTime24 : fullDateTimeDefault;
  return formatter.format(when);
}
export function shortDateTime(when: number, format?: TimeFormat | "") {
  const formatter = format === "12h" ? shortDateTime12 : format === "24h" ? shortDateTime24 : shortDateTimeDefault;
  return formatter.format(when);
}
export function day(when: number) {
  ensureDayBounds();
  if (when >= todayStart && when < tomorrowStart) return "Today";
  if (when >= yesterdayStart && when < todayStart) return "Yesterday";
  const date = new Date(when);
  return date.getFullYear() !== currentYear ? dayYearFormat.format(date) : dayFormat.format(date);
}
export function size(bytes: number) {
  return bytes < 1024
    ? `${bytes} B`
    : bytes < 1048576
      ? `${Math.ceil(bytes / 1024)} KB`
      : `${(bytes / 1048576).toFixed(1)} MB`;
}
