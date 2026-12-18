import { mkdir } from "node:fs/promises";
import { config } from "./config.ts";

// Run the same SQLite objects, alarms, hibernating sockets and R2 paths as the Worker.
// Wrangler requires an assets directory even when Vite is serving the UI.
const root = new URL("../../../", import.meta.url);
await mkdir(new URL("apps/web/build/", root), { recursive: true });
// The second loopback host serves sandboxed HTML and its public theme files.
// Never forward cookies, arbitrary paths or Wrangler's development endpoints.
Bun.serve({
  hostname: "127.0.0.1",
  port: config.port + 1,
  fetch(request) {
    const path = new URL(request.url).pathname;
    if ((request.method === "GET" || request.method === "HEAD") && /^\/theme\.(css|js|md)$/.test(path))
      return new Response(Bun.file(new URL("apps/web/dist/pages" + path, root)));
    if (request.method !== "GET" || !/^\/api\/page\/[a-f0-9-]{36}$/.test(path))
      return new Response(null, { status: 404 });
    return fetch(`http://127.0.0.1:${config.port}${path}`, {
      headers: { "x-frame-proxy": "1", "accept-encoding": "identity" },
      redirect: "error",
    });
  },
});
const worker = Bun.spawn(
  [
    "bunx",
    "wrangler",
    "dev",
    "--local",
    "--ip",
    "127.0.0.1",
    "--port",
    String(config.port),
    "--inspector-port",
    "0",
    "--var",
    `APP_ENV:${config.environment}`,
    ...(process.argv.includes("--sso") ? ["--var", "LOCAL_SSO:true"] : []),
    "--show-interactive-dev-session=false",
  ],
  {
    cwd: root.pathname,
    stdin: "inherit",
    stdout: "inherit",
    stderr: "inherit",
    env: { ...process.env, CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV: "false", WRANGLER_SEND_METRICS: "false" },
  },
);
process.on("SIGINT", () => worker.kill());
process.on("SIGTERM", () => worker.kill());
process.exit(await worker.exited);
