import { renderPage } from "./files.ts";

// This origin has no application assets, session handling or Durable Object bindings.
export default {
  async fetch(request: Request, env: { FILES: R2Bucket }) {
    const page = /^\/api\/page\/([a-f0-9-]{36})$/.exec(new URL(request.url).pathname);
    if (request.method !== "GET" || !page) return new Response(null, { status: 404 });
    return renderPage(env.FILES, page[1]);
  },
} satisfies ExportedHandler<{ FILES: R2Bucket }>;
