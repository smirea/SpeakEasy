import { SENTRY_TUNNEL_PATH } from "@repo/shared";
import type { Accounts } from "./accounts.ts";
import type { Workspace } from "./worker.ts";
import { errorResponse, Problem } from "./db.ts";
import { servePage } from "./pages.ts";
import { sentryTunnel } from "./sentry.ts";
import { skillMarkdown } from "./skill.ts";

export type Bindings = {
  APP_ENV: "development" | "production";
  SETUP_TOKEN?: string;
  APNS_KEY_ID?: string;
  APNS_PRIVATE_KEY_B64?: string;
  /** Looks up places. Without it, links to them are saved with what they say themselves. */
  GOOGLE_MAPS_API_KEY?: string;
  LOCAL_SSO?: string;
  SENTRY_ENVIRONMENT?: string;
  SENTRY_RELEASE?: string;
  AUTH: {
    permit(invite: string, state: string): Promise<void>;
    profile(sub: string): Promise<import("@stefan.inc/auth").Identity | null>;
  };
  AUTH_LIMIT: RateLimit;
  ACCOUNTS: DurableObjectNamespace<Accounts>;
  WORKSPACE: DurableObjectNamespace<Workspace>;
  FILES: R2Bucket;
  ASSETS: Fetcher;
};

export function directory(env: Bindings) {
  return env.ACCOUNTS.getByName("accounts");
}

/**
 * Answers a path outside the API that no built file matches. The app routes in the browser, so it gets the app's page.
 * A chunk can be missing for a moment while a deploy spreads. The app's page in its place would be kept for a year as
 * that chunk, because of the cache header of `/_app/immutable/`, and break the app in that browser.
 */
function appShell(request: Request, url: URL, env: Bindings) {
  if (url.pathname.startsWith("/_app/"))
    return new Response(null, { status: 404, headers: { "cache-control": "no-store", "x-content-type-options": "nosniff" } });
  return env.ASSETS.fetch(new Request(new URL("/", url), request));
}

export async function handleApi(request: Request, env: Bindings): Promise<Response> {
  try {
    const url = new URL(request.url);
    const path = url.pathname;
    if (!path.startsWith("/api/")) return await appShell(request, url, env);
    if (path === "/api/status") return Response.json({ ok: true, now: new Date().toISOString() });
    if (path === "/api/skill.md" && (request.method === "GET" || request.method === "HEAD")) {
      return new Response(request.method === "HEAD" ? null : skillMarkdown, {
        headers: {
          "content-type": "text/markdown; charset=utf-8",
          "cache-control": "no-cache",
          "x-content-type-options": "nosniff",
          "x-robots-tag": "noindex",
        },
      });
    }
    const frame = request.headers.get("x-frame-proxy");
    if (env.APP_ENV === "development" && (frame === "card" || frame === "artifact"))
      return servePage(request, env.FILES, frame === "artifact");
    // Only this navigation may arrive from Auth. Its flow cookie and PKCE bind it to this browser.
    if (path === "/api/account/callback" && request.method === "GET") return await directory(env).fetch(request);
    const origin = request.headers.get("Origin");
    const site = request.headers.get("Sec-Fetch-Site");
    const space = /^\/api\/w\/([a-f0-9]{16})\/([a-z-]+)$/.exec(path);
    const tokenEndpoint =
      !!space && (space[2] === "agent-claim" || /^Bearer /i.test(request.headers.get("Authorization") ?? ""));
    // mpm terminates local TLS and proxies the original hostname to Vite.
    const host = env.APP_ENV === "development" ? (request.headers.get("x-forwarded-host") ?? url.host) : url.host;
    if (
      !tokenEndpoint &&
      ((site && site !== "same-origin" && site !== "none") ||
        (origin && (!URL.canParse(origin) || new URL(origin).host !== host)))
    ) {
      throw new Problem("Open SpeakEasy on its original site.", 403);
    }
    if (path === SENTRY_TUNNEL_PATH && request.method === "POST") return await sentryTunnel(request, env);
    if (space) {
      if (env.APP_ENV === "production" && request.method === "POST" && space[2] === "agent-claim") {
        const key = "claim:" + (request.headers.get("CF-Connecting-IP") ?? "unknown");
        if (!(await env.AUTH_LIMIT.limit({ key })).success)
          throw new Problem("Too many attempts. Try again in a minute.", 429);
      }
      return await env.WORKSPACE.getByName(space[1]).fetch(request);
    }
    const starts = (request.method === "POST" && path === "/api/account/start") ||
      (request.method === "GET" && path === "/api/account/native");
    if (env.APP_ENV === "production" && starts) {
      const key = "start:" + (request.headers.get("CF-Connecting-IP") ?? "unknown");
      if (!(await env.AUTH_LIMIT.limit({ key })).success)
        throw new Problem("Too many attempts. Try again in a minute.", 429);
    }
    if (path.startsWith("/api/account/")) return await directory(env).fetch(request);
    throw new Problem("Not found.", 404);
  } catch (error) {
    return errorResponse(error);
  }
}
