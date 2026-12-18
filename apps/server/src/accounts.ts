import { DurableObject } from "cloudflare:workers";
import { scrypt, timingSafeEqual } from "node:crypto";
import type { Identity, Session, Space } from "@repo/shared";
import { z } from "zod";
import type { Bindings } from "./api.ts";
import { digest, errorResponse, id, insertSpace, migrateSpaces, Problem, requireThat, type SQL } from "./db.ts";
import { account, join, name, parse } from "./input.ts";
import { example, localIdentity } from "./example.ts";
import type { Login } from "./store.ts";

export const lifetime = 60 * 60 * 24 * 90;
export async function sessionDigest(request: Request) {
  const token = request.headers.get("cookie")?.match(/(?:^|;\s*)chat_session=([^;]+)/)?.[1];
  return token ? digest(token) : "";
}

// Nothing about a member's password travels to a workspace.
async function passwordHash(password: string, salt: string) {
  return new Promise<Buffer>((resolve, reject) => {
    scrypt(password, salt, 32, { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 }, (error, result) =>
      error ? reject(error) : resolve(result),
    );
  });
}

type User = Identity & { salt: string; hash: string };

// Only account and membership operations touch this directory. A workspace checks its own
// grants, so sending a message and opening a socket never go through a second object.
export class Accounts extends DurableObject<Bindings> {
  private sql: SQL = (query, ...params) => this.ctx.storage.sql.exec(query, ...params).toArray() as never;

  constructor(ctx: DurableObjectState, env: Bindings) {
    super(ctx, env);
    this.sql(`CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY, name TEXT, email TEXT UNIQUE, salt TEXT, hash TEXT);
      CREATE TABLE IF NOT EXISTS sessions(digest TEXT PRIMARY KEY, user TEXT, expires INTEGER);
      CREATE TABLE IF NOT EXISTS pending_grants(
        digest TEXT REFERENCES sessions(digest) ON DELETE CASCADE, space TEXT, PRIMARY KEY(digest,space));
      CREATE TABLE IF NOT EXISTS memberships(user TEXT, space TEXT, PRIMARY KEY(user,space));
      CREATE TABLE IF NOT EXISTS invites(digest TEXT PRIMARY KEY, space TEXT, expires INTEGER)`);
    ctx.storage.transactionSync(() => migrateSpaces(this.sql));
  }

  async invite(space: string) {
    const token = crypto.randomUUID();
    this.sql("INSERT INTO invites VALUES(?,?,?)", await digest(token), space, Date.now() + 7 * 86400000);
    return token;
  }

  async vapid() {
    type Keys = { publicKey: string; privateKey: string; subject: string };
    const kv = this.ctx.storage.kv;
    const keys = kv.get<Keys>("vapid");
    if (keys) return keys;
    const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
    const jwk = await crypto.subtle.exportKey("jwk", pair.privateKey);
    const raw = await crypto.subtle.exportKey("raw", pair.publicKey);
    if (!kv.get("vapid"))
      kv.put("vapid", {
        publicKey: Buffer.from(raw).toString("base64url"),
        privateKey: jwk.d!,
        subject: "mailto:chat@stf.lol",
      });
    return kv.get<Keys>("vapid")!;
  }

  async pushConfig(space: string) {
    const [{ slug }] = this.sql<{ slug: string }>("SELECT slug FROM spaces WHERE id=?", space);
    return { slug, keys: await this.vapid() };
  }

  private spaces(user: string) {
    return this.sql<Space>(
      "SELECT id,name,slug FROM spaces JOIN memberships ON space=id WHERE user=? ORDER BY memberships.rowid",
      user,
    );
  }

  private invitation(token: string) {
    return (
      this.sql<Space>(
        "SELECT id,name,slug FROM invites JOIN spaces ON space=id WHERE digest=? AND expires>?",
        token,
        Date.now(),
      )[0] ?? null
    );
  }

