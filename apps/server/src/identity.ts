import type { Identity } from "@repo/shared";
import type { Identity as Profile } from "@stefan.inc/auth";
import { id, requireThat, type SQL } from "./db.ts";

export const authSchema = `
  CREATE TABLE IF NOT EXISTS auth_users(sub TEXT PRIMARY KEY, user TEXT UNIQUE NOT NULL REFERENCES users(id), picture TEXT);
  CREATE TABLE IF NOT EXISTS login_flows(state TEXT PRIMARY KEY, invite TEXT, workspace TEXT, destination TEXT, expires INTEGER);
  CREATE TABLE IF NOT EXISTS native_logins(code TEXT PRIMARY KEY, challenge TEXT NOT NULL, user TEXT NOT NULL, space TEXT, expires INTEGER);
`;

// Workspace history refers to the original short member ID. Only an explicit binding can
// resume it, even if another identity presents the same address.
export function identify(sql: SQL, profile: Profile, admitted: boolean): Identity {
  const linked = sql<{ user: string }>("SELECT user FROM auth_users WHERE sub=?", profile.sub)[0];
  requireThat(linked || admitted, "Open an invitation to join SpeakEasy.", 403);
  const user = { id: linked?.user ?? id(), name: profile.name.trim(), email: profile.email.trim().toLowerCase() };
  if (linked) {
    requireThat(!sql("SELECT 1 FROM users WHERE lower(email)=? AND id<>?", user.email, user.id).length, "Account already linked.", 409);
    sql("UPDATE users SET name=?,email=? WHERE id=?", user.name, user.email, user.id);
    sql("UPDATE auth_users SET picture=? WHERE sub=?", profile.picture ?? null, profile.sub);
  } else {
    requireThat(!sql("SELECT 1 FROM users WHERE lower(email)=?", user.email).length, "Account already linked.", 409);
    sql("INSERT INTO users(id,name,email) VALUES(?,?,?)", user.id, user.name, user.email);
    sql("INSERT INTO auth_users(sub,user,picture) VALUES(?,?,?)", profile.sub, user.id, profile.picture ?? null);
  }
  return user;
}

export function destination(path: string) {
  const base = "https://speakeasy.stf.lol";
  if (!path.startsWith("/") || !URL.canParse(path, base)) return "/";
  const url = new URL(path, base);
  if (url.origin !== base || url.pathname.startsWith("//") || url.pathname.startsWith("/api/")) return "/";
  return url.pathname + url.search;
}
