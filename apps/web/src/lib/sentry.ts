import * as Sentry from "@sentry/sveltekit";
import type { HandleClientError } from "@sveltejs/kit/hooks";
import { SENTRY_TUNNEL_PATH } from "@repo/shared";
import { extractErrorDetails } from "./errorDetails.ts";
import { isStaleChunkError, reloadingForNewBuild, triggerStaleBuildReload } from "./stale-build.ts";

/**
 * `vite.config.ts` bakes `__SENTRY_TARGET__` into the build (null in development or when `SENTRY_ENVIRONMENT`
 * is unset), in which case Sentry stays uninitialized and every call here is a no-op.
 */
export function initSentry() {
  if (import.meta.env.DEV || !__SENTRY_TARGET__) return;
  const { dsn, environment, release } = __SENTRY_TARGET__;
  Sentry.init({
    dsn,
    environment,
    release,
    tunnel: SENTRY_TUNNEL_PATH,
    // A 5xx from the API becomes a browser event in the same trace as the server's own.
    // The tunnel is excluded so a 5xx forwarded from Sentry never loops back through it.
    integrations: [Sentry.httpClientIntegration({ failedRequestTargets: [/\/api\/(?!sentry$)/] })],
    // Errors only: no transactions or spans, while still propagating `sentry-trace` to the Worker.
    tracesSampleRate: 0,
    beforeSend: event => (reloadingForNewBuild() ? null : event),
  });
}

export type SentryUser = { id: string; email?: string; name?: string };

export const identify = (user: SentryUser | null) =>
  Sentry.setUser(user && { id: user.id, email: user.email, username: user.name });

export const reportError = (error: unknown, extra?: Record<string, unknown>) =>
  Sentry.captureException(error, { extra });

export const lastEventId = () => Sentry.lastEventId();

const sentryHandleError = Sentry.handleErrorWithSentry<HandleClientError>(input => {
  if (input.kind === "unknown") console.error(input.error);
  const details = extractErrorDetails(input.error, input.event?.url?.href ?? location.href);
  const eventId = input.kind === "unknown" ? Sentry.lastEventId() : undefined;
  return {
    ...details,
    ...(eventId ? { eventId } : {}),
  };
});

export const handleError: HandleClientError = input => {
  if (input.kind === "unknown" && isStaleChunkError(input.error) && triggerStaleBuildReload()) {
    return extractErrorDetails(input.error, input.event?.url?.href ?? location.href);
  }
  return sentryHandleError(input);
};
