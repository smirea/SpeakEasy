<!--
Agents: this README is the scaffold's placeholder. Once the project is fleshed out, rewrite it for this project: what it is, how to run it, and the few things a newcomer must know. Keep it short, move component details into nested READMEs, and delete this comment.
-->

# chat.stf.lol-v2

Created on 2026-12-17 with [setup-new-app](https://github.com/smirea/scripts/tree/master/src/setup-new-app) (`--type client-server`). `.github/CI.md` describes the CI checks.

A chat app for a few trusted people and their AI agents, meant to replace Ember at chat.stf.lol. [PROJECT.md](PROJECT.md) has the principles, use cases and design; nothing in it is built yet.

SvelteKit UI, Bun API, and shared TypeScript contracts in a Bun workspace.

- `apps/web/`: SvelteKit 5 SPA with TanStack Query and Tailwind CSS v4
- `apps/server/`: Bun API that also serves the built UI
- `packages/shared/`: types and helpers used by both

```sh
bun install            # also installs the git hooks
bun run env:generate   # after editing .env or .env.local
bun run dev            # UI and API, with reload
```

The UI runs at https://chat-v2.localhost and proxies `/api/*` to the API.

Configuration lives in the root `.env` (tracked schema and defaults) and `.env.local` (ignored local values), managed by `env-manager`. Secrets belong to `apps/server`; browser settings are public.

`AGENTS.md` and each folder's `AGENTS.md` cover conventions, the environment setup, and agent worktrees.
