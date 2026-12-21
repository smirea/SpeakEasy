import adapter from "@sveltejs/adapter-static";
import { feedbackEngine } from "@stefan.inc/feedback-engine/vite";
import { resolve } from "node:path";
import { sveltekit } from "@sveltejs/kit/vite";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";
import env from "./env.ts";

export default defineConfig({
  define: {
    __WEB_PORT__: JSON.stringify(env.WEB_PORT),
    __FRAME_PORT__: JSON.stringify(Number(new URL(env.API_URL).port || 6201) + 1),
    __BUILD__: JSON.stringify(Date.now().toString(36)),
  },
  plugins: [
    tailwindcss(),
    sveltekit({
      preprocess: [feedbackEngine({ root: resolve(import.meta.dirname, "../..") })],
      adapter: adapter({
        fallback: "index.html",
      }),
      compilerOptions: {
        warningFilter: (warning) => !warning.code.startsWith("a11y_"),
      },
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
