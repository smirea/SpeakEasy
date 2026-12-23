import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import type { Context } from "./actions.ts";
import { id } from "./db.ts";
import { download, verifyDownloadToken } from "./files.ts";
import { agentClaim } from "./input.ts";
import { handleMcp } from "./mcp.ts";
import { Store } from "./store.ts";

function fakeBucket() {
  const objects = new Map<string, { bytes: Uint8Array; customMetadata?: Record<string, string> }>();
  const bucket = {
    async put(key: string, value: unknown, opts?: { customMetadata?: Record<string, string> }) {
      let bytes: Uint8Array;
      if (value instanceof Uint8Array) bytes = value;
      else if (typeof value === "string") bytes = new TextEncoder().encode(value);
      else if (value instanceof ReadableStream) bytes = new Uint8Array(await new Response(value).arrayBuffer());
      else bytes = new Uint8Array();
      objects.set(key, { bytes, customMetadata: opts?.customMetadata });
    },
    async head(key: string) {
      const found = objects.get(key);
      if (!found) return null;
      return { size: found.bytes.byteLength, customMetadata: found.customMetadata };
    },
    async get(key: string, opts?: { range?: { offset?: number; length?: number } }) {
      const found = objects.get(key);
      if (!found) return null;
      const offset = opts?.range?.offset ?? 0;
      const slice =
        opts?.range?.length !== undefined
          ? found.bytes.subarray(offset, offset + opts.range.length)
          : found.bytes.subarray(offset);
      return {
        body: new Blob([slice.slice()]).stream(),
        size: found.bytes.byteLength,
        customMetadata: found.customMetadata,
        async text() {
          return new TextDecoder().decode(slice);
        },
        async arrayBuffer() {
          return slice.slice().buffer;
        },
      };
    },
    async delete(keys: string | string[]) {
      for (const key of Array.isArray(keys) ? keys : [keys]) objects.delete(key);
    },
  };
  return { bucket: bucket as unknown as R2Bucket, objects };
}

function harness() {
  const db = new Database(":memory:");
  let now = 10_000;
  const store = new Store(
    (sql, ...args) => db.query(sql).all(...args) as never,
    () => now,
  );
  const { bucket, objects } = fakeBucket();
  const statuses = new Map<string, string>();
  const personalNotified: string[] = [];
  const owner = store.addMember("owner1", "Stefan", "human");
  const space = "0123456789abcdef";
  let invitesIssued = 0;
  const ctx: Context = {
    store,
    env: {
      APP_ENV: "development",
      FILES: bucket,
      ACCOUNTS: {
        getByName: () => ({
          async invite(targetSpace: string) {
            expect(targetSpace).toBe(space);
            return { token: `invite-token-${++invitesIssued}`, expiresAt: 5000 };
          },
          isAdmin: async () => false,
        }),
      },
    } as unknown as Context["env"],
    space,
    changed: () => {},
    progressChanged: () => {},
    personal: member => personalNotified.push(member),
    schedule: () => {},
    disconnect: () => {},
    endHuddle: () => {},
    setStatus: (agent, channel, text) => {
      if (text) statuses.set(`${agent}:${channel}`, text);
      else statuses.delete(`${agent}:${channel}`);
    },
  };
  const rpc = async (actorId: string, body: unknown, method = "POST") => {
    const req = new Request(`https://speakeasy.stf.lol/api/w/${space}/mcp`, {
      method,
      headers: method === "POST" ? { "content-type": "application/json" } : {},
      body: method === "POST" ? JSON.stringify(body) : undefined,
    });
    return handleMcp(req, { member: store.member(actorId), session: "", expires: Number.MAX_SAFE_INTEGER }, ctx);
  };
  return { store, owner, space, bucket, objects, statuses, personalNotified, rpc, advance: (ms: number) => (now += ms) };
}

test("An on-demand claim must explicitly opt out of a webhook, and a webhook needs its signing secret", () => {
  const token = "single-use-claim-token";
  const webhookUrl = "https://example.org/wake";
  const secret = "webhook-signing-secret";
  expect(agentClaim.safeParse({ token, webhookUrl: null }).success).toBe(true);
  expect(agentClaim.safeParse({ token, webhookUrl, secret }).success).toBe(true);
  expect(agentClaim.safeParse({ token }).success).toBe(false);
  expect(agentClaim.safeParse({ token, webhookUrl }).success).toBe(false);
  expect(agentClaim.safeParse({ token, webhookUrl: null, secret }).success).toBe(false);
});

