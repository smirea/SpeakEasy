import { renderPage, servePhoto } from "./files.ts";

export async function servePage(request: Request, bucket: R2Bucket, artifact: boolean, prod = false) {
  const url = new URL(request.url);
  const photo = /^\/api\/photo\/([a-f0-9]{16}\/[a-f0-9-]{36})$/.exec(url.pathname);
  if (request.method === "GET" && photo) return servePhoto(bucket, photo[1]);
  const page = /^\/api\/page\/([a-f0-9-]{36})$/.exec(url.pathname);
  if (request.method !== "GET" || !page) return new Response(null, { status: 404 });
  const response = await renderPage(bucket, page[1], artifact, prod, url.searchParams.has("copy"));
  // The page includes this server's own setup, which has to match /theme.js. The web app's address names its build;
  // the iOS app outlives many of them.
  if (!url.searchParams.has("v") && response.headers.get("Cache-Control") !== "private, no-store")
    response.headers.set("Cache-Control", "private, no-cache");
  return response;
}

// Neither frame origin has application assets, sessions or Durable Object bindings.
export default {
  fetch(request: Request, env: { FILES: R2Bucket }) {
    const host = new URL(request.url).hostname;
    const prod = host === "speakeasy-pages.stf.lol" || host === "speakeasy-artifacts.stf.lol";
    return servePage(request, env.FILES, host !== "speakeasy-pages.stf.lol", prod);
  },
} satisfies ExportedHandler<{ FILES: R2Bucket }>;
