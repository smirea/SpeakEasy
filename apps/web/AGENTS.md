# Web UI

- An icon button says what it does in its `aria-label`, or in a shorter `title`, and `hoverTips` (`src/lib/touchTip.ts`) shows those words to a resting mouse everywhere. Only an X, an arrow and Send go without. Add `{@attach touchTip}` where a held finger should see them too, and to anything else that only a `title` explains, since a phone can't hover.
- A block in a message or page lines up with the text on both sides. Only a row that scrolls sideways runs on to the edge of the pane, and at rest its first card stands under the text too.
- Svelte 5 and SvelteKit 3 SPA (`@sveltejs/adapter-static`) with TanStack Query configured in `src/routes/+layout.svelte`.
- Import modules from `src/lib/` using `#lib/*` subpath imports with explicit extensions (`package.json` `imports`); SvelteKit 3 removed `$lib` and deprecated `config.alias`.
- Global styles live in `src/routes/layout.css` and theme tokens in `src/routes/theme.css` (`html[data-theme]`). Use Svelte component CSS for app styling; `@tailwindcss/browser` is bundled into `dist/pages/theme.js` (`src/frame/theme.ts`) so agent-authored HTML blocks can use Tailwind utilities and theme tokens.
- `src/lib/blocks/` draws the [blocks](../../docs/blocks.md) of messages and pages. The same components run inside HTML blocks as `<speakeasy-items>` (`src/frame/`, built by `vite.frame.ts`), so they take a `BlockHost` and never the whole `Room`.
- Run `bun run web:dev` from the root, or `bun run dev` here. Scripts pass `--env-file=.env.local` explicitly; `env.ts` is only for Node-side Vite configuration and must not be imported by browser code.
- Browser API requests use same-origin `/api/*`; Vite proxies them directly to `API_URL`.
- Edit schema and values at the repo root and run `bun run env:generate` to update child outputs; do not maintain a child `.env` schema.
- Anything a person can fold or expand in place (a thread, an email, a `<details>`) keeps that state across reloads through `room.folds` (`src/lib/folds.svelte.ts`). Menus, popovers and dialogs always start closed.
  <!-- Recorded by claude-code/claude-opus-5-6 (unknown) at the user's request: "that page should remember collapsed state in local storage (and generally whenever we have collapsed things in the UI)". Threads, emails and the webhook field forgot their state, and a list a link pointed at reopened on every reload. -->
