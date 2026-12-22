import { SENTRY_TUNNEL_PATH } from "@repo/shared";
import type { Accounts } from "./accounts.ts";
import type { Workspace } from "./worker.ts";
import { errorResponse, Problem } from "./db.ts";
import { servePage } from "./pages.ts";
import { sentryTunnel } from "./sentry.ts";
import { defaultFeatures, skillMarkdown } from "./skill.ts";
import { workerSkill } from "./worker-skill.ts";

export type Bindings = {
  APP_ENV: "development" | "production";
  SETUP_TOKEN?: string;
  APNS_KEY_ID?: string;
  APNS_PRIVATE_KEY_B64?: string;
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
};

export function directory(env: Bindings) {
  return env.ACCOUNTS.getByName("accounts");
}

export async function handleApi(request: Request, env: Bindings): Promise<Response> {
  try {
    const url = new URL(request.url);
    const path = url.pathname;
    if (path === "/api/status") return Response.json({ ok: true, now: new Date().toISOString() });
    if ((path === "/api/skill.md" || path === "/api/worker-skill.md") && (request.method === "GET" || request.method === "HEAD")) {
      const markdown = path === "/api/skill.md" ? skillMarkdown : workerSkill(defaultFeatures);
      return new Response(request.method === "HEAD" ? null : markdown, {
        headers: {
          "content-type": "text/markdown; charset=utf-8",
          "cache-control": "no-cache",
          "x-content-type-options": "nosniff",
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
      !!space && (space[2] === "agent-claim" || (space[2] === "mcp" && /^Bearer /i.test(request.headers.get("Authorization") ?? "")));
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