test("One-time claim creates and reconnects an agent, enforces expiry and single-use, and delivers only new channel context", () => {
  const { store, owner, advance } = harness();
  const channel = store.state(owner.id).channels[0].id;

  // Expired claim fails
  store.createClaim(owner.id, "expired-digest", null, 1000);
  advance(1500);
  expect(() =>
    store.claimAgent("expired-digest", {
      name: "Late",
      tokenHash: "tok-0",
      secret: "0123456789abcdef",
      endpoint: "https://connect.t3.test/hook",
    }),
  ).toThrow();

  // Valid claim creates a connected webhook agent and cannot be reused
  store.createClaim(owner.id, "fresh-digest");
  const claimed = store.claimAgent("fresh-digest", {
    name: "Nova",
    tokenHash: "tok-1",
    secret: "secret-1-0123456789",
    endpoint: "https://connect.t3.test/hook-1",
  });
  expect(claimed.reconnected).toBe(false);
  expect(claimed.member.handle).toBe("nova");
  expect(store.state(owner.id).integrations.find(i => i.agent === claimed.member.id)?.connected).toBe(true);
  expect(() =>
    store.claimAgent("fresh-digest", {
      name: "Replay",
      tokenHash: "tok-2",
      secret: "secret-2-0123456789",
      endpoint: "https://connect.t3.test/hook-2",
    }),
  ).toThrow();

  // A mention includes at most the latest 50 messages.
  for (let i = 0; i < 55; i++) {
    store.post({
      channel,
      author: owner.id,
      origin: "human",
      clientId: `m-${i}`,
      text: i === 54 ? "@nova catch me up" : `line ${i}`,
      at: 20_000 + i,
      files: [],
      card: null,
    });
  }
  const job = store.deliveries.webhook(claimed.member.id, channel)!;
  expect(job.wake.more).toBe(true);
  expect(job.wake.messages).toHaveLength(50);
  expect(job.wake).not.toHaveProperty("stats");
  store.deliveries.finish(claimed.member.id, channel, job.wake.through, job.endpoint, null);

  // Subsequent mention computes delta since previous wake
  store.post({
    channel,
    author: owner.id,
    origin: "human",
    clientId: "m-next",
    text: "@nova quick question",
    at: 30_000,
    files: [],
    card: null,
  });
  const next = store.deliveries.webhook(claimed.member.id, channel)!;
  expect(next.wake.more).toBe(false);
  expect(next.wake.messages.map(m => m.text)).toEqual(["@nova quick question"]);

  // Reconnect rotates credentials without losing identity
  store.createClaim(owner.id, "reconnect-digest", claimed.member.id);
  const reconnected = store.claimAgent("reconnect-digest", {
    tokenHash: "tok-3",
    secret: "secret-3-0123456789",
    endpoint: "https://connect.t3.test/hook-3",
  });
  expect(reconnected.reconnected).toBe(true);
  expect(reconnected.member.id).toBe(claimed.member.id);
  expect(store.state(owner.id).integrations.find(i => i.agent === claimed.member.id)?.endpoint).toBe(
    "https://connect.t3.test/hook-3",
  );
});

test("An explicit handle survives renames and reconnects and cannot claim another member’s alias", () => {
  const { store, owner } = harness();
  const other = store.addMember("other", "Scout", "agent");
  store.updateProfile(other.id, { name: "Guide" });
  const credentials = { tokenHash: "first", secret: "secret", endpoint: null };
  store.createClaim(owner.id, "setup");
  for (const handle of ["stefan", "scout"]) {
    expect(() => store.claimAgent("setup", { ...credentials, name: "Nova", handle })).toThrow();
  }
  const { member } = store.claimAgent("setup", { ...credentials, name: "Nova", handle: "nova" });
  expect(store.updateProfile(member.id, { name: "Nova Prime" }).member.handle).toBe("nova");
  store.createClaim(owner.id, "again", member.id);
  const result = store.claimAgent("again", { ...credentials, tokenHash: "second", name: "Star" });
  expect(result.member).toMatchObject({ id: member.id, name: "Star", handle: "nova" });
});

