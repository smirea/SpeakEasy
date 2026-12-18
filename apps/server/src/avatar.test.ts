import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import type { Member } from "@repo/shared";
import { actions, type Context } from "./actions.ts";
import { id } from "./db.ts";
import { Store } from "./store.ts";

test("Members can replace their own and their agents’ avatars but cannot remove them", async () => {
  const db = new Database(":memory:");
  const store = new Store((query, ...args) => db.query(query).all(...args) as never, () => 1000);
  const owner = store.addMember(id(), "Mina", "human");
  const peer = store.addMember(id(), "Leo", "human");
  const agent = store.addMember(id(), "Scout", "agent");
  store.deliveries.create(owner.id, agent.id, "secret");
  const files = new Set<string>();
  const ctx = {
    store,
    space: id(),
    changed() {},
    env: {
      APP_ENV: "development",
      FILES: {
        async put(key: string) {
          files.add(key);
        },
        async delete(key: string) {
          files.delete(key);
        },
      },
    },
  } as unknown as Context;
  const image = {
    avatarMimeType: "image/png",
    avatarBase64:
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABAQMAAAAl21bKAAAAA1BMVEUAgIBxQSaxAAAACklEQVQI12NgAAAAAgAB4iG8MwAAAABJRU5ErkJggg==",
  };
  const edit = (actor: Member, target: Member, data: object) =>
    actions(
      new Request(`https://speakeasy.test/api/w/${ctx.space}/profile`, {
        method: "PATCH",
        body: JSON.stringify({ member: target.id, ...data }),
      }),
      { member: actor, session: "", expires: 2000 },
      ctx,
    );
  const avatar = (member: Member) => store.state(peer.id).members.find(m => m.id === member.id)?.avatar;

  ctx.env.APP_ENV = "production";
  await expect(edit(owner, owner, image)).rejects.toMatchObject({ status: 403 });
  ctx.env.APP_ENV = "development";
  await edit(owner, owner, image);
  await edit(owner, agent, image);
  const portrait = avatar(owner);
  const first = avatar(agent);
  expect(portrait).toBeTruthy();
  expect(first).toBeTruthy();
  await expect(edit(peer, owner, image)).rejects.toMatchObject({ status: 403 });
  await expect(edit(peer, agent, image)).rejects.toMatchObject({ status: 403 });
  await expect(edit(agent, owner, image)).rejects.toMatchObject({ status: 403 });
  await expect(edit(owner, agent, { name: "Renamed", ...image })).rejects.toMatchObject({ status: 403 });
  await expect(edit(owner, owner, { clearAvatar: true })).rejects.toMatchObject({ status: 400 });
  await expect(edit(owner, agent, { clearAvatar: true })).rejects.toMatchObject({ status: 400 });
  await expect(edit(owner, agent, { ...image, avatarMimeType: "image/jpeg" })).rejects.toMatchObject({ status: 400 });
  expect(avatar(owner)).toBe(portrait);
  expect(avatar(agent)).toBe(first);
  await edit(agent, agent, image);
  expect(avatar(agent)).not.toBe(first);
  expect(files).toEqual(new Set([`${ctx.space}/${portrait}`, `${ctx.space}/${avatar(agent)}`]));
  const original = store.member(owner.id);
  store.grant({ id: owner.id, name: "Mina Park", email: "mina@example.invalid" }, [{ digest: "login", expires: 2000 }]);
  expect(store.setAuthPhoto(owner.id, "shared", "first")).toBe(portrait);
  expect(store.authPhoto(owner.id)).toBe("first");
  expect(store.setAuthPhoto(owner.id, "replacement", "second")).toBe("shared");
  expect(store.member(owner.id)).toMatchObject({ name: "Mina Park", handle: original.handle, avatar: "replacement" });
  expect(store.setAuthPhoto(owner.id, null, null)).toBe("replacement");
  expect(store.member(owner.id).avatar).toBeUndefined();
  expect(store.session("login")?.member).toBe(owner.id);
  db.close();
});
