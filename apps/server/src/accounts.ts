import { DurableObject } from "cloudflare:workers";
import { createHash, timingSafeEqual } from "node:crypto";
import type { Identity, Session, Space } from "@repo/shared";
import { z } from "zod";
import type { Bindings } from "./api.ts";
import { digest, errorResponse, id, insertSpace, migrateSpaces, Problem, requireThat, type SQL } from "./db.ts";
import { createAuth, isStefan, type Identity as Profile } from "@stefan.inc/auth";
import { authSchema, destination, identify } from "./identity.ts";
import { decodeBase64, uploadAvatar } from "./files.ts";
import { key, name, nativeFinish, nativeStart, parse, start, workspaceIcon, workspaceName } from "./input.ts";
import { examples, localIdentity, people } from "./example.ts";
import { identify as identifyUser, reportError } from "./sentry.ts";
import type { Login } from "./store.ts";

export const lifetime = 60 * 60 * 24 * 90;
const inviteLifetime = 24 * 3600_000;
export async function sessionDigest(request: Request) {
  const token = request.headers.get("cookie")?.match(/(?:^|;\s*)speakeasy_session=([^;]+)/)?.[1];
  return token ? digest(token) : "";
}

type Flow = { invite: string | null; workspace: string | null; destination: string };

// The iOS app signs in through this same web flow in a system browser sheet, whose cookies it can't read. The browser
// hands it a one-time code instead, which only the app that made the challenge can turn into a session.
const nativePrefix = "native:";
const nativeCallback = "com.stefan.speakeasy://auth/callback";

// Only account and membership operations touch this directory. A workspace checks its own
// grants, so sending a message and opening a socket never go through a second object.
export class Accounts extends DurableObject<Bindings> {
  private sql: SQL = (query, ...params) => this.ctx.storage.sql.exec(query, ...params).toArray() as never;

  constructor(ctx: DurableObjectState, env: Bindings) {
    super(ctx, env);
    this.sql(`CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY, name TEXT, email TEXT UNIQUE);
      CREATE TABLE IF NOT EXISTS sessions(digest TEXT PRIMARY KEY, user TEXT, expires INTEGER);
      CREATE TABLE IF NOT EXISTS pending_grants(
        digest TEXT REFERENCES sessions(digest) ON DELETE CASCADE, space TEXT, PRIMARY KEY(digest,space));
      CREATE TABLE IF NOT EXISTS memberships(user TEXT, space TEXT, PRIMARY KEY(user,space));
      CREATE TABLE IF NOT EXISTS invites(digest TEXT PRIMARY KEY, space TEXT, expires INTEGER)`);
    this.sql(authSchema);
    ctx.storage.transactionSync(() => migrateSpaces(this.sql));
  }

  /** Any number of people can join with a link until it expires. A reset stops every earlier link to the workspace. */
  async invite(space: string, reset = false) {
    const token = crypto.randomUUID();
    const expiresAt = Date.now() + inviteLifetime;
    this.sql("DELETE FROM invites WHERE expires<=?", Date.now());
    if (reset) this.sql("DELETE FROM invites WHERE space=?", space);
    const rows = this.sql(
      "INSERT INTO invites SELECT ?,id,? FROM spaces WHERE id=? AND EXISTS (SELECT 1 FROM memberships WHERE space=?) RETURNING space",
      await digest(token), expiresAt, space, space,
    );
    requireThat(rows.length, "Workspace not found.", 404);
    return { token, expiresAt };
  }

  /** Whether someone can change the workspace itself, remove people and delete what others made. */
  async isAdmin(space: string, user: string, session: string) {
    if (this.spaces(user).some(item => item.id === space && item.admin === user)) return true;
    return !!session && this.isStefanSession(user, session);
  }