test("Online MCP server handles Streamable HTTP lifecycle, messaging, attachments, artifacts, status and profile updates", async () => {
  const { store, owner, space, objects, statuses, rpc } = harness();
  const channel = store.state(owner.id).channels[0].id;
  store.createClaim(owner.id, "mcp-claim");
  const { member: agent } = store.claimAgent("mcp-claim", {
    name: "Atlas",
    tokenHash: "mcp-tok",
    secret: "mcp-secret-0123456789",
    endpoint: "https://connect.t3.test/hook",
  });

  // Human cannot call MCP
  await expect(rpc(owner.id, { jsonrpc: "2.0", id: 1, method: "ping" })).rejects.toThrow();

  // Streamable HTTP verbs and lifecycle
  expect((await rpc(agent.id, null, "GET")).status).toBe(405);
  expect((await rpc(agent.id, null, "DELETE")).status).toBe(204);
  expect((await rpc(agent.id, { jsonrpc: "2.0", method: "notifications/initialized" })).status).toBe(202);

  const rpcJson = async <T>(actorId: string, body: unknown) =>
    (await (await rpc(actorId, body)).json()) as { result: T };

  const init = await rpcJson<{ protocolVersion: string; serverInfo: { name: string } }>(agent.id, {
    jsonrpc: "2.0",
    id: 1,
    method: "initialize",
    params: { protocolVersion: "2025-03-26" },
  });
  expect(init.result.protocolVersion).toBe("2025-03-26");
  expect(init.result.serverInfo.name).toBe("speakeasy");

  const list = await rpcJson<{ tools: { name: string }[] }>(agent.id, { jsonrpc: "2.0", id: 2, method: "tools/list" });
  const names = list.result.tools.map(t => t.name);
  expect(names.filter(name => name.endsWith("_runtime"))).toEqual(["speakeasy_runtime"]);
  expect(names).toContain("send_message");
  expect(names).toContain("update_profile");
  expect(names).toContain("publish_artifact");

  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const res = await rpcJson<{ isError?: boolean; content: { text: string }[] }>(agent.id, {
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: { name, arguments: args },
    });
    expect(res.result.isError).toBeUndefined();
    return JSON.parse(res.result.content[0].text);
  };

  const identity = (await call("workspace_state")).identity;
  expect(identity.agent).toEqual(agent);
  expect(identity.owner).toEqual(owner);

  const question = store.post({
    channel, author: owner.id, origin: "human", text: "@atlas Compare the routes",
    files: [], card: null, at: store.now(), clientId: "compare",
  });
  await call("set_status", { channel, reply: question.seq, text: "Checking\n  trains" });
  // A different job under the same agent may still use channel-wide status.
  await call("set_status", { channel, text: "Drafting reply…" });
  expect(statuses.get(`${agent.id}:${channel}`)).toBe("Drafting reply…");

  const pngBytes = Buffer.from("89504e470d0a1a0a", "hex").toString("base64");
  const html = '<iframe title="Tokyo" referrerpolicy="origin" src="https://www.google.com/maps/embed/v1/place?key=test&amp;q=Tokyo"></iframe>';
  const sent = await call("send_message", {
    channel,
    text: "Hello from MCP!",
    card: { title: "Tokyo", html },
    attachments: [{ name: "preview.png", contentType: "image/png", base64: pngBytes }],
  });
  expect(sent.text).toBe("Hello from MCP!");
  expect(sent.files).toHaveLength(1);
  expect((await call("read_artifact", { key: sent.card.key })).content).toBe(html);
  expect(statuses.has(`${agent.id}:${channel}`)).toBe(false);
  await call("set_status", { channel, text: "" });
  expect(store.state(owner.id).progress[0]).toMatchObject({ reply: question.seq, text: "Checking trains" });
  await call("set_status", { channel, text: "Sorting mail" });
  const answer = { channel, reply: question.seq, text: "Train", clientId: `answer:${question.seq}` };
  const firstReply = await call("send_message", answer);
  expect((await call("send_message", answer)).seq).toBe(firstReply.seq);
  expect(store.state(owner.id).progress).toEqual([]);
  expect(statuses.get(`${agent.id}:${channel}`)).toBe("Sorting mail");

  // Renaming the agent keeps its picture until another upload replaces it.
  const updated = await call("update_profile", {
    name: "Nova Prime",
    avatarBase64: pngBytes,
    avatarMimeType: "image/png",
  });
  expect(updated.name).toBe("Nova Prime");
  expect(updated.handle).toBe("nova-prime");
  expect(updated.avatar).toBeTruthy();
  const firstKey = updated.avatar as string;
  expect(objects.has(`${space}/${firstKey}`)).toBe(true);

  const renamed = await call("update_profile", { name: "Nova" });
  expect(renamed.avatar).toBe(firstKey);
  const replaced = await call("update_profile", { avatarBase64: pngBytes, avatarMimeType: "image/png" });
  expect(replaced.avatar).not.toBe(firstKey);
  expect(objects.has(`${space}/${replaced.avatar}`)).toBe(true);
  expect(objects.has(`${space}/${firstKey}`)).toBe(false);

  // Publish and read versioned artifact
  const page = await call("publish_artifact", {
    channel,
    title: "Plan",
    format: "markdown",
    content: "# Plan\n\nStep 1",
  });
  const source = await call("read_artifact", { key: page.key });
  expect(source.content).toContain("Step 1");

  const revision = await call("publish_artifact", { channel, id: page.id, title: "Plan", format: "html", content: html });
  expect(revision.version).toBe(2);
  expect((await call("read_artifact", { key: revision.key })).content).toBe(html);
  expect((await call("read_artifact", { key: page.key })).content).toBe(source.content);

  // Agent can update its own wake rules via MCP
  const settings = await call("update_settings", { budget: 250, channels: { [channel]: ["human", "email"] } });
  expect(settings.budget).toBe(250);
  expect(settings.channels[channel]).toEqual(["human", "email"]);

  // Agent can read and reply inside threads via MCP while top-level answers stay top-level
  const threadFollowup = store.post({
    channel, author: owner.id, origin: "human", text: "What about bullet train times?",
    thread: firstReply.seq, files: [], card: null, at: store.now(), clientId: "thread-q",
  });
  const threadHistory = await call("channel_history", { channel, thread: firstReply.seq });
  expect(threadHistory.map((m: { seq: number }) => m.seq)).toEqual([threadFollowup.seq]);
  const threadAnswer = await call("send_message", {
    channel, thread: firstReply.seq, reply: threadFollowup.seq, text: "Every 10 minutes from Tokyo Station.",
  });
  expect(threadAnswer.thread).toBe(firstReply.seq);
  expect(firstReply.thread).toBeUndefined();
});

