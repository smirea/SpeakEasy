import {
  captureException,
  httpServerIntegration,
  setUser,
  type CloudflareOptions,
  type ErrorEvent,
  type SeverityLevel,
} from "@sentry/cloudflare";
import { envelopeUrl, parseDsn, parseSentryTarget, SENTRY_DSN, SENTRY_TUNNEL_PATH } from "@repo/shared";

type SentryEnv = {
  SENTRY_ENVIRONMENT?: string;
  SENTRY_RELEASE?: string;
};

const isTunnel = (url: string | undefined) => {
  try {
    return new URL(url ?? "", "http://x").pathname === SENTRY_TUNNEL_PATH;
  } catch {
    return false;
  }
};

function isSensitiveRoute(url: string | undefined) {
  try {
    const pathname = new URL(url ?? "", "http://x").pathname;
    return (
      pathname.startsWith("/api/account/") ||
      /^\/api\/w\/[a-f0-9]{16}\/agent-claim$/.test(pathname)
    );
  } catch {
    return false;
  }
}

export function sentryTarget(env: SentryEnv) {
  const parsed = parseSentryTarget(SENTRY_DSN.worker, {
    environment: env.SENTRY_ENVIRONMENT,
    release: env.SENTRY_RELEASE,
  });
  if (parsed.problem) throw new Error(`Invalid Worker Sentry configuration: ${parsed.problem}`);
  return parsed.target;
}

export function sentryOptions(env: SentryEnv): CloudflareOptions {
  let target: ReturnType<typeof sentryTarget>;
  try {
    target = sentryTarget(env);
  } catch {
    return { enabled: false };
  }
  if (!target) return { enabled: false };
  const { dsn, environment, release } = target;
  return {
    dsn,
    environment,
    release,
    // Errors only: no transactions or spans. Errors still carry the trace id the browser sent.
    tracesSampleRate: 0,
    // OAuth codes, agent tokens, and forwarded Sentry envelopes stay out of diagnostics.
    beforeSend: (event: ErrorEvent) => {
      if (isSensitiveRoute(event.request?.url)) delete event.request;
      else if (event.request && isTunnel(event.request.url)) delete event.request.data;
      return event;
    },
    integrations: [
      httpServerIntegration({
        maxRequestBodySize: "always",
        ignoreRequestBody: url => isTunnel(url) || isSensitiveRoute(url),
      }),
    ],
  };
}

export function identify(user: { id: string; name?: string; email?: string } | null) {
  if (!user) {
    setUser(null);
    return;
  }
  setUser({ id: user.id, ...(user.name ? { username: user.name } : {}), ...(user.email ? { email: user.email } : {}) });
}

export function reportError(error: unknown, level: SeverityLevel = "error", extra?: Record<string, unknown>) {
  captureException(error, { level, extra });
}

const decoder = new TextDecoder();

/**
 * Where an envelope from the browser goes: its header's DSN, only when that is the web project's.
 * Anything else is refused, so the tunnel cannot be used to post to another Sentry project.
 */
export function tunnelDestination(envelope: Uint8Array, allowedDsn: string): string | null {
  const allowed = parseDsn(allowedDsn);
  if (!allowed) return null;
  const newline = envelope.indexOf(10);
  let header: unknown;
  try {
    header = JSON.parse(decoder.decode(newline < 0 ? envelope : envelope.subarray(0, newline)));
  } catch {
    return null;
  }
  const raw = (header as { dsn?: unknown } | null)?.dsn;
  const dsn = typeof raw === "string" ? parseDsn(raw) : null;
  if (!dsn || dsn.host !== allowed.host || dsn.projectId !== allowed.projectId) return null;
  return envelopeUrl(allowed);
}

const RATE_LIMIT_HEADERS = ["x-sentry-rate-limits", "retry-after"];

/** `POST /api/sentry`: the browser's only way to Sentry, so CSP and ad-blockers stay out of the way. */
export async function sentryTunnel(request: Request, env: SentryEnv): Promise<Response> {
  if (!sentryTarget(env)) return new Response(null, { status: 204 });
  const body = await request.arrayBuffer().catch(() => null);
  if (!body) return new Response(null, { status: 400 });
  const envelope = new Uint8Array(body);
  const destination = tunnelDestination(envelope, SENTRY_DSN.web);
  if (!destination) return new Response(null, { status: 400 });
  const upstream = await fetch(destination, {
    method: "POST",
    headers: { "Content-Type": "application/x-sentry-envelope" },
    body: envelope,
  });
  const headers = new Headers();
  for (const name of RATE_LIMIT_HEADERS) {
    const value = upstream.headers.get(name);
    if (value) headers.set(name, value);
  }
  await upstream.body?.cancel();
  return new Response(null, { status: upstream.status, headers });
}
