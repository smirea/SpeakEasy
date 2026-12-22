/** A chunk still missing this soon after a reload is not a replaced deploy, so it fails as usual. */
const RELOAD_WINDOW_MS = 10_000;
const STALE_BUILD_KEY = "speakeasy:stale-build-reload";

const CHUNK_ERROR_PATTERNS = [
  /failed to fetch dynamically imported module/i,
  /importing a module script failed/i,
  /error loading dynamically imported module/i,
  /unable to preload css/i,
  /loading (?:css )?chunk/i,
];

let reloading = false;

/** Whether the page is reloading for a newer deploy, so errors from the old one are not worth reporting. */
export const reloadingForNewBuild = () => reloading;

export function isStaleChunkError(error: unknown): boolean {
  const message =
    error instanceof Error
      ? error.message
      : typeof error === "string"
        ? error
        : typeof error === "object" && error !== null && "message" in error && typeof error.message === "string"
          ? error.message
          : "";
  return CHUNK_ERROR_PATTERNS.some(pattern => pattern.test(message));
}

export function triggerStaleBuildReload(): boolean {
  try {
    const last = Number(sessionStorage.getItem(STALE_BUILD_KEY));
    if (Number.isFinite(last) && Date.now() - last < RELOAD_WINDOW_MS) return false;
    sessionStorage.setItem(STALE_BUILD_KEY, String(Date.now()));
  } catch {
    /* Storage may be unavailable in restricted contexts; avoid reload loops when we can't track the last attempt. */
    if (reloading) return false;
  }
  reloading = true;
  location.reload();
  return true;
}

/**
 * A deploy deletes the previous build's immutable chunks, so a page started from an older shell fails to import them.
 * SvelteKit reloads on such a failure during client navigation, but not while hydrating the initial page, where an
 * import failure otherwise renders a bare 500 error.
 */
export function reloadOnStaleBuild() {
  window.addEventListener("vite:preloadError", event => {
    if (triggerStaleBuildReload()) event.preventDefault();
  });
}