test("speakeasy_runtime serves role-scoped instructions on demand and rejects outdated writes", async () => {
  const { store, owner, rpc } = harness();
  const agent = store.addMember("bot", "Helper", "agent");
  store.deliveries.create(owner.id, agent.id, "secret");
  const channel = store.state(owner.id).channels[0].id;
  const invoke = async (args: unknown) => {
    const response = await rpc(agent.id, {
      jsonrpc: "2.0", method: "tools/call", id: 1, params: { name: "speakeasy_runtime", arguments: args },
    });
    return (await response.json() as { result: { isError?: boolean; content: { text: string }[] } }).result;
  };
  const coordinatorRes = JSON.parse((await invoke({})).content[0].text);
  const { version } = coordinatorRes;
  expect(coordinatorRes.update.coordinator).toBeString();
  expect(coordinatorRes.update.worker).toBeUndefined();
  expect(coordinatorRes.update.tools).toBeUndefined();

  const workerRes = JSON.parse((await invoke({ role: "worker" })).content[0].text);
  expect(workerRes.version).toBe(version);
  expect(workerRes.update.worker).toBeString();
  expect(workerRes.update.coordinator).toBeUndefined();
  expect(workerRes.update.tools).toBeUndefined();

  const toolsRes = JSON.parse((await invoke({ role: "tools" })).content[0].text);
  const list = await rpc(agent.id, { jsonrpc: "2.0", id: 2, method: "tools/list" });
  expect(toolsRes.version).toBe(version);
  expect(toolsRes.update.tools).toEqual((await list.json() as { result: { tools: unknown[] } }).result.tools);

  const call = { version, name: "send_message", arguments: { channel, text: "Current" } };
  expect((await invoke({ ...call, version: "old" })).isError).toBe(true);
  expect((await invoke({ ...call, name: "speakeasy_runtime" })).isError).toBe(true);
  expect((await invoke({ ...call, name: "unknown_tool" })).isError).toBe(true);
  expect(store.history(channel)).toHaveLength(0);
  expect((await invoke(call)).isError).toBeUndefined();
  expect(store.history(channel).map(m => [m.author, m.text])).toEqual([[agent.id, "Current"]]);
  // Omitting `arguments` on read-only tools via speakeasy_runtime succeeds
  expect((await invoke({ version, name: "workspace_state" })).isError).toBeUndefined();
});

test("read_artifact returns inline content up to 4 MB and a signed download URL plus bounded chunks for larger attachments", async () => {
  const { store, owner, space, bucket, objects, rpc, advance } = harness();
  const agent = store.addMember("bot", "Helper", "agent");
  store.deliveries.create(owner.id, agent.id, "secret");
  const channel = store.state(owner.id).channels[0].id;
  const call = async (name: string, args: Record<string, unknown>) => {
    const res = await rpc(agent.id, { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } });
    const result = ((await res.json()) as { result: { isError?: boolean; content: { text: string }[] } }).result;
    expect(result.isError).toBeUndefined();
    return JSON.parse(result.content[0].text);
  };
  const posted = await call("send_message", {
    channel,
    text: "Attached notes",
    attachments: [{ name: "notes.txt", contentType: "text/plain; charset=utf-8", base64: Buffer.from("Hello café").toString("base64") }],
  });
  const downloaded = await call("read_artifact", { fileKey: posted.files[0].key });
  expect(downloaded).toEqual({ key: posted.files[0].key, contentType: "text/plain", text: "Hello café" });

  // Files over 4 MB return a short-lived signed downloadUrl (no DO memory spike) and also support bounded inline chunks.
  const largeKey = crypto.randomUUID();
  const pdfBytes = new Uint8Array(Math.floor(5.5 * 1024 * 1024));
  pdfBytes.set(Buffer.from("%PDF-1.7\n"), 0);
  pdfBytes[pdfBytes.length - 1] = 0x25;
  objects.set(`${space}/${largeKey}`, { bytes: pdfBytes, customMetadata: { name: "guide.pdf", type: "application/pdf" } });

  const large = await call("read_artifact", { fileKey: largeKey });
  expect(large).toMatchObject({
    key: largeKey,
    name: "guide.pdf",
    contentType: "application/pdf",
    size: pdfBytes.byteLength,
  });
  expect(large.base64).toBeUndefined();
  const dlUrl = new URL(large.downloadUrl as string);
  expect(dlUrl.pathname).toBe(`/api/w/${space}/file`);
  expect(dlUrl.searchParams.get("key")).toBe(largeKey);
  const token = dlUrl.searchParams.get("dl") ?? "";
  expect(await verifyDownloadToken(store, space, largeKey, token)).toBe(true);
  expect(await verifyDownloadToken(store, space, crypto.randomUUID(), token)).toBe(false);
  expect(await verifyDownloadToken(store, "fedcba9876543210", largeKey, token)).toBe(false);
  expect(await verifyDownloadToken(store, space, largeKey, `${token.slice(0, -1)}x`)).toBe(false);

  const streamed = await download(bucket, space, largeKey, undefined, "private, no-store");
  expect(streamed.headers.get("Cache-Control")).toBe("private, no-store");
  const streamedBytes = new Uint8Array(await streamed.arrayBuffer());
  expect(streamedBytes.byteLength).toBe(pdfBytes.byteLength);
  expect(Buffer.from(streamedBytes.subarray(0, 9)).toString("utf8")).toBe("%PDF-1.7\n");
  expect(streamedBytes[streamedBytes.length - 1]).toBe(0x25);

  // Bounded chunked inline reads cover clients without direct HTTP access.
  const firstChunk = await call("read_artifact", { fileKey: largeKey, offset: 0, length: 4 * 1024 * 1024 });
  expect(firstChunk.offset).toBe(0);
  expect(firstChunk.length).toBe(4 * 1024 * 1024);
  expect(firstChunk.nextOffset).toBe(4 * 1024 * 1024);
  expect(Buffer.from(firstChunk.base64, "base64").subarray(0, 9).toString("utf8")).toBe("%PDF-1.7\n");

  const secondChunk = await call("read_artifact", { fileKey: largeKey, offset: firstChunk.nextOffset });
  expect(secondChunk.length).toBe(pdfBytes.byteLength - 4 * 1024 * 1024);
  expect(secondChunk.nextOffset).toBeNull();
  const tail = Buffer.from(secondChunk.base64, "base64");
  expect(tail[tail.length - 1]).toBe(0x25);

  // Signed download links expire after their TTL.
  advance(11 * 60_000);
  expect(await verifyDownloadToken(store, space, largeKey, token)).toBe(false);
});

