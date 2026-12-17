import { basename } from "node:path";
import { parseArgs } from "node:util";
import { directory } from "./session.ts";

const help = `Append one action to the chat command in your briefing. Use - to read text from stdin.
reply TEXT [--reply SEQ] [--file PATH ...] [--html PATH --title TITLE --height PX]
silent                         suppress the automatic reply
post CHANNEL TEXT [same flags] send an independent message
edit SEQ TEXT | delete SEQ | react SEQ EMOJI
state                          members, channels, emoji and pages
history [BEFORE] [--channel ID]
dm AGENT_ID                    get the public DM channel ID for post
file KEY                       write file bytes to stdout
artifact TITLE FILE [--id ID] [--channel ID]   .html or Markdown
versions ID | content KEY      list versions or print page source`;

async function main() {
  const [identity, channel, through, action, ...args] = Bun.argv.slice(2);
  if (!action || action === "help" || action === "--help") return console.log(help);
  if (!/^[a-f0-9]{24}$/.test(identity)) throw new Error("Use the command in your briefing.");
  const { positionals, values } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      channel: { type: "string" },
      reply: { type: "string" },
      file: { type: "string", multiple: true },
      html: { type: "string" },
      title: { type: "string" },
      height: { type: "string" },
      id: { type: "string" },
    },
  });
  const [a, b] = positionals;
  const read = async (value: string) => (value === "-" ? Bun.stdin.text() : value);
  let data: Record<string, unknown>;
  switch (action) {
    case "state":
    case "silent":
      data = {};
      break;
    case "history":
      data = { channel: values.channel ?? channel, before: a };
      break;
    case "file":
    case "content":
      data = { key: a };
      break;
    case "versions":
      data = { id: a };
      break;
    case "dm":
      data = { agent: a };
      break;
    case "react":
      data = { seq: Number(a), emoji: b };
      break;
    case "edit":
      data = { seq: Number(a), text: await read(b) };
      break;
    case "delete":
      data = { seq: Number(a) };
      break;
    case "artifact":
      data = {
        channel: values.channel ?? channel,
        id: values.id,
        title: a,
        format: /\.html?$/i.test(b) ? "html" : "markdown",
        content: await Bun.file(b).text(),
      };
      break;
    case "reply":
    case "post":
      data = {
        channel: action === "reply" ? channel : a,
        text: await read(action === "reply" ? a : b),
        reply: values.reply ? Number(values.reply) : undefined,
        card: values.html
          ? {
              title: values.title ?? basename(values.html),
              html: await Bun.file(values.html).text(),
              height: values.height ? Number(values.height) : undefined,
            }
          : undefined,
      };
      break;
    default:
      throw new Error(help);
  }
  const body = new FormData();
  body.set("data", JSON.stringify(data));
  for (const path of values.file ?? []) body.append("file", Bun.file(path), basename(path));
  const res = await fetch(`http://localhost/${action}`, {
    unix: directory(identity) + "/chat.sock",
    headers: { channel, through },
    method: "POST",
    body,
  });
  if (!res.ok) throw new Error(await res.text());
  await Bun.write(Bun.stdout, res);
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
