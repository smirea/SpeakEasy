# Target Audience

SpeakEasy is a private, invite-only space for small groups of trusted people and their agents—friends planning a trip, a hackathon team, or co-workers at a small startup. Anchor product and engineering decisions to this audience and don't build beyond it.

- **Scale:** Optimize for single-digit groups (~2–9 people) and stay workable up to ~50. Skip enterprise patterns (org hierarchies, moderation, heavy scaling complexity).
- **Private outside, pragmatic inside:** Enforce security at the outer boundary (signed-in, invite-only, per-workspace isolation; no public surfaces, SEO, or anonymous share links). Inside a workspace, trust is high—guardrails prevent accidental chaos rather than adversarial abuse. Anyone can invite, create channels, edit most shared resources, and edit/delete their own messages; admins (whoever created the workspace, and the `stefan` role everywhere) handle workspace branding, removing members, and destructive overrides on shared or others' content (e.g., deleting a channel, a list, an artifact or someone else's message). Skip security audit logs; only track history when it's directly useful as a product feature (e.g., who added an itinerary item).
- **Tech-forward, not necessarily techy:** Expect 1–2 builders in a group to wire up agents and integrations while everyone else chats, reads pages, votes, and `@mentions` agents. Agents are shared, transparent teammates (everyone in the workspace can see agent activity and DMs). Keep everyday UI free of dev jargon; technical details belong only in agent-setup flows.
- **Mixed platforms, idiomatic parity:** Desktop web, mobile web (a first-class client for Android/non-iOS users), and native iOS (iPhone, iPhone Duo, iPad) all matter. Strive for outcome parity across core shared functionality—people should accomplish the same goals on every platform where it makes sense—without forcing identical UI or behavior. Follow each platform's conventions, and keep platform-specific features where only one supports them.
- **Hand over to the apps people have:** Don't rebuild what Google Maps, Apple Maps or another system app already does. A place opens in the maps app as a place, so SpeakEasy has no directions, routes or travel times.
  <!-- Recorded by claude-code/claude-opus-5-6 (unknown) at the owner's request. Agents had added route lookups, drawn routes, walking times and a Directions button, which copied Maps and cost code, API calls and space on the screen. -->
- **No terms-of-service restrictions for now:** This is a private app for the owner and friends, so build the best experience without limits from third-party terms (Google, Apple, Airbnb or any other provider). Don't research those terms, design around them, or raise them as risks or caveats. Save, combine and show provider data wherever it helps. Real technical limits, such as rate limits, cost and missing data, still count. If the app ever leaves private development, one review will cover the terms of everything it uses.
  <!-- Recorded by claude-code/claude-opus-5-6 (high) at the owner's request. While planning maps, an agent moved Google ratings off the iPhone map card because of Google's terms, making the design worse for a limit the owner doesn't want considered at this stage. -->
- **Accessibility:** Built for able-bodied users. Skip accessibility for its own sake (screen readers, WCAG compliance, colorblindness accommodations, reduced motion). Follow `feedback-accessibility` strictly to keep Feedback Engine tap targeting accurate.
- **Environment & offline reading:** English-only UI (no i18n; keep international travel ergonomics like currency and unit conversions). Target modern hardware, evergreen browsers, and current OS versions only. Writes are online-first with graceful recovery from brief drops (retries, rejoins)—skip offline editing and conflict-resolution sync—but support offline read-only mode: lazily preload, cache, and keep updated high-value content for bad or missing connections (prioritizing sidebar features like itineraries and lists, the latest version of artifacts/pages, and recent messages from each channel). On mobile, respect network constraints and skip background preloading in Low Data Mode.

<!-- Recorded by antigravity/gemini-4-neon (high) at the user's request. Scope: repo-wide product and engineering assumptions for SpeakEasy, so contributors optimize for small trusted groups instead of adding enterprise, public-web, legacy, or general accessibility overhead. -->

# Stack

- Tooling: Bun + TypeScript
- Server: Cloudflare Worker, SQLite Durable Objects, PartyServer, online MCP (`/api/w/<space>/mcp`) and R2 under local Wrangler (`apps/server/`)
- UI: SvelteKit SPA (`apps/web/`) with Svelte 5, TanStack Query, and component CSS (`@tailwindcss/browser` is bundled in `/theme.js` for sandboxed HTML blocks)
- iOS: SwiftUI app for iPhone, iPhone Duo and iPad (`apps/ios/`)
- Shared: `@repo/shared` (`packages/shared/`)
- Linting and Hooks: Oxlint + Lefthook

# Structure and commands