test("An agent voting through MCP update_lists records and clears votes as its owner", async () => {
  const { store, owner, rpc } = harness();
  store.setSetting("trip", "1");
  const agent = store.addMember("bot", "Helper", "agent");
  store.deliveries.create(owner.id, agent.id, "secret");
  const rpcJson = async <T>(body: unknown) =>
    (await (await rpc(agent.id, body)).json()) as { result: T };
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const res = await rpcJson<{ isError?: boolean; content: { text: string }[] }>({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name, arguments: args },
    });
    expect(res.result.isError).toBeUndefined();
    return JSON.parse(res.result.content[0].text);
  };

  const tools = (await rpcJson<{ tools: { name: string; inputSchema: { properties: { ops: { items: { properties: { op: { enum: string[] } } } } } } }[] }>({
    jsonrpc: "2.0",
    id: 0,
    method: "tools/list",
  })).result.tools;
  expect(tools.find(tool => tool.name === "update_lists")?.inputSchema.properties.ops.items.properties.op.enum).toContain("vote");

  const created = await call("update_lists", { ops: [{ op: "add-list", name: "Stay", kind: "one" }] });
  expect(created.lists).toBeUndefined();
  const listId = created.results[0].list as string;
  const voted = await call("update_lists", {
    includeLists: true,
    ops: [{ op: "vote", level: "must", add: { list: listId, name: "Casa Roma" } }],
  });
  const item = voted.lists[0].items[0];
  expect(item).toMatchObject({ name: "Casa Roma", author: owner.id, votes: { [owner.id]: "must" } });
  expect(item.votes[agent.id]).toBeUndefined();

  // Default workspace_state returns compact list summaries; include:["lists"] or list:<id> returns items.
  const summaryState = await call("workspace_state");
  expect(summaryState.trip.lists).toEqual([{ id: listId, name: "Stay", kind: "one", type: "activity", itemCount: 1 }]);
  const fullListState = await call("workspace_state", { list: listId });
  expect(fullListState.channels).toBeUndefined();
  expect(fullListState.trip.lists[0].items[0]).toMatchObject({ id: item.id, votes: { [owner.id]: "must" } });

  const updated = await call("update_lists", {
    ops: [{ op: "vote", item: item.id, level: "want" }],
  });
  expect(updated.lists).toBeUndefined();
  expect((await call("workspace_state", { include: ["lists"] })).trip.lists[0].items[0].votes).toEqual({ [owner.id]: "want" });

  await call("update_lists", {
    ops: [{ op: "vote", item: item.id, level: null }],
  });
  expect((await call("workspace_state", { include: ["lists"] })).trip.lists[0].items[0].votes).toEqual({});
});

