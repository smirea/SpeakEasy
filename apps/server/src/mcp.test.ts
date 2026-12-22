import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import type { Context } from "./actions.ts";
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
    async get(key: string) {
      const found = objects.get(key);
      if (!found) return null;
      return {
        body: new Blob([found.bytes.slice()]).stream(),
        size: found.bytes.byteLength,
        customMetadata: found.customMetadata,
        async text() {
          return new TextDecoder().decode(found.bytes);
        },
        async arrayBuffer() {
          return found.bytes.slice().buffer;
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
  const owner = store.addMember("owner1", "Stefan", "human");
  const space = "0123456789abcdef";
  const ctx: Context = {
    store,
    env: { APP_ENV: "development", FILES: bucket } as unknown as Context["env"],
    space,
    changed: () => {},
    progressChanged: () => {},
    personal: () => {},
    wake: () => {},
    schedule: () => {},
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
  return { store, owner, space, objects, statuses, rpc, advance: (ms: number) => (now += ms) };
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

test("read_artifact decodes text attachments as UTF-8 instead of forcing octet-stream base64", async () => {
  const { store, owner, rpc } = harness();
  const agent = store.addMember("bot", "Helper", "agent");
  store.deliveries.create(owner.id, agent.id, "secret");
  const channel = store.state(owner.id).channels[0].id;
  const call = async (name: string, args: Record<string, unknown>) => {
    const res = await rpc(agent.id, { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } });
    return JSON.parse(((await res.json()) as { result: { content: { text: string }[] } }).result.content[0].text);
  };
  const posted = await call("send_message", {
    channel,
    text: "Attached notes",
    attachments: [{ name: "notes.txt", contentType: "text/plain; charset=utf-8", base64: Buffer.from("Hello café").toString("base64") }],
  });
  const downloaded = await call("read_artifact", { fileKey: posted.files[0].key });
  expect(downloaded).toEqual({ key: posted.files[0].key, contentType: "text/plain", text: "Hello café" });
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
  expect(summaryState.trip.lists).toEqual([{ id: listId, name: "Stay", kind: "one", itemCount: 1 }]);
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
