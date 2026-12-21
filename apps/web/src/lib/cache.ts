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

export function isMobileViewport() {
  return typeof matchMedia === "function" && matchMedia("(max-width: 760px)").matches;
}

/**
 * Keep up to `limit` items in stable insertion order (never reordering existing DOM nodes,
 * which would reload iframes), while evicting the least-recently-used item on overflow.
 */
export function retainStableLru<T>(
  slots: readonly T[],
  recency: T[],
  item: T,
  limit: number,
  isValid?: (entry: T) => boolean,
): T[] {
  const validSlots = isValid ? slots.filter(isValid) : [...slots];
  if (isValid) {
    for (let i = recency.length - 1; i >= 0; i--) {
      if (!isValid(recency[i])) recency.splice(i, 1);
    }
  }
  const seenAt = recency.indexOf(item);
  if (seenAt >= 0) recency.splice(seenAt, 1);
  recency.push(item);

  const alreadyPresent = validSlots.includes(item);
  let next = alreadyPresent ? validSlots : [...validSlots, item];
  while (next.length > limit) {
    const victim = recency.find(entry => entry !== item && next.includes(entry));
    if (victim === undefined) break;
    next = next.filter(entry => entry !== victim);
    const idx = recency.indexOf(victim);
    if (idx >= 0) recency.splice(idx, 1);
  }
  if (next.length === slots.length && next.every((entry, i) => entry === slots[i])) {
    return slots as T[];
  }
  return next;
}

onForget(() => {
  clearTimeout(previewTimer);
  previewTimer = undefined;
  previews = null;
  clearTimeout(heightTimer);
  heightTimer = undefined;
  heights = null;
});
