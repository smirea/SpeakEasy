import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import type { Member } from "@repo/shared";
import { actions, type Context } from "./actions.ts";
import { id } from "./db.ts";
import { Store } from "./store.ts";

test("Only the member and, for an agent, its owner can replace or remove an avatar", async () => {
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
      new Request(`https://chat.test/api/w/${ctx.space}/profile`, {
        method: "PATCH",
        body: JSON.stringify({ member: target.id, ...data }),
      }),
      { member: actor, session: "", expires: 2000 },
      ctx,
    );
  const avatar = (member: Member) => store.state(peer.id).members.find(m => m.id === member.id)?.avatar;

  await edit(owner, owner, image);
  await edit(owner, agent, image);
  const first = avatar(agent);
  expect(first).toBeTruthy();
  await expect(edit(peer, owner, image)).rejects.toMatchObject({ status: 403 });
  await expect(edit(peer, agent, image)).rejects.toMatchObject({ status: 403 });
  await expect(edit(agent, owner, { clearAvatar: true })).rejects.toMatchObject({ status: 403 });
  await expect(edit(owner, agent, { name: "Renamed", clearAvatar: true })).rejects.toMatchObject({ status: 403 });
  await expect(edit(owner, agent, { ...image, avatarMimeType: "image/jpeg" })).rejects.toMatchObject({ status: 400 });
  await expect(edit(owner, agent, { ...image, clearAvatar: true })).rejects.toMatchObject({ status: 400 });
  expect(avatar(agent)).toBe(first);
  await edit(agent, agent, image);
  expect(avatar(agent)).not.toBe(first);
  expect(files.size).toBe(2);
  await edit(owner, agent, { clearAvatar: true });
  expect(avatar(agent)).toBeUndefined();
  expect(files).toEqual(new Set([`${ctx.space}/${avatar(owner)}`]));
  db.close();
});