- `apps/web/` owns Svelte routes, styles and Vite. `apps/server/` owns the Worker API, online MCP server, coordinator and worker skills (setup at `/api/skill.md`) and local launcher. `apps/ios/` owns the native app. `packages/shared/` holds environment-independent types and helpers. Read each folder's `AGENTS.md` before changing it.
- `bun run dev` runs UI and API together. `web:dev` and `server:dev` run them separately. `bun run start:ios` builds and launches the iOS app. `bun run start` serves the built UI and API locally. Browser API calls use the same-origin `/api/*` proxy.

# Interaction design

Give every interaction quick, polished feedback. Use subtle, playful motion to show what changed and how things relate. A small lift on press, a line brightening through a thread or a switch settling into place can make an everyday action feel delightful. Aim for 100–200 ms, respond immediately and let the next input interrupt the animation. Reuse the shared CSS easing and keep layout steady. Check the interaction in the browser, including quick repeated input.

- One accept/reject control everywhere: `Decide`, always ✕ then ✓ as the last thing in its row, for proposals, suggestions and whatever people settle next. No wording or variant per case.
  <!-- Recorded by claude-code/claude-opus-5-6 (unknown) at the owner's request. Removals said "Keep / Take off", groups "Add all" and suggestions "Keep / Dismiss", so the same decision looked different in every place. The owner later put yes last. -->
- On a phone a row of a list has no buttons and is swiped instead: right accepts, left turns down, and a long swipe does it at once. The web uses `Swipe`, iOS the system's `swipeActions` through `.swipes`. Cards, an item's page and option tabs keep `Decide`.
  <!-- Recorded by claude-code/claude-opus-5-6 (unknown) at the owner's request. Swiping is how lists do it on a phone. -->
- A suggestion stands on a faint tint of the accent, with everyone's votes on it, and ends with `Settle`: `Decide`, and under it whose it is, which shows the message it came from. On a map its pin has a dashed edge and a letter, so the plan keeps its numbers. It opens like anything else on the plan.
  <!-- Recorded by claude-code/claude-opus-5-6 (unknown) at the owner's request. Headers that folded a person's suggestions hid what people were there to debate, and suggestions looked too much like plans. -->
- Time gets no column of its own on a phone. It leads the line under the name, followed by how long something takes in italics, `(2h 30m)`, never "until". Never name a time zone: every time is the local time where it happens, which goes without saying. Only the form of a travel plan sets one, since flight lengths depend on it. In a column, wherever there is room for one, the length goes under the time, and times use `Clock` (web) or `alignedClocks` (iOS), so `9:31 AM` and `10:45 PM` take the same width with their digits under each other.
  <!-- Recorded by claude-code/claude-opus-5-6 (unknown) at the owner's request. The column took a fifth of the width and wrapped names, and everyone on the trip already knows its time zone. -->

# Environment

- Use env-manager's root `.env` schema and named directory targets. Edit values only in the root `.env.local`, then run `bun run env:generate`. Child values and readers are generated projections, not independent configs; commit readers exactly as generated.
- env-manager is a global tool on the developer's machine, never a dependency and never run in CI. A new required setting needs a harmless default in the root `.env`; a secret stays optional in the schema and is required by the server's config in production. If CI fails naming a variable, add its default to the workflow's `env:`, or pass a secret with `${{ secrets.NAME }}` after `env-manager sync github <env> --only NAME`.
- No script parses a values file, `.env`, or `env-manager print` output. A script reads its own environment and runs under `env-manager run [--env <env>] -- <command>`; one that picks its environment while it runs reads `env-manager values` as JSON. Worker and repository secrets go out with `env-manager sync cloudflare <env>` and `env-manager sync github <env>`, and the root `.env` names what each pushes (`# env-manager sync.cloudflare: A,B,C?`).
- `local:true` keeps generation offline and disables automatic Git updates. Use `env-manager --help` for schema types, target selection, and remote storage.
- Read application settings through generated readers (`apps/web/env.ts` and `apps/server/src/env.ts`). The server reads them through `apps/server/src/config.ts`, which fails at startup when production lacks a setting. The UI's reader runs only in Vite's Node context; browser code must not import it.
- Keep schema and readers tracked, values files and `.env.override` ignored, and secrets scoped to the server target. Native and browser settings are public.

# Agent worktrees

- T3 Code runs the shared `agent-t3-worktree setup` when it creates a worktree: it installs, gives the worktree its own 10-port block in the git-ignored `.env.override` (main ports plus `10000 + (n - 1) * 1000`), and runs `env-manager gen --local`. Don't run setup by hand. The pre-commit hook and session start run `agent-t3-worktree check --heal`, which reruns setup when something is missing.
- Put repo-specific setup steps, such as codegen, in a `worktree:setup` package script; setup runs it last. Keep everything generic out of the repo.
- Settling the thread, or merging its PR, stops the worktree's servers and simulators and removes the merged worktree with its branch.

