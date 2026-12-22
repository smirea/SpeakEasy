# Checks and deployment

Pull requests, pushes to `master` and manual runs each run five independent jobs. The jobs use the Bun release in `.bun-version`, `bun install --frozen-lockfile` and the committed environment readers. Actions are pinned by SHA. Dependabot checks them weekly.

- `bun run lint:ci` checks the source without fixing it.
- `bun run typecheck` checks the Svelte app, Workers and repository scripts.
- `bun run test` runs in-process Bun tests.
- `bun run db:check` checks SQLite query plans for history, unread counts, replay and alarm delivery.
- `bun run build` builds the static app and both Worker entrypoints.

Only a successful push run on `master` deploys. Push runs are serialized so a deploy can finish. Pull requests and manual checks cannot cancel a deployment. The deploy job runs `bun run deploy:workers` (`scripts/deploy.ts`), which builds the UI with `SENTRY_ENVIRONMENT=production` and `SENTRY_RELEASE`, bundles the Worker, injects and uploads source maps to Sentry (`speakeasy-web` and `speakeasy-worker` in org `self-uo7`), deletes `.map` files from `apps/web/build`, deploys `chat-pages` and `chat`, and finalizes the Sentry release, then checks the public API and signed-out session. Manual releases via `bun run deploy` run the same script. Only deployment steps receive the Cloudflare account ID, scoped deploy token, and `SENTRY_AUTH_TOKEN`.

## Production configuration

The `chat` Worker in `wrangler.jsonc` owns the custom domain `speakeasy.stf.lol`, static assets, SQLite objects and authentication rate limit. The `chat-pages` Worker in `wrangler.pages.jsonc` serves sandboxed cards at `speakeasy-pages.stf.lol` and HTML artifacts at `speakeasy-artifacts.stf.lol`. Provision the private `chat-files` bucket before deploying either Worker. The deploy token can update Workers and their routes. It does not manage storage. Wrangler may skip its bucket provisioning check.

The env-manager project remains `chat-v2`. Run `bun run secrets:github` after rotating deployment credentials, and `bun run secrets:push` after changing Worker secrets. The first signup uses `SETUP_TOKEN`, a random 32-byte value encoded in lowercase hex. Run `bun run setup` on the owner's Mac to open first signup. A completed installation only accepts invitations. CI never runs env-manager or needs that token.

Use `bun run deploy` from the repository root for a manual release. The separate `smirea/scripts` repository owns the shared `email-save` Worker. Its private `CHAT` service binding requires the `ChannelEmail` export on `chat`.