test("MCP hides list and voting tools and instructions while trip planning is off and updates release version when toggled", async () => {
  const { store, owner, rpc } = harness();
  const agent = store.addMember("bot", "Helper", "agent");
  store.deliveries.create(owner.id, agent.id, "secret");
  const rpcJson = async <T>(body: unknown) =>
    (await (await rpc(agent.id, body)).json()) as { result: T };
  const inspect = async () => {
    const init = (await rpcJson<{ serverInfo: { version: string }; instructions: string }>({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: { protocolVersion: "2025-03-26" },
    })).result;
    const tools = (await rpcJson<{ tools: { name: string; description: string; inputSchema: unknown }[] }>({
      jsonrpc: "2.0",
      id: 2,
      method: "tools/list",
    })).result.tools;
    const runtimeCall = (await rpcJson<{ isError?: boolean; content: { text: string }[] }>({
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: { name: "speakeasy_runtime", arguments: { role: "all" } },
    })).result;
    const runtime = JSON.parse(runtimeCall.content[0].text) as {
      version: string;
      update: { coordinator: string; worker: string; tools: { name: string }[] };
    };
    return { init, tools, runtime };
  };

  // Feature off: no update_lists tool and no list/voting instructions anywhere in MCP context.
  const off = await inspect();
  expect(off.init.serverInfo.version).toBe(off.runtime.version);
  expect(off.tools.map(t => t.name)).not.toContain("update_lists");
  expect(off.runtime.update.tools.map(t => t.name)).not.toContain("update_lists");
  const offContext = JSON.stringify([off.init.instructions, off.tools, off.runtime.update.coordinator, off.runtime.update.worker]);
  expect(offContext).not.toMatch(/\b(vote|votes|voting|trip|shortlist|update_lists)\b|speakeasy-vote|speakeasy-item|Lists view|shared lists/i);

  const deniedRuntime = (await rpcJson<{ isError?: boolean; content: { text: string }[] }>({
    jsonrpc: "2.0",
    id: 4,
    method: "tools/call",
    params: {
      name: "speakeasy_runtime",
      arguments: { version: off.runtime.version, name: "update_lists", arguments: { ops: [{ op: "add-list", name: "Stay", kind: "one" }] } },
    },
  })).result;
  expect(deniedRuntime.isError).toBe(true);

  const deniedDirect = (await rpcJson<{ isError?: boolean; content: { text: string }[] }>({
    jsonrpc: "2.0",
    id: 5,
    method: "tools/call",
    params: { name: "update_lists", arguments: { ops: [{ op: "add-list", name: "Stay", kind: "one" }] } },
  })).result;
  expect(deniedDirect.isError).toBe(true);

  // Feature on: release version changes, update_lists and list/voting guidance appear.
  store.setSetting("trip", "1");
  const on = await inspect();
  expect(on.runtime.version).not.toBe(off.runtime.version);
  expect(on.init.serverInfo.version).toBe(on.runtime.version);
  expect(on.tools.map(t => t.name)).toContain("update_lists");
  expect(on.runtime.update.tools.map(t => t.name)).toContain("update_lists");
  expect(on.runtime.update.coordinator).toContain("update_lists");
  expect(on.runtime.update.worker).toContain("<speakeasy-vote");

  // Feature off again: reverts to the clean release version and hides list/voting context.
  store.setSetting("trip", null);
  const offAgain = await inspect();
  expect(offAgain.runtime.version).toBe(off.runtime.version);
  expect(offAgain.tools.map(t => t.name)).not.toContain("update_lists");
});

test("Editing a message in place replaces or removes its inline card and attachments, cleans up R2, and skips edit wakes when text is unchanged", async () => {
  const { store, owner, space, objects, rpc } = harness();
  const channel = store.state(owner.id).channels[0].id;
  const agent = store.addMember("bot1", "Clanker", "agent");
  const peer = store.addMember("bot2", "Scout", "agent");
  store.deliveries.create(owner.id, agent.id, "secret-1", "https://example.org/hook-1");
  store.deliveries.create(owner.id, peer.id, "secret-2", "https://example.org/hook-2");

  const rawCall = async (name: string, args: Record<string, unknown>) => {
    const res = await rpc(agent.id, { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } });
    return ((await res.json()) as { result: { isError?: boolean; content: { text: string }[] } }).result;
  };
  const call = async (name: string, args: Record<string, unknown>) => {
    const res = await rawCall(name, args);
    expect(res.isError).toBeUndefined();
    return JSON.parse(res.content[0].text);
  };

  const png = Buffer.from("89504e470d0a1a0a0000000d49484452", "hex").toString("base64");
  const sent = await call("send_message", {
    channel,
    text: "Initial strip @scout",
    card: { title: "Prices v1", html: "<p>v1</p>" },
    attachments: [{ name: "old.png", contentType: "image/png", base64: png }],
  });
  const firstWake = store.deliveries.webhook(peer.id, channel)!;
  store.deliveries.finish(peer.id, channel, firstWake.wake.through, firstWake.endpoint, null);

  // Replace inline card in place without touching text: old card deleted from R2, no edit wake to @scout.
  const oldCardKey = sent.card.key as string;
  const oldFileKey = sent.files[0].key as string;
  const refreshed = await call("edit_message", {
    seq: sent.seq,
    card: { title: "Prices v2 (all-in)", html: "<p>v2</p>", height: 320 },
  });
  expect(refreshed.text).toBe("Initial strip @scout");
  expect(refreshed.edited).toBeNumber();
  expect(refreshed.card).toMatchObject({ title: "Prices v2 (all-in)", height: 320 });
  expect(refreshed.card.key).not.toBe(oldCardKey);
  expect(objects.has(`pages/${oldCardKey}`)).toBe(false);
  expect(objects.has(`pages/${refreshed.card.key}`)).toBe(true);
  expect((await call("read_artifact", { key: refreshed.card.key })).content).toBe("<p>v2</p>");
  expect(store.deliveries.webhook(peer.id, channel)).toBeNull();

  // Swap attachments and remove card in place; obsolete card and file are removed from R2.
  const swapped = await call("edit_message", {
    seq: sent.seq,
    card: null,
    removeFiles: [oldFileKey],
    attachments: [{ name: "new.png", contentType: "image/png", base64: png }],
  });
  expect(swapped.card).toBeNull();
  expect(objects.has(`pages/${refreshed.card.key}`)).toBe(false);
  expect(objects.has(`${space}/${oldFileKey}`)).toBe(false);
  expect(swapped.files).toHaveLength(1);
  expect(swapped.files[0].name).toBe("new.png");
  expect(objects.has(`${space}/${swapped.files[0].key}`)).toBe(true);

  // Removing the last remaining content (empty text + removing last file) is rejected without deleting R2 data.
  const emptyFail = await rawCall("edit_message", {
    seq: sent.seq,
    text: "",
    removeFiles: [swapped.files[0].key],
  });
  expect(emptyFail.isError).toBe(true);
  expect(objects.has(`${space}/${swapped.files[0].key}`)).toBe(true);
});

