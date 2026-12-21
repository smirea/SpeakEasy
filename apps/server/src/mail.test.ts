import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { maxText } from "@repo/shared";
import type { Context } from "./actions.ts";
import { mailTarget, receiveMail } from "./mail.ts";
import { Store } from "./store.ts";

test("Forwarded mail keeps all ten attachments including empty files and the full body exactly once", async () => {
  const db = new Database(":memory:");
  const store = new Store(
    (sql, ...args) => db.query(sql).all(...args) as never,
    () => 1000,
  );
  const sender = "kim@example.org";
  const author = store.addMember("kim", "Kim", "human", sender);
  const channel = store.state(author.id).channels[0].id;
  const saved = new Map<string, string>();
  const ctx = {
    store,
    space: "workspace",
    changed() {},
    env: {
      FILES: {
        async put(key: string, body: ReadableStream | null) {
          saved.set(key, await new Response(body).text());
        },
      },
    },
  } as unknown as Context;
  const form = new FormData();
  const body = "x".repeat(maxText + 1);
  const mail = {
    sender,
    recipient: "chat+general@stf.lol",
    id: "a".repeat(64),
    subject: "Trip",
    html: `<img src="https://example.org/pixel"><p>${body}</p>`,
  };
  for (let i = 0; i < 10; i++) form.append("file", new File(["x".repeat(i)], i + ".txt"));
  form.set("email", JSON.stringify({ ...mail, sender: "unknown@example.org" }));
  await expect(receiveMail(form, ctx, author.id, "general")).rejects.toThrow();
  expect(saved.size).toBe(0);
  form.set("email", JSON.stringify(mail));
  await receiveMail(form, ctx, author.id, "general");
  await receiveMail(form, ctx, author.id, "general");
  const history = store.history(channel);
  expect(history).toHaveLength(1);
  const [message] = history;
  expect(message).toMatchObject({ author: author.id, sender, origin: "email" });
  expect(message.text.length).toBeLessThanOrEqual(maxText);
  expect(message.files).toHaveLength(11);
  const files = Object.fromEntries(message.files.map(file => [file.name, saved.get(ctx.space + "/" + file.key)]));
  expect(files["0.txt"]).toBe("");
  expect(files["9.txt"]).toBe("x".repeat(9));
  expect(files["email.txt"]).toBe("Trip\n\n" + body);
});

const spaces = ["home", "work", "work-2"].map((slug, i) => ({ id: String(i), name: slug, slug }));

test("A short address selects only a workspace where the sender can post to that channel", async () => {
  const hasChannel = async (space: string, name: string) => space === spaces[1].id && name === "team-news";
  expect(await mailTarget("chat+team-news@stf.lol", spaces, hasChannel)).toEqual({ space: spaces[1].id, name: "team-news" });
  await expect(mailTarget("chat+home+team-news@stf.lol", spaces, hasChannel)).rejects.toThrow();
  await expect(mailTarget("chat+work+team-news@stf.lol", spaces.slice(0, 1), hasChannel)).rejects.toThrow();
});

test("Ambiguous mail offers only matching workspace addresses and each selects its own destination", async () => {
  const hasChannel = async (space: string) => space !== spaces[0].id;
  const result = await mailTarget("speakeasy+general@stf.lol", spaces, hasChannel).catch((error: Error) => error);
  if (!(result instanceof Error)) throw new Error("Ambiguous mail was routed");
  const choices = result.message.match(/speakeasy\+[^@]+@stf\.lol/g) ?? [];
  expect(choices.sort()).toEqual(["speakeasy+work+general@stf.lol", "speakeasy+work-2+general@stf.lol"]);
  for (const address of choices) {
    const target = await mailTarget(address, spaces, hasChannel);
    expect(target.space).toBe(spaces.find(space => space.slug === address.split("+")[1])!.id);
  }
});

test("An unavailable workspace cannot turn an ambiguous address into a unique match", async () => {
  await expect(mailTarget("chat+general@stf.lol", spaces, async space => {
    if (space === spaces[1].id) throw new Error("Unavailable");
    return space === spaces[0].id;
  })).rejects.toThrow();
});

test("HTML-only forwarded mail decodes HTML entities and separates block elements cleanly", async () => {
  const db = new Database(":memory:");
  const store = new Store((sql, ...args) => db.query(sql).all(...args) as never, () => 1000);
  const sender = "kim@example.org";
  const author = store.addMember("kim", "Kim", "human", sender);
  const channel = store.state(author.id).channels[0].id;
  const ctx = {
    store,
    space: "workspace",
    changed() {},
    env: { FILES: { async put() {}, async delete() {} } },
  } as unknown as Context;
  const form = new FormData();
  form.set("email", JSON.stringify({
    sender,
    recipient: "speakeasy+general@stf.lol",
    id: "b".repeat(64),
    subject: "Notes",
    html: "<!--[if mso]>hidden<![endif]--><div>Tom &amp; Jerry&#39;s &quot;plan&quot;</div><div>Line 2 &amp;nbsp; literal</div>",
  }));
  await receiveMail(form, ctx, author.id, "general");
  expect(store.history(channel)[0].text).toBe('Notes\n\nTom & Jerry\'s "plan"\nLine 2 &nbsp; literal');
  db.close();
});
