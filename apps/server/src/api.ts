import type { Accounts } from "./accounts.ts";
import type { Workspace } from "./worker.ts";
import { errorResponse, Problem } from "./db.ts";
import { renderPage } from "./files.ts";

export type Bindings = {
  APP_ENV: "development" | "production";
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
    const page = /^\/api\/page\/([a-f0-9-]{36})$/.exec(path);
    if (
      page &&
      request.method === "GET" &&
      env.APP_ENV === "development" &&
      request.headers.get("x-frame-proxy") === "1"
    )
      return renderPage(env.FILES, page[1]);
    const origin = request.headers.get("Origin");
    const site = request.headers.get("Sec-Fetch-Site");
    // mpm terminates local TLS and proxies the original hostname to Vite.
    const host = env.APP_ENV === "development" ? (request.headers.get("x-forwarded-host") ?? url.host) : url.host;
    if (
      (site && site !== "same-origin" && site !== "none") ||
      (origin && (!URL.canParse(origin) || new URL(origin).host !== host))
    ) {
      throw new Problem("Open chat on its original site.", 403);
    }
    const space = /^\/api\/w\/([a-f0-9]{16})\/[a-z-]+$/.exec(path);
    if (space) return await env.WORKSPACE.getByName(space[1]).fetch(request);
    if (path.startsWith("/api/account/")) return await directory(env).fetch(request);
    throw new Problem("Not found.", 404);
  } catch (error) {
    return errorResponse(error);
  }
}
