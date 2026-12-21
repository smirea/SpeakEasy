import type { LinkPreview } from "@repo/shared";
import { cached, onForget, remember } from "./api.ts";

export type PreviewEntry = { value: LinkPreview | null; at: number };

const previewKey = "previews";
const previewLimit = 250;
const previewHitTtl = 24 * 3600_000;
const previewMissTtl = 15 * 60_000;

const heightKey = "card-heights";
const heightLimit = 200;

let previews: Map<string, PreviewEntry> | null = null;
let previewTimer: ReturnType<typeof setTimeout> | undefined;

let heights: Map<string, number> | null = null;
let heightTimer: ReturnType<typeof setTimeout> | undefined;

function ensurePreviews() {
  if (previews) return previews;
  previews = new Map();
  const saved = cached<[string, PreviewEntry][]>(previewKey);
  if (!Array.isArray(saved)) return previews;
  const now = Date.now();
  for (const pair of saved) {
    if (!Array.isArray(pair) || typeof pair[0] !== "string" || !pair[1] || typeof pair[1].at !== "number") continue;
    const ttl = pair[1].value ? previewHitTtl : previewMissTtl;
    if (now - pair[1].at < ttl) previews.set(pair[0], pair[1]);
  }
  return previews;
}

function flushPreviews() {
  clearTimeout(previewTimer);
  previewTimer = undefined;
  if (!previews) return;
  remember(previewKey, [...previews.entries()]);
}

export function getCachedPreview(href: string): { hit: true; value: LinkPreview | null; at: number } | { hit: false } {
  const map = ensurePreviews();
  const entry = map.get(href);
  if (!entry) return { hit: false };
  const ttl = entry.value ? previewHitTtl : previewMissTtl;
  if (Date.now() - entry.at >= ttl) {
    map.delete(href);
    return { hit: false };
  }
  // Refresh LRU recency.
  map.delete(href);
  map.set(href, entry);
  return { hit: true, value: entry.value, at: entry.at };
}

export function setCachedPreview(href: string, value: LinkPreview | null) {
  const map = ensurePreviews();
  map.delete(href);
  map.set(href, { value, at: Date.now() });
  while (map.size > previewLimit) {
    const oldest = map.keys().next().value;
    if (oldest === undefined) break;
    map.delete(oldest);
  }
  clearTimeout(previewTimer);
  previewTimer = setTimeout(flushPreviews, 250);
}

function ensureHeights() {
  if (heights) return heights;
  heights = new Map();
  const saved = cached<[string, number][]>(heightKey);
  if (!Array.isArray(saved)) return heights;
  for (const pair of saved) {
    if (Array.isArray(pair) && typeof pair[0] === "string" && typeof pair[1] === "number" && pair[1] > 0) {
      heights.set(pair[0], pair[1]);
    }
  }
  return heights;
}

function flushHeights() {
  clearTimeout(heightTimer);
  heightTimer = undefined;
  if (!heights) return;
  remember(heightKey, [...heights.entries()]);
}

export function getCachedCardHeight(key: string): number | undefined {
  const map = ensureHeights();
  const value = map.get(key);
  if (value === undefined) return undefined;
  map.delete(key);
  map.set(key, value);
  return value;
}

export function setCachedCardHeight(key: string, height: number) {
  const map = ensureHeights();
  if (map.get(key) === height) return;
  map.delete(key);
  map.set(key, height);
  while (map.size > heightLimit) {
    const oldest = map.keys().next().value;
    if (oldest === undefined) break;
    map.delete(oldest);
  }
  clearTimeout(heightTimer);
  heightTimer = setTimeout(flushHeights, 250);
}

/** Promote `item` to the front of a bounded LRU list without mutating `list` if already at the head. */
export function touchLru<T>(list: readonly T[], item: T, limit: number): T[] {
  if (list[0] === item && list.length <= limit) return list as T[];
  const next = [item, ...list.filter(entry => entry !== item)];
  return next.length > limit ? next.slice(0, limit) : next;
}

onForget(() => {
  clearTimeout(previewTimer);
  previewTimer = undefined;
  previews = null;
  clearTimeout(heightTimer);
  heightTimer = undefined;
  heights = null;
});
