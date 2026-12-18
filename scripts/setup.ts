import { mkdir, writeFile } from "node:fs/promises";

// Keep the first signup credential out of command arguments, stdout and HTTP URLs.
const token = process.env.SETUP_TOKEN;
if (!token || !/^[a-f0-9]{64}$/.test(token)) throw new Error("Missing or invalid SETUP_TOKEN");
const origin = "https://speakeasy.stf.lol";
const response = await fetch(origin + "/api/account/session", {
  headers: { "X-SpeakEasy-Setup": token },
  redirect: "error",
});
if (!response.ok) throw new Error(`Could not check setup (${response.status})`);
const session = (await response.json()) as { setup: boolean };
if (!session.setup) throw new Error("Setup is closed. Sign in or use a workspace invitation.");

const file = ".wrangler/SpeakEasy.webloc";
await mkdir(".wrangler", { recursive: true });
await writeFile(
  file,
  `<?xml version="1.0"?><plist version="1.0"><dict><key>URL</key><string>${origin}/#setup=${token}</string></dict></plist>`,
  { mode: 0o600 },
);
await Bun.$`open ${file}`;
