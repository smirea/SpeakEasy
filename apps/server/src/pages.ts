import { renderPage } from "./files.ts";

export async function servePage(request: Request, bucket: R2Bucket, artifact: boolean) {
  const page = /^\/api\/page\/([a-f0-9-]{36})$/.exec(new URL(request.url).pathname);
  if (request.method !== "GET" || !page) return new Response(null, { status: 404 });
  return renderPage(bucket, page[1], artifact);
}

// Neither frame origin has application assets, sessions or Durable Object bindings.
export default {
  fetch(request: Request, env: { FILES: R2Bucket }) {
    return servePage(request, env.FILES, new URL(request.url).hostname !== "speakeasy-pages.stf.lol");
  },
} satisfies ExportedHandler<{ FILES: R2Bucket }>;
