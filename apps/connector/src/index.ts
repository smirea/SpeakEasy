import { hostname } from "node:os";
import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";
import { parseArgs } from "node:util";
import { channelName, maxText, type State, type Wake } from "@repo/shared";
import { queue, Workspace } from "./api.ts";
import { Mcp } from "./mcp.ts";
import { directory, identity, replyId, Sessions } from "./session.ts";
import { T3 } from "./t3.ts";
import { tools } from "./tools.ts";
import { authority, briefing, chunks } from "./turn.ts";

const help = `bun run connect WORKSPACE_URL [--project PATH_OR_ID] [--allow humans|@alice,@bob]
  [--instructions FILE] [--machine NAME] [--token-file FILE]
  [--mcp LOCAL_MCP_URL --mcp-token-file FILE]

Use the agent's /api/w/... URL. Paste its token at the hidden prompt or pipe it on stdin.
The project defaults to the working directory. If outside a registered T3 project,
pass --project with its path or T3 ID. Only the owner can direct the agent by default.`;

async function token(path?: string) {
  if (path) return (await Bun.file(path).text()).trim();
  if (!process.stdin.isTTY) return (await Bun.stdin.text()).trim();
  const terminal = createInterface({
    input: process.stdin,
    terminal: true,
    output: new Writable({
      write(_data, _enc, done) {
        done();
      },
    }),
  });
  process.stderr.write("Agent token (hidden): ");
  try {
    return (await terminal.question("")).trim();
  } finally {
    terminal.close();
    process.stderr.write("\n");
  }
}

function endpoint(value: string, mcp = false) {
  const url = URL.parse(value);
  const local = url && ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname);
  if (
    !url ||
    url.search ||
    url.hash ||
    url.username ||
    url.password ||
    !(url.protocol === "https:" || (local && url.protocol === "http:")) ||
    !(mcp ? local && url.pathname === "/mcp" : /^\/api\/w\/[a-f0-9]{16}\/?$/.test(url.pathname))
  ) {
    throw new Error(
      mcp ? "Use the local T3 /mcp URL." : "Use an HTTPS or loopback workspace URL ending in /api/w/<16 hex digits>.",
    );
  }
  return url.href.replace(/\/$/, "");
}

async function main() {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      help: { type: "boolean", short: "h" },
      project: { type: "string", default: "." },
      machine: { type: "string", default: hostname() },
      allow: { type: "string" },
      instructions: { type: "string" },
      "token-file": { type: "string" },
      mcp: { type: "string" },
      "mcp-token-file": { type: "string" },
    },
  });
  if (values.help) return console.log(help);
  if (positionals.length !== 1) throw new Error(help);
  const base = endpoint(positionals[0]);
  if (!values.machine.trim() || !values.project.trim()) throw new Error("Supply a machine and project.");
  const instructions = values.instructions ? await Bun.file(values.instructions).text() : "";
  if (instructions.length > 16000) throw new Error("Keep owner instructions under 16,000 characters.");
  let mcp: Mcp | undefined;
  if (values.mcp || values["mcp-token-file"]) {
    const file = values["mcp-token-file"];
    if (!values.mcp || !file) throw new Error("Supply --mcp and --mcp-token-file together.");
    const grant = await token(file);
    if (!/^[!-~]+$/.test(grant)) throw new Error("Supply one MCP client token.");
    mcp = new Mcp(endpoint(values.mcp, true), grant);
  }
  const t3 = new T3(values.project, mcp);
  await t3.list();
  const bearer = await token(values["token-file"]);
  if (!/^[!-~]+$/.test(bearer)) throw new Error("Supply one agent token.");
  const api = new Workspace(base, bearer);
  const state = await api.json<State>("/state");
  const agent = state.members.find(m => m.id === state.me && m.kind === "agent");
  const integration = state.integrations.find(i => i.agent === state.me);
  if (!agent || integration?.transport !== "socket") throw new Error("This account needs a socket integration.");
  const authorized = authority(state.members, integration.owner, values.allow);
  const id = identity(base + "/" + state.me);
  const dir = directory(id);
  const sessions = new Sessions(dir);
  tools(dir, sessions, api);

  const status = api.listen(
    values.machine,
    queue(async channel => {
      const wake = await api.json<Wake | undefined>("/wake?channel=" + encodeURIComponent(channel));
      if (!wake) {
        status(channel, "");
        return;
      }
      if (wake.me !== state.me || wake.channel.id !== channel) throw new Error("Mismatched wake identity.");
      const { through } = wake;
      const badge = identity(id + "/" + channel).slice(0, 12);
      const room = wake.channel.dm ? channelName(wake.channel, wake.members) : "#" + wake.channel.name;
      const title = `Chat @${agent.handle} ${room.replace(/[\r\n\u2028\u2029]/g, " ")} [${badge}]`;
      const turn = sessions.begin(channel, title, through);
      const marker = `[Chat ${badge} through ${through}]`;
      const command = `bun '${import.meta.dir.replaceAll("'", "'\\''")}/chat.ts' ${id} ${channel} ${through}`;
      const prompt = briefing(wake, marker, command, authorized, instructions);
      const owner = wake.members.find(m => m.id === integration.owner);
      const notice = async (kind: string, text: string) => {
        await api.json("/messages", {
          channel,
          text: owner ? "@" + owner.handle + " " + text : text,
          clientId: replyId(channel, through) + "-" + kind,
        });
      };
      try {
        const answer = await t3.run(sessions, turn, marker, prompt, async (text, input) => {
          status(channel, text);
          if (input && !turn.notified) {
            await notice("input", "Please check T3 Code. I need your input there.");
            sessions.notified(turn);
            turn.notified = 1;
          }
        });
        if (answer === null) {
          await notice("answered", "T3 Code took this batch as a question answer. Please check the thread there.");
        } else if (!sessions.get(channel)!.handled) {
          const parts = chunks(answer, maxText);
          for (const [part, text] of parts.entries()) {
            await api.json("/messages", { channel, text, clientId: replyId(channel, through, part) });
          }
          sessions.handled(channel, through);
        }
        await api.json("/ack", { channel, through });
        status(channel, "");
        return through;
      } catch (error) {
        status(channel, "Delivery interrupted. Retrying…");
        throw error;
      }
    }),
  );
  console.log(`Listening for @${agent.handle} on ${values.machine}${integration.paused ? " (paused)" : ""}.`);
}

main().catch(error => {
  console.error(error.code === "SQLITE_BUSY" ? "This agent already has a running connector." : error.message);
  process.exitCode = 1;
});