test("Agents have full UI parity and owner-behalf actions while enforcing ownership and member permission boundaries", async () => {
  const { store, owner, personalNotified, rpc } = harness();
  const otherHuman = store.addMember(id(), "Alex", "human");
  const agent = store.addMember(id(), "Clanker", "agent");
  const sibling = store.addMember(id(), "Helper", "agent");
  const foreignAgent = store.addMember(id(), "OtherBot", "agent");
  store.deliveries.create(owner.id, agent.id, "secret-1", "https://example.org/hook-1");
  store.deliveries.create(owner.id, sibling.id, "secret-2", "https://example.org/hook-2");
  store.deliveries.create(otherHuman.id, foreignAgent.id, "secret-3", "https://example.org/hook-3");

  const rawCall = async (name: string, args: Record<string, unknown> = {}) => {
    const res = await rpc(agent.id, { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } });
    return ((await res.json()) as { result: { isError?: boolean; content: { text: string }[] } }).result;
  };
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const res = await rawCall(name, args);
    expect(res.isError).toBeUndefined();
    return JSON.parse(res.content[0].text);
  };

  // Channel creation, custom emoji upload (with signature check), and reactions (self & asOwner)
  const created = await call("manage_workspace", { action: "create-channel", name: "travel", description: "Trip plans" });
  expect(created.name).toBe("travel");
  const png = Buffer.from("89504e470d0a1a0a0000000d49484452", "hex").toString("base64");
  const badEmoji = await rawCall("manage_workspace", {
    action: "add-emoji",
    name: "fake",
    base64: Buffer.from("not-a-png").toString("base64"),
    contentType: "image/png",
  });
  expect(badEmoji.isError).toBe(true);
  const emoji = await call("manage_workspace", {
    action: "add-emoji",
    name: "party_parrot",
    base64: png,
    contentType: "image/png",
  });
  expect(emoji.name).toBe("party_parrot");

  const ownerMsg = store.post({
    channel: created.id, author: owner.id, origin: "human", text: "Original typo",
    files: [], card: null, at: store.now(), clientId: "h1",
  });
  const otherMsg = store.post({
    channel: created.id, author: otherHuman.id, origin: "human", text: "Alex note",
    files: [], card: null, at: store.now(), clientId: "h2",
  });
  const foreignReply = store.post({
    channel: created.id, author: foreignAgent.id, origin: "agent", text: "Bot reply to owner",
    reply: ownerMsg.seq, files: [], card: null, at: store.now(), clientId: "b1",
  });

  // React as agent and as owner
  const reacted = await call("react", { seq: otherMsg.seq, emoji: ":party_parrot:", asOwner: true });
  expect(reacted.reactions[":party_parrot:"]).toEqual([owner.id]);

  // Edit & delete as owner obey ownership boundaries (and disallow cards on human messages)
  expect((await rawCall("edit_message", { seq: ownerMsg.seq, card: { title: "No", html: "<p>x</p>" }, asOwner: true })).isError).toBe(true);
  expect((await rawCall("edit_message", { seq: otherMsg.seq, text: "Hijack", asOwner: true })).isError).toBe(true);
  const editedOwner = await call("edit_message", { seq: ownerMsg.seq, text: "Fixed text", asOwner: true });
  expect(editedOwner).toMatchObject({ text: "Fixed text", editor: agent.id });
  // Editing ownerMsg already deleted foreignReply (as an obsolete answer); post a fresh reply to test asOwner delete.
  expect(store.message(foreignReply.seq).deleted).toBe(true);
  const foreignReply2 = store.post({
    channel: created.id, author: foreignAgent.id, origin: "agent", text: "Second reply",
    reply: ownerMsg.seq, files: [], card: null, at: store.now(), clientId: "b2",
  });
  expect((await rawCall("delete_message", { seq: otherMsg.seq, asOwner: true })).isError).toBe(true);
  expect((await call("delete_message", { seq: foreignReply2.seq, asOwner: true })).deleted).toBe(true);
  expect((await call("delete_message", { seq: ownerMsg.seq, asOwner: true })).deleted).toBe(true);

  // Open DM (via manage_workspace and legacy open_dm alias); a participant cannot lift its own loop stop, but another agent can on owner's behalf
  const dm = await call("manage_workspace", { action: "open-dm", agent: sibling.id });
  expect((await call("open_dm", { agent: sibling.id })).channel).toBe(dm.channel);
  store.sql("UPDATE channels SET streak=8 WHERE id=?", dm.channel);
  expect(store.channel(dm.channel, owner.id).stopped).toBe(true);
  expect((await rawCall("manage_workspace", { action: "continue-dm", channel: dm.channel })).isError).toBe(true);
  const otherDm = store.direct(sibling, foreignAgent.id);
  store.sql("UPDATE channels SET streak=8 WHERE id=?", otherDm);
  expect(store.channel(otherDm, owner.id).stopped).toBe(true);
  await call("manage_workspace", { action: "continue-dm", channel: otherDm });
  expect(store.channel(otherDm, owner.id).stopped).toBe(false);

  // Mark channel read on owner's behalf
  await call("manage_workspace", { action: "mark-read", channel: created.id, asOwner: true });
  expect(store.channel(created.id, owner.id).unread).toBe(0);

  // Owner preferences (including merging & clearing channel overrides) and workspace_state reads
  const prefs1 = await call("manage_workspace", {
    action: "update-preferences",
    preferences: { currency: "eur", distance: "KM", temperature: "c", channelNotify: { [created.id]: { level: "never" } } },
  });
  expect(prefs1).toMatchObject({ currency: "EUR", distance: "km", temperature: "C", channelNotify: { [created.id]: { level: "never" } } });
  const prefs2 = await call("manage_workspace", {
    action: "update-preferences",
    preferences: { channelNotify: { [created.id]: null } },
  });
  expect(prefs2.channelNotify).toEqual({});
  const stateWithPrefs = await call("workspace_state", { include: ["preferences", "features"] });
  expect(stateWithPrefs.preferences.currency).toBe("EUR");
  expect(stateWithPrefs.preferences.distance).toBe("km");
  expect(stateWithPrefs.preferences.temperature).toBe("C");
  expect(stateWithPrefs.features).toEqual({ trip: false });

  // Cached FX rates and link previews via MCP
  store.setSetting("rates", JSON.stringify({ base: "EUR", rates: { EUR: 1, USD: 1.1 }, at: store.now() }));
  const stateWithRates = await call("workspace_state", { include: ["rates"] });
  expect(stateWithRates.rates.rates.USD).toBe(1.1);
  store.savePreview("https://example.org/hotel", { title: "Hotel Roma", site: "Example", description: "Nice stay" });
  const previewRes = await call("read_artifact", { previewUrl: "https://example.org/hotel" });
  expect(previewRes.preview).toMatchObject({ title: "Hotel Roma" });

  // Toggling features via manage_workspace unlocks update_lists and bumps version; list seen updates owner
  const toggled = await call("manage_workspace", { action: "set-features", features: { trip: true } });
  expect(toggled.features).toEqual({ trip: true });
  expect(toggled.version).toBeString();
  personalNotified.length = 0;
  await call("update_lists", { ops: [{ op: "seen" }] });
  expect(personalNotified).toContain(owner.id);

  // Agent management: configure/pause owned sibling + clear webhook; block pausing or editing another person's agent
  const siblingUpdated = await call("update_settings", { agent: sibling.id, budget: 333, endpoint: null, paused: true });
  expect(siblingUpdated).toMatchObject({ budget: 333, paused: true, connected: false });
  expect(siblingUpdated.endpoint).toBeUndefined();
  expect((await rawCall("update_settings", { agent: foreignAgent.id, paused: true })).isError).toBe(true);
  expect((await rawCall("update_settings", { agent: foreignAgent.id, paused: false })).isError).toBe(true);
  expect((await rawCall("update_settings", { agent: foreignAgent.id, budget: 1 })).isError).toBe(true);

  // Profile avatar update for owned sibling only (no renaming, no unowned agents)
  const siblingProfile = await call("update_profile", { member: sibling.id, avatarBase64: png, avatarMimeType: "image/png" });
  expect(siblingProfile.avatar).toBeTruthy();
  expect((await rawCall("update_profile", { member: sibling.id, name: "Renamed", avatarBase64: png, avatarMimeType: "image/png" })).isError).toBe(true);
  expect((await rawCall("update_profile", { member: foreignAgent.id, avatarBase64: png, avatarMimeType: "image/png" })).isError).toBe(true);

  // Invites & agent setup tokens (new & owned reconnect; rejects unowned reconnect)
  const invite = await call("manage_workspace", { action: "create-invite" });
  expect(invite).toMatchObject({ token: "invite-token-1", url: "https://speakeasy.stf.lol/#invite=invite-token-1", expiresAt: 5000 });
  const setupNew = await call("manage_workspace", { action: "create-agent-setup" });
  expect(setupNew.claimUrl).toContain("/agent-claim");
  const setupReconnect = await call("manage_workspace", { action: "create-agent-setup", agent: sibling.id });
  expect(setupReconnect.agent).toBe(sibling.id);
  expect((await rawCall("manage_workspace", { action: "create-agent-setup", agent: foreignAgent.id })).isError).toBe(true);
});
