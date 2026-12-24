import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { maxPage, maxText } from "@repo/shared";
import type { Context } from "./actions.ts";
import { confirmGmailForwarding, gmailConfirmUrl, mailTarget, receiveMail } from "./mail.ts";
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
  expect(message.html).toBeString();
  expect(saved.get("pages/" + message.html)).toBe(mail.html);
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

test("Mail addressed to a workspace's former slug still routes to it while a current slug takes precedence", async () => {
  const aliased = [
    { id: "a", name: "Italy Trip", slug: "italy-trip", aliases: ["summer-plans", "trip"] },
    { id: "b", name: "Trip", slug: "trip" },
  ];
  const hasChannel = async () => true;
  expect(await mailTarget("speakeasy+summer-plans+flights@stf.lol", aliased, hasChannel)).toEqual({ space: "a", name: "flights" });
  expect(await mailTarget("speakeasy+trip+flights@stf.lol", aliased, hasChannel)).toEqual({ space: "b", name: "flights" });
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

test("Auto-forwarded mail authorizes via the member account while displaying the original sender", async () => {
  const db = new Database(":memory:");
  const store = new Store((sql, ...args) => db.query(sql).all(...args) as never, () => 1000);
  const memberEmail = "kim@gmail.com";
  const author = store.addMember("kim", "Kim", "human", memberEmail);
  const channel = store.state(author.id).channels[0].id;
  const ctx = {
    store,
    space: "workspace",
    changed() {},
    env: { FILES: { async put() {}, async delete() {} } },
  } as unknown as Context;
  const form = new FormData();
  form.set("email", JSON.stringify({
    sender: memberEmail,
    from: "Alice <alice@vendor.example>",
    recipient: "speakeasy+general@stf.lol",
    id: "c".repeat(64),
    subject: "Invoice #42",
    text: "Attached is your receipt.",
  }));
  await receiveMail(form, ctx, author.id, "general");
  const [message] = store.history(channel);
  expect(message).toMatchObject({
    author: author.id,
    origin: "email",
    sender: "Alice <alice@vendor.example>",
    text: "Invoice #42\n\nAttached is your receipt.",
  });
  db.close();
});

test("Gmail forwarding confirmation submits the Google confirmation form and notes auto-approval", async () => {
  const db = new Database(":memory:");
  const store = new Store((sql, ...args) => db.query(sql).all(...args) as never, () => 1000);
  const memberEmail = "kim@gmail.com";
  const author = store.addMember("kim", "Kim", "human", memberEmail);
  const channel = store.state(author.id).channels[0].id;
  const ctx = {
    store,
    space: "workspace",
    changed() {},
    env: { FILES: { async put() {}, async delete() {} } },
  } as unknown as Context;
  const calls: Array<{ url: string; method: string; body: string; cookie: string | null }> = [];
  const fetcher = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    const headers = new Headers(init?.headers);
    calls.push({ url, method, body: String(init?.body ?? ""), cookie: headers.get("cookie") });
    if (method === "GET") {
      return new Response(
        '<form method="POST" action="/mail/vf-abc123?ok=1"><input type="hidden" name="token" value="xyz"><input type="submit" name="confirm" value="Confirm"></form>',
        { status: 200, headers: { "set-cookie": "GMAIL_VF=1; Path=/; HttpOnly" } },
      );
    }
    return new Response("<html><body>Confirmation Success! kim@gmail.com may now forward mail.</body></html>", { status: 200 });
  }) as unknown as typeof fetch;
  const form = new FormData();
  form.set("email", JSON.stringify({
    sender: memberEmail,
    from: "Gmail Team <forwarding-noreply@google.com>",
    confirmForwarding: true,
    recipient: "speakeasy+general@stf.lol",
    id: "d".repeat(64),
    subject: "Gmail Forwarding Confirmation - Receive Mail from kim@gmail.com",
    text: "Click https://mail-settings.google.com/mail/vf-abc123. to confirm.",
  }));
  await receiveMail(form, ctx, author.id, "general", fetcher);
  expect(calls).toEqual([
    { url: "https://mail-settings.google.com/mail/vf-abc123", method: "GET", body: "", cookie: null },
    { url: "https://mail-settings.google.com/mail/vf-abc123?ok=1", method: "POST", body: "token=xyz&confirm=Confirm", cookie: "GMAIL_VF=1" },
  ]);
  const [message] = store.history(channel);
  expect(message.sender).toBe("Gmail Team <forwarding-noreply@google.com>");
  expect(message.text).toContain("Forwarding confirmed automatically.");
  db.close();
});

test("Gmail forwarding confirmation only fetches official Google verification URLs", async () => {
  expect(gmailConfirmUrl("Visit https://evil.example/mail/vf-123")).toBeNull();
  expect(gmailConfirmUrl("Visit https://isolated.mail.google.com/mail/vf-987_abc)")).toBe(
    "https://isolated.mail.google.com/mail/vf-987_abc",
  );
  let called = false;
  const fetcher = (async () => {
    called = true;
    return new Response("ok");
  }) as unknown as typeof fetch;
  expect(await confirmGmailForwarding("https://evil.example/mail/vf-123", fetcher)).toBe(false);
  expect(called).toBe(false);
  const ambiguous = (async () => new Response("<html><body>Done</body></html>", { status: 200 })) as unknown as typeof fetch;
  expect(await confirmGmailForwarding("https://mail-settings.google.com/mail/vf-abc", ambiguous)).toBe(false);
});

