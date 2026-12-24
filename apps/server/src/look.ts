import { messagePath } from "@repo/shared";
import type { Actor, Context } from "./actions.ts";
import { Problem, requireThat } from "./db.ts";

// Taller than any real screen, since nobody scrolls here. A model shrinks bigger pictures anyway.
const height = 1500;
const screens = [
  { name: "Phone", width: 390, deviceScaleFactor: 1.5, isMobile: true, hasTouch: true },
  { name: "Computer", width: 1200, deviceScaleFactor: 1, isMobile: false, hasTouch: false },
];

/** Pictures of a page or a message as the agent's owner sees it, on a phone and on a computer. */
export async function look(ctx: Context, actor: Actor, target: { page?: string; message?: number; part: number }, origin: string) {
  const { store, env } = ctx;
  const browser = env.BROWSER;
  requireThat(browser && ctx.visit, "Pictures aren't available here.", 503);
  const { page, message, part } = target;
  requireThat((page === undefined) !== (message === undefined), "Pass either `page` or `message`.");
  const said = message === undefined ? undefined : store.message(message);
  const written = page === undefined ? undefined : store.versions(page)[0];
  requireThat(said ? !said.deleted : written, said ? "That message was deleted." : "Page not found.", 404);
  const owner = store.owner(actor.member.id).id;
  const channel = store.channel((said ?? written)!.channel, owner);

  const visit = await ctx.visit(owner);
  const path = messagePath(visit.slug, channel, store.members(), said?.seq ?? 0, said?.thread ?? undefined);
  const url = origin + (said ? path : `${path.split("?")[0]}?page=${page}`);
  const { hostname, protocol } = new URL(origin);
  try {
    const shots = await Promise.allSettled(screens.map(async ({ name, width, ...device }) => {
      const response = await browser.quickAction("screenshot", {
        url,
        cookies: [{ name: "speakeasy_session", value: visit.token, domain: hostname, path: "/api", httpOnly: true, secure: protocol === "https:", sameSite: "Lax" }],
        viewport: { width, height: said ? height : height * part, ...device },
        gotoOptions: { waitUntil: "load", timeout: 20_000 },
        waitForSelector: { selector: said ? `[data-seq="${said.seq}"]` : ".reader .content :is(.document, iframe)", timeout: 15_000 },
        // Photos, maps and HTML arrive after the words.
        waitForTimeout: 3000,
        // A page gets the whole window, like after pressing "Expand page".
        addStyleTag: [{ content: ".pages { position:fixed !important; inset:0 !important; width:100% !important; z-index:9; } .message-actions { display:none !important; }" }],
        ...(said && { selector: `[data-seq="${said.seq}"]` }),
        screenshotOptions: { type: "webp", quality: 80, ...(!said && { clip: { x: 0, y: height * (part - 1), width, height } }) },
        cacheTTL: 0,
      });
      if (!response.ok) throw new Error(`${name}: ${response.status} ${(await response.text()).slice(0, 300)}`);
      return { name, data: Buffer.from(await response.arrayBuffer()).toString("base64"), mimeType: "image/webp" };
    }));
    const pictures = shots.flatMap(shot => (shot.status === "fulfilled" ? [shot.value] : []));
    for (const shot of shots) if (shot.status === "rejected") console.error("Look failed", shot.reason);
    if (!pictures.length) throw new Problem("Couldn't take the pictures. What you posted is fine, so carry on without them.", 502);
    return pictures;
  } finally {
    await visit.end();
  }
}
