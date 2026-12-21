# API server

- `src/index.ts` starts local Wrangler and separate loopback servers for cards and artifacts. Wrangler runs `src/worker.ts` and serves static assets from `apps/web/build/`. Run `bun run server:dev` from the root, or `bun run dev` here.
- Route requests in `src/api.ts`. The Accounts object manages sessions and workspace grants. Each Workspace object owns a SQLite store and hibernating sockets. Keep store and delivery logic runnable in Bun with ordinary SQLite. Use local R2 for uploads and page versions.
- Read local launcher settings from `config` in `src/config.ts`, which wraps the generated `src/env.ts` (and checks `REQUIRED_IN_PRODUCTION` for local runs). The deployed Worker reads Cloudflare bindings directly and enforces required production secrets via `wrangler.jsonc` (`secrets.required`). Declare server-only secrets in the `apps/server` scope of the root `.env`; edit values only in root `.env.local` and run `bun run env:generate`.
- API routes live under `/api/*` (for example `/api/status`). Shared contracts belong in `packages/shared/` (`@repo/shared`), independent of server configuration.
