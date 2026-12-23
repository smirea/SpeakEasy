import adapter from "@sveltejs/adapter-static";
import { sentrySvelteKit } from "@sentry/sveltekit/vite";
import { feedbackEngine } from "@stefan.inc/feedback-engine/vite";
import { resolve } from "node:path";
import { sveltekit } from "@sveltejs/kit/vite";
import { defineConfig } from "vite";
import { parseSentryTarget, SENTRY_DSN } from "../../packages/shared/src/sentry.ts";
import { sentryRelease } from "../../scripts/sentry-release.mts";
import env from "./env.ts";

const sentry = parseSentryTarget(SENTRY_DSN.web, {
  environment: env.SENTRY_ENVIRONMENT,
  release: sentryRelease(env.SENTRY_ENVIRONMENT, env.SENTRY_RELEASE),
});
if (sentry.problem) throw new Error(`Invalid web Sentry configuration: ${sentry.problem}`);

export default defineConfig({
  define: {
    __WEB_PORT__: JSON.stringify(env.WEB_PORT),
    __FRAME_PORT__: JSON.stringify(Number(new URL(env.API_URL).port || 6201) + 1),
    __BUILD__: JSON.stringify(Date.now().toString(36)),
    __MAPS_KEY__: JSON.stringify(env.GOOGLE_MAPS_BROWSER_KEY ?? ""),
    __SENTRY_TARGET__: JSON.stringify(sentry.target),
  },
  // The deploy uploads source maps to Sentry and deletes them before publishing assets.
  build: { sourcemap: sentry.target ? "hidden" : false },
  plugins: [
    // Only for SvelteKit 3 navigation/client integration; CI uploads source maps with sentry-cli.
    sentrySvelteKit({ autoUploadSourceMaps: false, autoInstrument: false }),
    sveltekit({
      preprocess: [feedbackEngine({ root: resolve(import.meta.dirname, "../..") })],
      // Open tabs also check when they regain focus.
      version: { pollInterval: 5 * 60_000 },
      adapter: adapter({
        fallback: "index.html",
      }),
    }),
  ],
  clearScreen: false,
  optimizeDeps: {
    exclude: ["@tanstack/svelte-query"],
  },
  server: {
    allowedHosts: env.WEB_HOST ? [env.WEB_HOST] : undefined,
    port: env.WEB_PORT,
    strictPort: true,
    proxy: {
      "/api": {
        target: env.API_URL,
        // With a matching Host, local Wrangler rewrites even the browser Origin to the deployed domain.
        // Preserve the browser host in X-Forwarded-Host and send the proxy target as Host.
        changeOrigin: true,
        xfwd: true,
        ws: true,
        configure(proxy) {
          // xfwd omits the host on WebSocket upgrades.
          proxy.on("proxyReqWs", (upstream, request) => {
            if (request.headers.host && !upstream.hasHeader("x-forwarded-host"))
              upstream.setHeader("x-forwarded-host", request.headers.host);
          });
        },
        secure: false,
      },
    },
  },
});