  // Membership and the intent to grant commit together. A reload retries only missing grants.
  private async grantPending(user: Identity) {
    const pending = this.sql<Login & { space: string }>(
      `SELECT digest,expires,space FROM pending_grants
      JOIN sessions USING(digest) WHERE user=? AND expires>?`,
      user.id,
      Date.now(),
    );
    const groups = Map.groupBy(pending, row => row.space);
    await Promise.all(
      Array.from(groups, async ([space, sessions]) => {
        await this.env.WORKSPACE.getByName(space).grant(user, sessions);
        for (const { digest } of sessions)
          this.sql("DELETE FROM pending_grants WHERE digest=? AND space=?", digest, space);
      }),
    );
  }

  override async fetch(req: Request) {
    try {
      const { pathname } = new URL(req.url);
      const action = pathname.slice("/api/account/".length);
      const current = await sessionDigest(req);
      const signedIn = this.sql<Identity>(
        `SELECT id,name,email FROM users JOIN sessions ON user=id
        WHERE digest=? AND expires>?`,
        current,
        Date.now(),
      )[0];
      const development = this.env.APP_ENV === "development";
      const empty = () => !this.sql("SELECT 1 FROM users WHERE salt IS NOT NULL LIMIT 1").length;
      const canSetup = (value?: string | null) => {
        if (!empty()) return false;
        if (development) return true;
        const expected = this.env.SETUP_TOKEN;
        return (
          !!expected && !!value && Buffer.byteLength(value) === Buffer.byteLength(expected) &&
          timingSafeEqual(Buffer.from(value), Buffer.from(expected))
        );
      };
      const local = (user?: Identity) =>
        development && (!user || this.sql("SELECT 1 FROM users WHERE id=? AND salt IS NULL", user.id).length)
          ? { workspace: example.name, people: example.people }
          : undefined;
      const headers = new Headers({ "cache-control": "no-store" });
      const cookie = (token: string) => {
        const secure = req.headers.get("Origin")?.startsWith("https:") || this.env.APP_ENV === "production";
        headers.set(
          "set-cookie",
          `chat_session=${token}; Path=/api; HttpOnly; SameSite=Lax; Max-Age=${token ? lifetime : 0}${secure ? "; Secure" : ""}`,
        );
      };
      if (action === "session" && req.method === "GET") {
        const invite = req.headers.get("X-Chat-Invite");
        if (signedIn) await this.grantPending(signedIn);
        return Response.json(
          {
            user: signedIn ?? null,
            spaces: signedIn ? this.spaces(signedIn.id) : [],
            setup: canSetup(req.headers.get("X-Chat-Setup")),
            local: local(signedIn),
            invite: invite ? this.invitation(await digest(invite)) : undefined,
          } satisfies Session,
          { headers },
        );
      }
      requireThat(req.method === "POST", "Not found.", 404);
      if (action === "logout") {
        if (signedIn) {
          const [{ expires }] = this.sql<Login>("DELETE FROM sessions WHERE digest=? RETURNING expires", current);
          await Promise.all(
            this.spaces(signedIn.id).map(s => this.env.WORKSPACE.getByName(s.id).revoke(current, expires)),
          );
        }
        cookie("");
        return Response.json({ ok: true }, { headers });
      }
      if (action === "local") requireThat(development, "Not found.", 404);
      const body = await req.json();
      let user = signedIn;
      let token: string | undefined;
      let fresh: User | undefined;
      let space: Pick<Space, "id" | "name"> | undefined;
      let invite: string | undefined;
      if (action === "local") {
        const input = parse(z.object({ name, invite: z.string().min(1).optional() }), body);
        user = await localIdentity(input.name);
        invite = input.invite && (await digest(input.invite));
        token = crypto.randomUUID();
      } else if (action === "login") {
        const input = parse(account, body);
        const row = this.sql<User>("SELECT * FROM users WHERE email=? AND salt IS NOT NULL", input.email)[0];
        const hash = await passwordHash(input.password, row?.salt ?? crypto.randomUUID());
        requireThat(row && timingSafeEqual(hash, Buffer.from(row.hash, "hex")), "Email or password is incorrect.", 401);
        user = { id: row.id, name: row.name, email: row.email };
        token = crypto.randomUUID();
      } else if (action === "signup") {
        const input = parse(join, body);
        invite = input.invite && (await digest(input.invite));
        requireThat(
          invite ? this.invitation(invite) : input.workspace && canSetup(input.setup),
          "Use a valid invitation to join.",
          403,
        );
        const salt = crypto.randomUUID();
        const hash = (await passwordHash(input.password, salt)).toString("hex");
        user = { id: id(), name: input.name, email: input.email };
        fresh = { ...user, salt, hash };
        token = crypto.randomUUID();
        if (!invite && input.workspace) space = { id: id(), name: input.workspace };
      } else {
        requireThat(user, "Sign in first.", 401);
        if (action === "create") space = { id: id(), name: parse(z.object({ name }), body).name };
        else if (action === "join") invite = await digest(parse(z.object({ invite: z.string().min(1) }), body).invite);
        else throw new Problem("Not found.", 404);
      }
      const login = token ? { digest: await digest(token), expires: Date.now() + lifetime * 1000 } : null;
      this.ctx.storage.transactionSync(() => {
        if (!login)
          requireThat(
            this.sql("SELECT 1 FROM sessions WHERE digest=? AND expires>?", current, Date.now()).length,
            "Sign in again.",
            401,
          );
        if (action === "local") {
          // A local name can only resume a passwordless local identity.
          this.sql("INSERT OR IGNORE INTO users VALUES(?,?,?,NULL,NULL)", user.id, user.name, user.email);
          const saved = this.sql<Identity>("SELECT id,name,email FROM users WHERE id=? AND salt IS NULL", user.id)[0];
          requireThat(saved, "Choose a different local name.", 409);
          user = saved;
          if (!this.sql("SELECT 1 FROM spaces WHERE id=?", example.id).length) insertSpace(this.sql, example);
          this.sql("INSERT OR IGNORE INTO memberships VALUES(?,?)", user.id, example.id);
        }
        if (fresh) {
          requireThat(invite || empty(), "A workspace already exists. Ask for an invite.", 403);
          requireThat(
            !this.sql("SELECT 1 FROM users WHERE email=?", fresh.email).length,
            "You already have an account. Sign in to accept this invite.",
            409,
          );
          this.sql("INSERT INTO users VALUES(?,?,?,?,?)", fresh.id, fresh.name, fresh.email, fresh.salt, fresh.hash);
        }
        if (invite) {
          const ready = this.invitation(invite);
          requireThat(ready, "This invitation has expired or was already used.", 410);
          space = ready;
          this.sql("DELETE FROM invites WHERE digest=?", invite);
        } else if (space) insertSpace(this.sql, space);
        if (space) this.sql("INSERT OR IGNORE INTO memberships VALUES(?,?)", user.id, space.id);
        this.sql("DELETE FROM sessions WHERE expires<=?", Date.now());
        if (login) this.sql("INSERT INTO sessions VALUES(?,?,?)", login.digest, user.id, login.expires);
        this.sql(
          `INSERT OR IGNORE INTO pending_grants SELECT digest,space FROM sessions JOIN memberships USING(user)
          WHERE user=? AND (digest=? OR space=?)`,
          user.id,
          login?.digest ?? null,
          space?.id ?? null,
        );
      });
      if (token) cookie(token);
      try {
        await this.grantPending(user);
      } catch (error) {
        console.error(error);
        return Response.json(
          { error: "Account saved. Reload to finish connecting to your workspace." },
          { status: 503, headers },
        );
      }
      return Response.json(
        { user, spaces: this.spaces(user.id), setup: false, opened: space?.id, local: local(user) },
        { headers },
      );
    } catch (error) {
      return errorResponse(error);
    }
  }
}