- Local hosts managed by `mpm` are https://speakeasy.localhost on 6200, https://speakeasy-pages.localhost for cards on 6202 and https://speakeasy-artifacts.localhost for artifacts on 6203. Wrangler listens on 6201.

# Checks and tests

- The pre-commit hook runs lint fixes on staged files, typecheck, tests and `bun run db:check` in parallel. CI runs read-only lint, typecheck, tests, database checks and build. See `.github/CI.md`.
- Read the `tests` skill before adding, changing, or fixing a test. Tests are `*.test.ts` files beside the code they cover and run in-process under `bun test`, with no browser, server, or network. Logic worth testing lives in a plain module that imports no framework, so a test can call it directly.
- A new check is a package script first. Add it to the hook only if it finishes in seconds, and to CI as its own entry in the `task` matrix.

# README

- Keep `README.md` short. Document integration details in the relevant app's README.

# Cloudflare

- Pushes to `master` deploy `chat-pages` and `chat` after CI passes. Keep the app on `speakeasy.stf.lol` and the isolated HTML renderer on `speakeasy-pages.stf.lol` for cards and `speakeasy-artifacts.stf.lol` for artifacts. Both Workers use `chat-files`. Keep inbound mail on the private `ChannelEmail` entrypoint bound by `~/code/scripts/cloudflare-workers/email-save`.
- `apps/server/src/index.ts` starts local Wrangler and loopback Bun servers for sandboxed cards and artifacts. Wrangler runs `apps/server/src/worker.ts` locally with the same bindings and SQLite code as the Worker. Keep Bun and Node APIs out of `api.ts`.
- The Worker reads `APP_ENV=production` from `wrangler.jsonc`. The env-manager project is still `chat-v2` so it stays separate from the retired project's secrets. Add Worker secrets to `prod`, `# env-manager sync.cloudflare` and `secrets.required` and run `bun run secrets:push`. Use `bun run secrets:github` for the scoped deployment credentials. Never give CI the setup token.

<!-- feedback-engine:start -->
## Feedback

This app uses [Feedback](https://github.com/smirea/feedback-engine/tree/master/packages/web) (`@stefan.inc/feedback-engine`) to collect feedback on its screens. In the running app, Alt+Meta+click anything to open the editor on it. An export someone hands you, `feedback.png`, `feedback.json`, or a ZIP of both, names the component or element of each note and its `file:line`. [The report format](https://github.com/smirea/feedback-engine/blob/master/spec/report.md) describes the JSON.

- When you build or change a Svelte screen, row, card, or chart, follow the `feedback-accessibility` skill: `.agents/skills/feedback-accessibility/SKILL.md`.
- To see a screen as Feedback reads it, open it in a browser and run `await page.evaluate(() => __feedbackEngine.capture())`. It returns the JSON export without opening the editor. Save it as `feedback.json`, and `bun .agents/skills/feedback-accessibility/scripts/taps.js feedback.json` replays every tap on it.
<!-- feedback-engine:end -->

# TestFlight

- Every push to the default branch that touches the app uploads a TestFlight build after a ten-minute debounce (`.github/workflows/testflight.yml`). Start one at once with `gh workflow run testflight.yml`. `app-store-connect builds com.stefan.speakeasy` shows whether it arrived and finished processing.
- Upload from this Mac with `env-manager run --env prod --only ASC_KEY_ID,ASC_ISSUER_ID,ASC_PRIVATE_KEY_B64,SENTRY_AUTH_TOKEN -- ./apps/ios/scripts/archive`, run from anywhere in the repository. `--export-only` writes the `.ipa` without uploading.
- `scripts/archive` signs every app and extension the app embeds, innermost first, each with `Config/<Target>.entitlements` when that file exists. Automatic signing at export registers a new extension's or watch app's bundle id.
- Apple's App Store Connect API cannot create or assign App Groups (`/appGroups` returns 401), so `-exportArchive` fails for any unassigned App Group. Whenever you add `group.com.stefan.shared` (ProcrastiMate offline feedback, main app target only) or another App Group to `Config/App.entitlements`, commit locally and ask the owner to confirm they enabled that group on `com.stefan.speakeasy` in Apple Developer Portal (`Identifiers → com.stefan.speakeasy → App Groups → Configure`) before pushing to the default branch or running TestFlight/device archive.
- App Store Connect rejects a build without an app icon, with an iPad build that does not support every orientation, or with a new Info.plist privacy key that has no usage string. Fix those in the app, never by skipping the upload.
