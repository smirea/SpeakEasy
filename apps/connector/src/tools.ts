import { rmSync } from "node:fs";
import type { Workspace } from "./api.ts";
import { replyId, type Sessions } from "./session.ts";

// Keep the bearer in the connector. Only a local process under this account
// can use the chat commands, including in a different T3 child worktree.
export function tools(dir: string, sessions: Sessions, api: Workspace) {
  const unix = dir + "/chat.sock";
  rmSync(unix, { force: true });
  const posting = new Set<string>();
  const server = Bun.serve({
    unix,
    async fetch(req) {
      const channel = req.headers.get("channel") ?? "";
      const through = Number(req.headers.get("through"));
      const action = new URL(req.url).pathname.slice(1);
      server.timeout(req, 65);
      const form = await req.formData();
      const turn = sessions.get(channel);
      if (!turn || !through) return new Response("Unknown channel.", { status: 400 });
      const data = JSON.parse(String(form.get("data")));
      switch (action) {
        case "silent":
          if (turn.through !== through) return new Response("Wake expired.", { status: 409 });
          sessions.handled(channel, through);
          return Response.json({ silent: true });
        case "reply":
        case "post": {
          if (action === "reply") {
            if (turn.through !== through)
              return new Response("Wake expired. Use post for a follow-up.", { status: 409 });
            data.channel = channel;
          }
          // An interrupted first reply and the automatic fallback share a receipt.
          const receipt = replyId(channel, through);
          const first = action === "reply" && !turn.handled && !posting.has(receipt);
          data.clientId = first ? receipt : crypto.randomUUID();
          if (first) posting.add(receipt);
          try {
            form.set("data", JSON.stringify(data));
            const res = await api.request("/messages", "POST", form.has("file") ? form : data);
            if (res.ok && action === "reply") sessions.handled(channel, through);
            return res;
          } finally {
            if (first) posting.delete(receipt);
          }
        }
        case "history":
          return api.request("/history?" + new URLSearchParams(data));
        case "file":
        case "content":
          return api.request(`/${action}?key=${encodeURIComponent(data.key)}`);
        case "versions":
          return api.request("/artifacts?id=" + encodeURIComponent(data.id));
        case "state":
          return api.request("/state");
        case "artifact":
          return api.request("/artifacts", "POST", data);
        case "edit":
          return api.request("/messages", "PATCH", data);
        case "delete":
          return api.request("/messages", "DELETE", data);
        case "react":
          return api.request("/reaction", "POST", data);
        case "dm":
          return api.request("/dm", "POST", data);
        default:
          return new Response("Unknown action.", { status: 400 });
      }
    },
    error: () => new Response("Chat tool failed. Check the connector.", { status: 502 }),
  });
  process.on("SIGTERM", () => process.exit());
  process.on("SIGINT", () => process.exit());
  process.on("exit", () => {
    server.stop(true);
    rmSync(unix, { force: true });
  });
}
