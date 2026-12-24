import { mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { config } from "./config.ts";

// Run the same SQLite objects, alarms, hibernating sockets and R2 paths as the Worker.
// Wrangler requires an assets directory even when Vite is serving the UI.
const root = new URL("../../../", import.meta.url);
await mkdir(new URL("apps/web/build/", root), { recursive: true });
// Keep cards and artifacts on separate origins, just as in production.
// Never forward cookies, arbitrary paths or Wrangler's development endpoints.
for (const kind of ["card", "artifact"]) Bun.serve({
  hostname: "127.0.0.1",
  port: config.port + (kind === "artifact" ? 2 : 1),
  fetch(request) {
    const { pathname: path, search } = new URL(request.url);
    if ((request.method === "GET" || request.method === "HEAD") && /^\/(theme\.(css|js|md)|blocks\.js)$/.test(path))
      return new Response(Bun.file(new URL("apps/web/dist/pages" + path, root)), { headers: { "access-control-allow-origin": "*" } });
    if (request.method !== "GET" || !/^\/api\/(page|photo\/[a-f0-9]{16})\/[a-f0-9-]{36}$/.test(path))
      return new Response(null, { status: 404 });
    return fetch(`http://127.0.0.1:${config.port}${path}${search}`, {
      headers: { "x-frame-proxy": kind, "accept-encoding": "identity" },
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
    ...(config.mapsKey ? ["--var", `GOOGLE_MAPS_API_KEY:${config.mapsKey}`] : []),
    ...(process.argv.includes("--sso") ? ["--var", "LOCAL_SSO:true"] : []),
    "--show-interactive-dev-session=false",
  ],
  {
    cwd: fileURLToPath(root),
    stdin: "inherit",
    stdout: "inherit",
    stderr: "inherit",
    env: { ...process.env, CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV: "false", WRANGLER_SEND_METRICS: "false" },
  },
);
process.on("SIGINT", () => worker.kill());
process.on("SIGTERM", () => worker.kill());
process.exit(await worker.exited);
