import { svelte } from "@sveltejs/vite-plugin-svelte";
import { defineConfig } from "vite";
import env from "./env.ts";

/** Builds the app's blocks into one script for the origins that serve agents' HTML. */
export default defineConfig({
  define: { __MAPS_KEY__: JSON.stringify(env.GOOGLE_MAPS_BROWSER_KEY ?? ""), "process.env.NODE_ENV": JSON.stringify("production") },
  logLevel: "warn",
  publicDir: false,
  plugins: [svelte({ configFile: false, compilerOptions: { runes: true, css: "injected" } })],
  build: { outDir: "dist/pages", emptyOutDir: false, target: "esnext", lib: { entry: "src/frame/blocks.ts", formats: ["es"], fileName: () => "blocks.js" } },
});