  /** Ends a membership here. The workspace itself drops their sessions and connections. */
  leave(space: string, user: string, removed: boolean) {
    this.ctx.storage.transactionSync(() => {
      this.sql("DELETE FROM memberships WHERE user=? AND space=?", user, space);
      this.sql("DELETE FROM pending_grants WHERE space=? AND digest IN (SELECT digest FROM sessions WHERE user=?)", space, user);
      // A link they still have would let them straight back in.
      if (removed) this.sql("DELETE FROM invites WHERE space=?", space);
    });
  }

  /** Lets the app open for a minute or two under this session, which the workspace keeps from changing anything. */
  visit(space: string, user: string, session: string, expires: number) {
    this.sql("DELETE FROM sessions WHERE expires<=?", Date.now());
    this.sql("INSERT INTO sessions VALUES(?,?,?)", session, user, expires);
    return this.sql<{ slug: string }>("SELECT slug FROM spaces WHERE id=?", space)[0].slug;
  }
  endVisit(session: string) {
    this.sql("DELETE FROM sessions WHERE digest=?", session);
  }

  async vapid() {
    type Keys = { publicKey: string; privateKey: string };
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
      });
    return kv.get<Keys>("vapid")!;
  }

  async pushConfig(space: string) {
    const row = this.sql<{ slug: string }>("SELECT slug FROM spaces WHERE id=?", space)[0];
    return { slug: row?.slug, keys: { ...await this.vapid(), subject: "mailto:speakeasy@stf.lol" } };
  }

  private spaces(user: string) {
    // Nobody can join a workspace before whoever made it, so the first membership is the creator's. If they leave, the
    // next one takes over, and nobody has to hand anything on.
    return this.sql<{ id: string; name: string; slug: string; icon: string | null; admin: string }>(
      `SELECT id,name,slug,icon,(SELECT user FROM memberships WHERE space=id ORDER BY rowid LIMIT 1) AS admin
      FROM spaces JOIN memberships ON space=id WHERE user=? ORDER BY memberships.rowid`,
      user,
    ).map(({ icon, ...space }): Space => ({ ...space, ...(icon && { icon }) }));
  }

  /** Unread messages that notify someone, in all their workspaces. */
  async waiting(user: string) {
    const counts = await Promise.all(this.spaces(user).map(({ id }) => this.env.WORKSPACE.getByName(id).waiting(user)));
    return counts.reduce((sum, count) => sum + count, 0);
  }

  private async setIcon(user: string, { id, imageBase64, imageMimeType }: z.infer<typeof workspaceIcon>) {
    const icon = await uploadAvatar(this.env.FILES, id, decodeBase64(imageBase64), imageMimeType);
    // It can be deleted or get another icon while this one uploads.
    const previous = this.sql<{ icon: string | null }>("SELECT icon FROM spaces WHERE id=?", id)[0];
    if (previous) this.sql("UPDATE spaces SET icon=? WHERE id=?", icon, id);
    const unused = previous ? previous.icon : icon;
    if (unused) this.ctx.waitUntil(this.env.FILES.delete(`${id}/${unused}`).catch(console.error));
    requireThat(previous, "Workspace not found.", 404);
    return this.spaces(user);
  }

  mailSender(email: string) {
    const user = this.sql<{ id: string }>("SELECT id FROM users WHERE email=?", email)[0];
    return user ? { id: user.id, spaces: this.spaces(user.id) } : null;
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
    if (!pending.length) return;
    const picture = this.sql<{ picture: string | null }>("SELECT picture FROM auth_users WHERE user=?", user.id)[0]?.picture;
    const groups = Map.groupBy(pending, row => row.space);
    await Promise.all(
      Array.from(groups, async ([space, sessions]) => {
        const complete = await this.env.WORKSPACE.getByName(space).grant(user, sessions, picture);
        // A later edit can re-queue this same session during the R2 upload.
        if (!complete || !this.sql(
          `SELECT 1 FROM users LEFT JOIN auth_users ON user=id
          WHERE id=? AND name=? AND email=? AND picture IS ?`, user.id, user.name, user.email, picture ?? null,
        ).length) return;
        for (const { digest } of sessions)
          this.sql("DELETE FROM pending_grants WHERE digest=? AND space=?", digest, space);
      }),
    );
  }

  private get authDirectory() {
    if (this.env.APP_ENV === "production") return this.env.AUTH;
    return {
      profile: (sub: string) => fetch("http://127.0.0.1:6211/internal/profile", {
        method: "POST", headers: { "x-auth-local": "1" }, body: sub, signal: AbortSignal.timeout(3000),
      }).then(res => res.json<Profile | null>()),
    };
  }

  async isStefanSession(user: string, session: string) {
    if (this.env.APP_ENV === "development" && this.env.LOCAL_SSO !== "true") return false;
    const link = this.sql<{ sub: string }>("SELECT sub FROM auth_users WHERE user=?", user)[0];
    if (!link || !await isStefan(this.authDirectory, link.sub)) return false;
    return this.sql("SELECT 1 FROM sessions WHERE digest=? AND user=? AND expires>?",
      session, user, Date.now()).length > 0;
  }

  // Only a server-linked subject may refresh an existing session. No app can
  // supply a replacement identity or gain membership through this path.
  private async linkedProfile(user: Identity) {
    const link = this.sql<{ sub: string; picture: string | null }>(
      "SELECT sub,picture FROM auth_users WHERE user=?", user.id,
    )[0];
    if (!link) return null;
    const profile = await this.authDirectory.profile(link.sub);
    if (!profile || profile.sub !== link.sub) return null;
    return { profile, picture: link.picture };
  }

  private refreshProfile(user: Identity, session: string, { profile, picture }: { profile: Profile; picture: string | null }) {
    const nextName = profile.name.trim();
    const nextEmail = profile.email.trim().toLowerCase();
    if (user.name === nextName && user.email === nextEmail && picture === (profile.picture ?? null)) return user;
    try {
      return this.ctx.storage.transactionSync(() => {
        const updated = identify(this.sql, profile, false);
        this.sql(
          `INSERT OR IGNORE INTO pending_grants SELECT digest,space FROM sessions JOIN memberships USING(user)
          WHERE user=? AND digest=? AND expires>?`, updated.id, session, Date.now(),
        );
        return updated;
      });
    } catch (error) {
      if (error instanceof Problem && error.status === 409) return user;
      throw error;
    }
  }

  override async fetch(req: Request) {
    const url = new URL(req.url);
    const action = url.pathname.slice("/api/account/".length);
    const callback = action === "callback" && req.method === "GET";
    let native = action === "native" && req.method === "GET";
    const development = this.env.APP_ENV === "development";
    const bypass = development && this.env.LOCAL_SSO !== "true";
    const auth = createAuth({
      clientId: "speakeasy",
      redirectUri: (development ? "http://127.0.0.1:6200" : "https://speakeasy.stf.lol") + "/api/account/callback",
      localIssuer: development ? "http://127.0.0.1:6210/api/auth" : undefined,
    });
    const headers = new Headers({ "cache-control": "no-store", "referrer-policy": "no-referrer" });
    const redirect = (path: string) => {
      headers.set("location", path);
      headers.append("set-cookie", auth.clearCookie);
      return new Response(null, { status: 303, headers });
    };
    try {
      const current = await sessionDigest(req);
      const signedIn = this.sql<Identity>(
        `SELECT id,name,email FROM users JOIN sessions ON user=id
        WHERE digest=? AND expires>?`,
        current,
        Date.now(),
      )[0];
      if (signedIn) identifyUser(signedIn);
      const empty = () => !this.sql("SELECT 1 FROM auth_users LIMIT 1").length;
      const canSetup = (value?: string | null) => {
        if (!empty()) return false;
        if (development) return true;
        const expected = this.env.SETUP_TOKEN;
        return (
          !!expected && !!value && Buffer.byteLength(value) === Buffer.byteLength(expected) &&
          timingSafeEqual(Buffer.from(value), Buffer.from(expected))
        );
      };
      const editUrl = bypass ? undefined : development ? "http://127.0.0.1:6210/" : "https://auth.stf.lol/";
      const local = () => bypass ? { person: people[0] } : undefined;
      const cookie = (token: string) => {
        const secure = req.headers.get("Origin")?.startsWith("https:") || this.env.APP_ENV === "production";
        headers.set(
          "set-cookie",
          `speakeasy_session=${token}; Path=/api; HttpOnly; SameSite=Lax; Max-Age=${token ? lifetime : 0}${secure ? "; Secure" : ""}`,
        );
      };
      if (action === "session" && req.method === "GET") {
        const invite = req.headers.get("X-SpeakEasy-Invite");
        // An unavailable directory must never invalidate an app session.
        const linked = signedIn && !bypass ? await this.linkedProfile(signedIn).catch(() => null) : null;
        const user = signedIn && linked ? this.refreshProfile(signedIn, current, linked) : signedIn;
        if (user) await this.grantPending(user);
        return Response.json(
          {
            user: user ?? null,
            role: linked?.profile.role,
            spaces: signedIn ? this.spaces(signedIn.id) : [],
            setup: canSetup(req.headers.get("X-SpeakEasy-Setup")),
            local: local(),
            editUrl,
            invite: invite ? this.invitation(await digest(invite)) : undefined,
          } satisfies Session,
          { headers },
        );
      }
      if (action === "waiting" && req.method === "GET") {
        requireThat(signedIn, "Sign in first.", 401);
        return Response.json({ count: await this.waiting(signedIn.id) }, { headers });
      }
      requireThat(callback || native || req.method === "POST", "Not found.", 404);
      if (action === "logout") {
        if (signedIn) {
          const [{ expires }] = this.sql<Login>("DELETE FROM sessions WHERE digest=? RETURNING expires", current);
          const results = await Promise.allSettled(
            this.spaces(signedIn.id).map(s => this.env.WORKSPACE.getByName(s.id).revoke(current, expires)),
          );
          for (const result of results) {
            if (result.status === "rejected") console.error("Workspace revoke failed", result.reason);
          }
        }
        cookie("");
        return Response.json({ ok: true }, { headers });
      }
      if (action === "local") requireThat(bypass, "Not found.", 404);
      const body = callback ? null : native ? Object.fromEntries(url.searchParams) : await req.json();
      if (action === "workspace-icon") {
        requireThat(signedIn, "Sign in first.", 401);
        const icon = parse(workspaceIcon, body);
        requireThat(await this.isAdmin(icon.id, signedIn.id, current), "Only an admin can change the workspace icon.", 403);
        return Response.json(await this.setIcon(signedIn.id, icon), { headers });
      }
      if (action === "workspace-name") {
        requireThat(signedIn, "Sign in first.", 401);
        const { id, name } = parse(workspaceName, body);
        requireThat(await this.isAdmin(id, signedIn.id, current), "Only an admin can rename the workspace.", 403);
        // Links and email addresses carry the slug, so it stays.
        this.sql("UPDATE spaces SET name=? WHERE id=?", name, id);
        return Response.json(this.spaces(signedIn.id), { headers });
      }
      if (action === "manage-workspaces" || action === "delete-workspace") {
        requireThat(signedIn, "Sign in first.", 401);
        requireThat(
          req.headers.get("origin") && req.headers.get("content-type")?.split(";")[0].trim().toLowerCase() === "application/json",
          "Open SpeakEasy on its original site.", 403,
        );
        requireThat(await this.isStefanSession(signedIn.id, current), "Only Stefan can manage workspaces.", 403);
        if (action === "delete-workspace") {
          const { id, slug } = parse(z.strictObject({ id: key, slug: z.string().min(1) }), body);
          requireThat(this.sql("SELECT 1 FROM spaces WHERE id=? AND slug=?", id, slug).length,
            "Workspace not found.", 404);
          // Remove access first. Keep the directory entry until cleanup succeeds so retries are safe.
          this.ctx.storage.transactionSync(() => {
            this.sql("DELETE FROM invites WHERE space=?", id);
            this.sql("DELETE FROM pending_grants WHERE space=?", id);
            this.sql("DELETE FROM memberships WHERE space=?", id);
          });
          // The deleting browser may navigate away when its workspace socket closes.
          const cleanup = this.env.WORKSPACE.getByName(id).erase().then(() => {
            this.sql("DELETE FROM spaces WHERE id=?", id);
          });
          this.ctx.waitUntil(cleanup);
          await cleanup;
        }
        return Response.json(this.sql<Space>("SELECT id,name,slug FROM spaces ORDER BY slug"), { headers });
      }
      if (action === "start" || native) {
        requireThat(!bypass, "Start with dev:sso to use Auth.", 404);
        const input = native ? { ...parse(nativeStart, body), workspace: undefined, setup: undefined } : parse(start, body);
        const invite = input.invite ? await digest(input.invite) : null;
        if (invite) requireThat(this.invitation(invite), "This invite link has expired. Ask for a new one.", 410);
        if (input.workspace) requireThat(!invite && canSetup(input.setup), "Setup is unavailable.", 403);
        const flow = await auth.begin();
        // Auth lets each key it is given sign up one person. An invite works for several, so each sign-in brings its own.
        if (!development && (invite || input.workspace))
          await this.env.AUTH.permit(await digest(invite ? `${invite}:${flow.state}` : "first-workspace"), flow.state);
        this.sql("DELETE FROM login_flows WHERE expires<=?", Date.now());
        this.sql("INSERT INTO login_flows VALUES(?,?,?,?,?)", flow.state, invite, input.workspace ?? null,
          "challenge" in input ? nativePrefix + input.challenge : destination(input.destination), Date.now() + 600_000);
        headers.set("set-cookie", flow.cookie);
        if (native) {
          headers.set("location", flow.url);
          return new Response(null, { status: 303, headers });
        }
        return Response.json({ url: flow.url }, { headers });
      }
      let user = signedIn;
      let token: string | undefined;
      let profile: Profile | undefined;
      let space: Pick<Space, "id" | "name"> | undefined;
      let opened: string | null | undefined;
      let invite: string | undefined;
      let target = "/";
      let challenge = "";
      let first: Identity | undefined;
      if (action === "local") {
        const input = parse(z.object({ name, invite: z.string().min(1).optional() }), body);
        user = await localIdentity(input.name);
        first = await localIdentity(people[0]);
        invite = input.invite && (await digest(input.invite));
        token = crypto.randomUUID();
      } else if (callback) {
        requireThat(!bypass, "Sign in locally.", 403);
        const state = url.searchParams.get("state");
        const [begun] = this.sql<Flow>("SELECT destination FROM login_flows WHERE state=? AND expires>?", state, Date.now());
        requireThat(begun, "Sign-in expired.", 401);
        native = begun.destination.startsWith(nativePrefix);
        profile = await auth.finish(req);
        const [flow] = this.sql<Flow>("DELETE FROM login_flows WHERE state=? AND expires>? RETURNING *",
          state, Date.now());
        requireThat(flow, "Sign-in expired.", 401);
        invite = flow.invite ?? undefined;
        if (flow.workspace) space = { id: id(), name: flow.workspace };
        if (native) challenge = flow.destination.slice(nativePrefix.length);
        else {
          target = flow.destination;
          token = crypto.randomUUID();
        }
      } else if (action === "native") {
        const { code, verifier } = parse(nativeFinish, body);
        this.sql("DELETE FROM native_logins WHERE expires<=?", Date.now());
        const [finished] = this.sql<{ user: string; space: string | null }>(
          "DELETE FROM native_logins WHERE code=? AND challenge=? RETURNING user,space",
          await digest(code), createHash("sha256").update(verifier).digest("base64url"),
        );
        requireThat(finished, "Sign-in expired.", 401);
        [user] = this.sql<Identity>("SELECT id,name,email FROM users WHERE id=?", finished.user);
        opened = finished.space;
        token = crypto.randomUUID();
      } else {
        requireThat(user, "Sign in first.", 401);
        if (action === "create") space = { id: id(), name: parse(z.object({ name }), body).name };
        else if (action === "join") invite = await digest(parse(z.object({ invite: z.string().min(1) }), body).invite);
        else throw new Problem("Not found.", 404);
      }
      const login = token ? { digest: await digest(token), expires: Date.now() + lifetime * 1000 } : null;
      user = this.ctx.storage.transactionSync(() => {
        if (profile) {
          requireThat(!space || empty(), "A workspace already exists. Ask for an invite.", 403);
          user = identify(this.sql, profile, !!(invite || space));
        }
        requireThat(user, "Sign in first.", 401);
        if (!login && !native)
          requireThat(
            this.sql("SELECT 1 FROM sessions WHERE digest=? AND expires>?", current, Date.now()).length,
            "Sign in again.",
            401,
          );
        if (first) {
          // A local name can only resume an unlinked local identity.
          this.sql("INSERT OR IGNORE INTO users(id,name,email) VALUES(?,?,?)", user.id, user.name, user.email);
          const saved = this.sql<Identity>(
            "SELECT id,name,email FROM users WHERE id=? AND NOT EXISTS (SELECT 1 FROM auth_users WHERE user=users.id)",
            user.id,
          )[0];
          requireThat(saved, "Choose a different local name.", 409);
          user = saved;
          for (const example of examples) {
            if (!this.sql("SELECT 1 FROM spaces WHERE id=?", example.id).length) insertSpace(this.sql, example);
            // Before anyone else, so she runs them whoever signs in first.
            this.sql("INSERT OR IGNORE INTO memberships VALUES(?,?)", first.id, example.id);
            this.sql("INSERT OR IGNORE INTO memberships VALUES(?,?)", user.id, example.id);
          }
        }
        if (invite) {
          const ready = this.invitation(invite);
          requireThat(ready, "This invite link has expired. Ask for a new one.", 410);
          space = ready;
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
        return user;
      });
      if (token) cookie(token);
      if (callback && !native && space) {
        const opened = this.spaces(user.id).find(s => s.id === space?.id);
        if (opened) target = "/" + encodeURIComponent(opened.slug);
      }
      if (native) {
        const code = crypto.randomUUID() + crypto.randomUUID();
        this.sql("INSERT INTO native_logins VALUES(?,?,?,?,?)", await digest(code), challenge, user.id, space?.id ?? null, Date.now() + 120_000);
        target = `${nativeCallback}?code=${code}`;
      }
      try {
        await this.grantPending(user);
      } catch (error) {
        console.error(error);
        if (callback) return redirect(target);
        return Response.json(
          { error: "Account saved. Reload to finish connecting to your workspace." },
          { status: 503, headers },
        );
      }
      if (callback) return redirect(target);
      const linked = bypass ? null : await this.linkedProfile(user).catch(() => null);
      return Response.json(
        { user, role: linked?.profile.role, spaces: this.spaces(user.id), setup: false, opened: opened ?? space?.id, local: local(), editUrl },
        { headers },
      );
    } catch (error) {
      if (callback || native) {
        // OAuth errors may contain the request URL or token response. Log the class only.
        if (!(error instanceof Problem)) {
          console.error("Auth callback failed", error instanceof Error ? error.name : "unknown");
          reportError(error);
        }
        if (native) {
          const reason = error instanceof Problem && error.status === 410 ? "expired"
            : error instanceof Problem && error.status === 403 ? "invite" : "retry";
          return redirect(`${nativeCallback}?error=${reason}`);
        }
        return redirect(error instanceof Problem && error.status === 403 ? "/?signin=invite" : "/?signin=retry");
      }
      return errorResponse(error);
    }
  }
}
