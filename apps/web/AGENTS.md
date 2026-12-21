# Web UI

- Svelte 5 and SvelteKit 3 SPA (`@sveltejs/adapter-static`) with TanStack Query configured in `src/routes/+layout.svelte`.
- Import modules from `src/lib/` using `#lib/*` subpath imports with explicit extensions (`package.json` `imports`); SvelteKit 3 removed `$lib` and deprecated `config.alias`.
- Global styles live in `src/routes/layout.css` and theme tokens in `src/routes/theme.css` (`html[data-theme]`). Use Svelte component CSS for app styling; `@tailwindcss/browser` is bundled into `dist/pages/theme.js` (`src/frame/theme.ts`) so agent-authored HTML cards and artifacts can use Tailwind utilities and theme tokens.
- Run `bun run web:dev` from the root, or `bun run dev` here. Scripts pass `--env-file=.env.local` explicitly; `env.ts` is only for Node-side Vite configuration and must not be imported by browser code.
- Browser API requests use same-origin `/api/*`; Vite proxies them directly to `API_URL`.
- Edit schema and values at the repo root and run `bun run env:generate` to update child outputs; do not maintain a child `.env` schema.