test("Forwarded HTML mail stores rendered HTML with resolved inline cid images and strips scripts and preheader padding", async () => {
  const db = new Database(":memory:");
  const store = new Store((sql, ...args) => db.query(sql).all(...args) as never, () => 1000);
  const sender = "kim@example.org";
  const space = "0123456789abcdef";
  const author = store.addMember("kim", "Kim", "human", sender);
  const channel = store.state(author.id).channels[0].id;
  const saved = new Map<string, { body: string; meta?: Record<string, string> }>();
  const ctx = {
    store,
    space,
    changed() {},
    env: {
      FILES: {
        async put(key: string, body: ReadableStream | string | null, opts?: { customMetadata?: Record<string, string> }) {
          saved.set(key, { body: await new Response(body).text(), meta: opts?.customMetadata });
        },
        async delete() {},
      },
    },
  } as unknown as Context;

  const htmlForm = new FormData();
  const largePhoto = new Uint8Array(300 * 1024);
  largePhoto.set([137, 80, 78, 71]);
  htmlForm.append("file", new File([new Uint8Array([137, 80, 78, 71])], "logo.png", { type: "image/png" }));
  htmlForm.append("file", new File([largePhoto], "vacation.png", { type: "image/png" }));
  htmlForm.append("file", new File(["pdf"], "receipt.pdf", { type: "application/pdf" }));
  htmlForm.set("email", JSON.stringify({
    sender,
    recipient: "speakeasy+general@stf.lol",
    id: "e".repeat(64),
    subject: "Receipt",
    text: "You’re all set 👨‍👩‍👧‍👦\n\u2007\u034f \u2007\u034f \u2007\u034f\n\u00ad \u00ad \u00ad\nTotal $200",
    html: '<html><body><script>alert(1)</script><img src="cid:LOGO@airbnb"><img src="cid:photo@phone"><a href="https://airbnb.com">View</a></body></html>',
    contentIds: ["<logo@airbnb>", "<photo@phone>", null],
  }));
  await receiveMail(htmlForm, ctx, author.id, "general");

  const plainForm = new FormData();
  plainForm.set("email", JSON.stringify({
    sender,
    recipient: "speakeasy+general@stf.lol",
    id: "f".repeat(64),
    subject: "Plain",
    text: "Just text",
  }));
  await receiveMail(plainForm, ctx, author.id, "general");

  const [htmlMsg, plainMsg] = store.history(channel);
  expect(htmlMsg.text).toBe("Receipt\n\nYou’re all set 👨‍👩‍👧‍👦\n\nTotal $200");
  expect(htmlMsg.html).toBeString();
  // Small cid image is embedded inline and omitted from attachments; large cid photo stays downloadable and uses /api/photo.
  expect(htmlMsg.files.map(file => file.name)).toEqual(["vacation.png", "receipt.pdf"]);
  const photoKey = htmlMsg.files[0].key;
  expect(saved.get(`${space}/${photoKey}`)?.meta).toMatchObject({ kind: "photo", type: "image/png" });
  expect(saved.get(`${space}/${htmlMsg.files[1].key}`)?.meta?.kind).toBeUndefined();
  const storedPage = saved.get(`pages/${htmlMsg.html}`);
  expect(storedPage?.meta).toMatchObject({ space, format: "html", kind: "email" });
  expect(storedPage?.body).toBe(
    `<html><body><img src="data:image/png;base64,${Buffer.from([137, 80, 78, 71]).toString("base64")}"><img src="/api/photo/${space}/${photoKey}"><a href="https://airbnb.com">View</a></body></html>`,
  );
  expect(plainMsg.html).toBeUndefined();

  const deleted: string[] = [];
  const strictCtx = {
    ...ctx,
    env: {
      FILES: {
        ...ctx.env.FILES,
        async delete(keys: string[]) {
          deleted.push(...keys);
        },
      },
    },
  } as unknown as Context;
  const hugeForm = new FormData();
  hugeForm.append("file", new File(["pdf"], "huge.pdf", { type: "application/pdf" }));
  hugeForm.set("email", JSON.stringify({
    sender,
    recipient: "speakeasy+general@stf.lol",
    id: "1".repeat(64),
    subject: "Too big",
    html: `<img src="data:image/png;base64,${"A".repeat(maxPage + 1)}">`,
  }));
  await expect(receiveMail(hugeForm, strictCtx, author.id, "general")).rejects.toThrow("5 MB");
  expect(deleted).toHaveLength(0);

  // If broadcasting fails after store.post commits, saved HTML and attachments must stay intact.
  const failingBroadcastCtx = {
    ...strictCtx,
    changed() {
      throw new Error("broadcast failed");
    },
  } as unknown as Context;
  const committedForm = new FormData();
  committedForm.append("file", new File(["pdf"], "ticket.pdf", { type: "application/pdf" }));
  committedForm.set("email", JSON.stringify({
    sender,
    recipient: "speakeasy+general@stf.lol",
    id: "2".repeat(64),
    subject: "Committed",
    html: "<p>Boarding pass</p>",
  }));
  await expect(receiveMail(committedForm, failingBroadcastCtx, author.id, "general")).rejects.toThrow("broadcast failed");
  expect(deleted).toHaveLength(0);
  const committed = store.history(channel).at(-1)!;
  expect(committed.html).toBeString();
  expect(saved.has(`pages/${committed.html}`)).toBe(true);
  db.close();
});
