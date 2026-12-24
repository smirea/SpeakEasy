import { defaultPreferences, workspaceSlug, type Preferences, type Space } from "@repo/shared";
import { reportError } from "./sentry.ts";

export type Value = string | number | null;
export type SQL = <T = Record<string, Value>>(sql: string, ...args: (Value | ArrayBuffer)[]) => T[];

function availableSlug(sql: SQL, name: string, excludeId?: string) {
  const base = workspaceSlug(name);
  let slug = base;
  for (let n = 2; sql("SELECT 1 FROM spaces WHERE slug=? AND id IS NOT ?", slug, excludeId ?? null).length; n++)
    slug = `${base}-${n}`;
  return slug;
}

export function migrateSpaces(sql: SQL) {
  const firstAliases = !sql("SELECT 1 FROM sqlite_master WHERE type='table' AND name='space_aliases'").length;
  sql("CREATE TABLE IF NOT EXISTS spaces(id TEXT PRIMARY KEY, name TEXT, slug TEXT NOT NULL, icon TEXT)");
  const columns = sql<{ name: string }>("PRAGMA table_info(spaces)").map(col => col.name);
  if (!columns.includes("slug")) sql("ALTER TABLE spaces ADD COLUMN slug TEXT");
  if (!columns.includes("icon")) sql("ALTER TABLE spaces ADD COLUMN icon TEXT");
  sql("CREATE UNIQUE INDEX IF NOT EXISTS space_slugs ON spaces(slug)");
  sql("CREATE TABLE IF NOT EXISTS space_aliases(slug TEXT PRIMARY KEY, space TEXT NOT NULL)");
  sql("CREATE INDEX IF NOT EXISTS space_aliases_by_space ON space_aliases(space)");
  // The oldest workspace gets the unsuffixed URL.
  const missing = sql<Pick<Space, "id" | "name">>("SELECT id,name FROM spaces WHERE slug IS NULL ORDER BY rowid");
  for (const { id, name } of missing) sql("UPDATE spaces SET slug=? WHERE id=?", availableSlug(sql, name), id);
  // One-time backfill for workspaces renamed before slugs followed renames.
  if (firstAliases) {
    const existing = sql<Pick<Space, "id" | "name" | "slug">>("SELECT id,name,slug FROM spaces ORDER BY rowid");
    for (const row of existing) {
      if (row.name) renameSpace(sql, row.id, row.name);
    }
  }
}

export function insertSpace(sql: SQL, space: Pick<Space, "id" | "name">) {
  const slug = availableSlug(sql, space.name);
  sql("DELETE FROM space_aliases WHERE slug=?", slug);
  sql("INSERT INTO spaces(id,name,slug) VALUES(?,?,?)", space.id, space.name, slug);
}

export function renameSpace(sql: SQL, spaceId: string, name: string) {
  const current = sql<Pick<Space, "slug">>("SELECT slug FROM spaces WHERE id=?", spaceId)[0];
  if (!current) return false;
  const next = availableSlug(sql, name, spaceId);
  if (next !== current.slug) {
    // Reclaim any former alias and keep the old slug working until another workspace claims it.
    sql("DELETE FROM space_aliases WHERE slug=?", next);
    sql("INSERT OR REPLACE INTO space_aliases(slug,space) VALUES(?,?)", current.slug, spaceId);
  }
  sql("UPDATE spaces SET name=?,slug=? WHERE id=?", name, next, spaceId);
  return true;
}

// Keep ordinary chat out of the item discussion scan on each workspace sync.
export const itemLinkFilter = "deleted=0 AND (instr(text,'?item=') OR instr(text,'&item=') OR instr(text,'/-/lists/') OR instr(text,'/-/itinerary/'))";

export const schema = `
  CREATE TABLE IF NOT EXISTS revision (singleton INTEGER PRIMARY KEY, seq INTEGER NOT NULL);
  INSERT OR IGNORE INTO revision VALUES (1, 0);
  CREATE TABLE IF NOT EXISTS members (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, handle TEXT NOT NULL UNIQUE COLLATE NOCASE,
    kind TEXT NOT NULL, email TEXT, token TEXT UNIQUE, preferences TEXT, avatar TEXT, auth_photo TEXT,
    custom_handle INTEGER NOT NULL DEFAULT 0, removed INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS member_aliases (handle TEXT PRIMARY KEY, member TEXT NOT NULL);
  CREATE INDEX IF NOT EXISTS aliases_by_member ON member_aliases(member);
  CREATE TABLE IF NOT EXISTS sessions (digest TEXT PRIMARY KEY, member TEXT NOT NULL, expires INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS channels (
    id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE COLLATE NOCASE, description TEXT NOT NULL,
    dm TEXT UNIQUE, streak INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS channel_aliases (name TEXT PRIMARY KEY, channel TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS huddles (
    id TEXT PRIMARY KEY, channel TEXT NOT NULL, author TEXT NOT NULL, recorder TEXT, saving INTEGER NOT NULL DEFAULT 1, stoppedBy TEXT, ended INTEGER
  );
  CREATE UNIQUE INDEX IF NOT EXISTS live_huddle ON huddles(channel) WHERE ended IS NULL;
  CREATE TABLE IF NOT EXISTS huddle_audio (
    seq INTEGER PRIMARY KEY, huddle TEXT NOT NULL, clip TEXT NOT NULL, type TEXT NOT NULL, data BLOB NOT NULL
  );
  CREATE INDEX IF NOT EXISTS huddle_clips ON huddle_audio(huddle,clip);
  CREATE TABLE IF NOT EXISTS messages (
    seq INTEGER PRIMARY KEY, channel TEXT NOT NULL, author TEXT NOT NULL, clientId TEXT NOT NULL,
    origin TEXT NOT NULL, text TEXT NOT NULL, at INTEGER NOT NULL, edited INTEGER, deleted INTEGER NOT NULL DEFAULT 0,
    reply INTEGER, answerTo INTEGER, thread INTEGER, reactions TEXT NOT NULL DEFAULT '{}', files TEXT NOT NULL, sender TEXT,
    changed INTEGER NOT NULL, progress TEXT, editor TEXT, html TEXT, UNIQUE (author, clientId)
  );
  CREATE INDEX IF NOT EXISTS history ON messages(channel, seq);
  CREATE INDEX IF NOT EXISTS live_replies ON messages(reply) WHERE reply IS NOT NULL AND deleted=0;
  CREATE INDEX IF NOT EXISTS changes ON messages(changed);
  CREATE INDEX IF NOT EXISTS item_links ON messages(seq) WHERE ${itemLinkFilter};
  CREATE TABLE IF NOT EXISTS reads (
    member TEXT NOT NULL, channel TEXT NOT NULL, seq INTEGER NOT NULL,
    PRIMARY KEY(member, channel)
  );
  CREATE TABLE IF NOT EXISTS emoji (name TEXT PRIMARY KEY, key TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS artifacts (
    id TEXT NOT NULL, version INTEGER NOT NULL, channel TEXT NOT NULL, author TEXT NOT NULL,
    title TEXT NOT NULL, at INTEGER NOT NULL, key TEXT NOT NULL,
    PRIMARY KEY(id,version)
  );
  CREATE TABLE IF NOT EXISTS page_html (page TEXT NOT NULL, key TEXT NOT NULL, PRIMARY KEY(page,key));
  CREATE TABLE IF NOT EXISTS settings (name TEXT PRIMARY KEY, value TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS lists (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, kind TEXT NOT NULL,
    position INTEGER NOT NULL DEFAULT 0, track_done INTEGER NOT NULL DEFAULT 0, type TEXT NOT NULL DEFAULT 'activity',
    layout TEXT NOT NULL DEFAULT 'cards'
  );
  CREATE TABLE IF NOT EXISTS list_items (
    id TEXT PRIMARY KEY, n INTEGER NOT NULL, list TEXT NOT NULL, key TEXT NOT NULL, name TEXT NOT NULL,
    fields TEXT NOT NULL, state TEXT NOT NULL, done INTEGER NOT NULL DEFAULT 0,
    source TEXT, author TEXT NOT NULL, at INTEGER NOT NULL, type TEXT, manual_fields TEXT,
    suggested INTEGER NOT NULL DEFAULT 0, trashed INTEGER NOT NULL DEFAULT 0,
    UNIQUE (list, key)
  );
  CREATE TABLE IF NOT EXISTS archive (
    id TEXT PRIMARY KEY, kind TEXT NOT NULL, op TEXT NOT NULL, entity_id TEXT NOT NULL, parent_id TEXT,
    title TEXT NOT NULL, actor TEXT NOT NULL, at INTEGER NOT NULL, expires_at INTEGER NOT NULL,
    payload TEXT NOT NULL, r2_keys TEXT
  );
  CREATE INDEX IF NOT EXISTS archive_entity ON archive(kind, entity_id, at);
  CREATE INDEX IF NOT EXISTS archive_expiry ON archive(expires_at);
  CREATE TABLE IF NOT EXISTS plans (
    id TEXT PRIMARY KEY, item TEXT NOT NULL, times TEXT NOT NULL, confirmed INTEGER NOT NULL DEFAULT 0,
    ref TEXT, author TEXT NOT NULL, at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS proposals (
    id TEXT PRIMARY KEY, item TEXT NOT NULL, plan TEXT, times TEXT, note TEXT, option TEXT,
    author TEXT NOT NULL, at INTEGER NOT NULL, dismissed INTEGER NOT NULL DEFAULT 0, message INTEGER
  );
  CREATE TABLE IF NOT EXISTS trip_log (
    n INTEGER PRIMARY KEY, at INTEGER NOT NULL, author TEXT NOT NULL, entry TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS list_log (
    n INTEGER PRIMARY KEY, at INTEGER NOT NULL, author TEXT NOT NULL, entry TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS list_votes (
    item TEXT NOT NULL, member TEXT NOT NULL, level TEXT NOT NULL, PRIMARY KEY(item, member)
  );
  CREATE TABLE IF NOT EXISTS polls (id TEXT PRIMARY KEY, several INTEGER NOT NULL, at INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS poll_votes (
    poll TEXT NOT NULL, choice TEXT NOT NULL, member TEXT NOT NULL, PRIMARY KEY(poll, choice, member)
  );
  CREATE TABLE IF NOT EXISTS photo_queue (
    item TEXT NOT NULL, n INTEGER NOT NULL, address TEXT NOT NULL, expected TEXT NOT NULL, PRIMARY KEY(item, n)
  );
  CREATE TABLE IF NOT EXISTS list_reads (member TEXT PRIMARY KEY, seen INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS integrations (
    agent TEXT PRIMARY KEY, owner TEXT NOT NULL, rules TEXT NOT NULL, endpoint TEXT,
    secret TEXT NOT NULL, paused INTEGER NOT NULL DEFAULT 0, day INTEGER NOT NULL DEFAULT 0, used INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS wakes (
    agent TEXT NOT NULL, channel TEXT NOT NULL, acked INTEGER NOT NULL DEFAULT 0, through INTEGER NOT NULL,
    active INTEGER, due INTEGER, failures INTEGER NOT NULL DEFAULT 0, error TEXT,
    PRIMARY KEY(agent,channel)
  );
  CREATE INDEX IF NOT EXISTS due_wakes ON wakes(due) WHERE due IS NOT NULL;
  CREATE TABLE IF NOT EXISTS wake_edits (
    agent TEXT NOT NULL, channel TEXT NOT NULL, revision INTEGER NOT NULL, seq INTEGER NOT NULL,
    text TEXT NOT NULL, edited INTEGER, direct INTEGER NOT NULL, trigger INTEGER NOT NULL DEFAULT 1,
    PRIMARY KEY(agent,channel,revision,seq)
  );
  CREATE TABLE IF NOT EXISTS agent_progress (
    agent TEXT NOT NULL, channel TEXT NOT NULL, reply INTEGER NOT NULL, triggerSeq INTEGER NOT NULL,
    startedAt INTEGER, updatedAt INTEGER, text TEXT NOT NULL DEFAULT '', timeline TEXT NOT NULL DEFAULT '[]',
    PRIMARY KEY(agent,channel,reply)
  );
  CREATE TABLE IF NOT EXISTS subscriptions (
    endpoint TEXT PRIMARY KEY, member TEXT NOT NULL, session TEXT NOT NULL, subscription TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS agent_claims (
    digest TEXT PRIMARY KEY, owner TEXT NOT NULL, agent TEXT, expires INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS link_previews (
    url TEXT PRIMARY KEY, data TEXT, at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS link_previews_at ON link_previews(at);
`;

export function migrate(sql: SQL) {
  for (const statement of schema.split(";")) if (statement.trim()) sql(statement);
  const messages = sql<{ name: string }>("PRAGMA table_info(messages)").map(col => col.name);
  if (!messages.includes("progress")) sql("ALTER TABLE messages ADD COLUMN progress TEXT");
  if (!messages.includes("editor")) sql("ALTER TABLE messages ADD COLUMN editor TEXT");
  if (!messages.includes("thread")) sql("ALTER TABLE messages ADD COLUMN thread INTEGER");
  if (!messages.includes("html")) sql("ALTER TABLE messages ADD COLUMN html TEXT");
  sql("CREATE INDEX IF NOT EXISTS top_history ON messages(channel, seq) WHERE thread IS NULL");
  sql("CREATE INDEX IF NOT EXISTS thread_history ON messages(thread, seq) WHERE thread IS NOT NULL");
  sql("CREATE INDEX IF NOT EXISTS live_thread ON messages(thread, seq) WHERE thread IS NOT NULL AND deleted=0");
  if (!messages.includes("answerTo")) {
    sql("ALTER TABLE messages ADD COLUMN answerTo INTEGER");
    sql("UPDATE messages SET answerTo=reply WHERE origin='agent' AND reply IS NOT NULL AND deleted=0");
    // Older answers only recorded the visible parent. Trust an answer ID only along
    // the same author's chain of self-replies.
    sql(`WITH RECURSIVE ancestors(answer,source,parent) AS (
      SELECT seq,cast(substr(clientId,8) AS INTEGER),reply FROM messages
      WHERE answerTo IS NOT NULL AND clientId GLOB 'answer:[0-9]*'
        AND substr(clientId,8) NOT GLOB '*[^0-9:]*' AND cast(substr(clientId,8) AS INTEGER)<reply
      UNION ALL
      SELECT a.answer,a.source,p.seq FROM ancestors a
      JOIN messages m ON m.seq=a.parent JOIN messages p ON p.seq=m.reply
      WHERE p.author=m.author AND p.channel=m.channel AND p.seq<m.seq AND p.seq>=a.source
    ) UPDATE messages SET answerTo=cast(substr(clientId,8) AS INTEGER)
      WHERE seq IN (SELECT answer FROM ancestors WHERE source=parent)`);
  }
  sql("CREATE INDEX IF NOT EXISTS live_answers ON messages(answerTo) WHERE answerTo IS NOT NULL AND deleted=0");
  const progress = sql<{ name: string }>("PRAGMA table_info(agent_progress)").map(col => col.name);
  if (!progress.includes("triggerSeq")) {
    sql("ALTER TABLE agent_progress ADD COLUMN triggerSeq INTEGER NOT NULL DEFAULT 0");
    sql("UPDATE agent_progress SET triggerSeq=reply");
  }
  if (sql("PRAGMA table_info(edited_mentions)").length) {
    // Keep unacknowledged edits from the previous queue before a new edit replaces their text.
    sql(`INSERT OR IGNORE INTO wake_edits(agent,channel,revision,seq,text,edited,direct)
      SELECT p.agent,p.channel,coalesce(max(w.active,p.triggerSeq),p.triggerSeq),p.reply,m.text,m.edited,1
      FROM agent_progress p JOIN wakes w USING(agent,channel) JOIN messages m ON m.seq=p.reply
      WHERE p.triggerSeq>p.reply AND p.triggerSeq>w.acked AND m.deleted=0`);
    sql("DROP TABLE edited_mentions");
  }
  if (!progress.includes("timeline")) {
    sql("ALTER TABLE agent_progress ADD COLUMN timeline TEXT NOT NULL DEFAULT '[]'");
    // Previously, delivery populated only updatedAt until the first explicit status.
    sql(`UPDATE agent_progress SET startedAt=coalesce(startedAt,updatedAt),
      timeline=CASE WHEN text='' THEN '[]' ELSE json_array(json_object('at',updatedAt,'text',text)) END
      WHERE updatedAt IS NOT NULL`);
  }
  const wakeEdits = sql<{ name: string }>("PRAGMA table_info(wake_edits)").map(col => col.name);
  if (!wakeEdits.includes("trigger")) {
    sql("ALTER TABLE wake_edits ADD COLUMN trigger INTEGER NOT NULL DEFAULT 1");
    sql("UPDATE wake_edits SET trigger=0 WHERE edited IS NULL");
  }
  const cols = sql<{ name: string }>("PRAGMA table_info(members)").map(col => col.name);
  if (!cols.includes("removed")) sql("ALTER TABLE members ADD COLUMN removed INTEGER NOT NULL DEFAULT 0");
  if (!cols.includes("custom_handle")) sql("ALTER TABLE members ADD COLUMN custom_handle INTEGER NOT NULL DEFAULT 0");
  if (!cols.includes("auth_photo")) sql("ALTER TABLE members ADD COLUMN auth_photo TEXT");
  if (!cols.includes("avatar")) sql("ALTER TABLE members ADD COLUMN avatar TEXT");
  const huddles = sql<{ name: string }>("PRAGMA table_info(huddles)").map(col => col.name);
  if (!huddles.includes("stoppedBy")) sql("ALTER TABLE huddles ADD COLUMN stoppedBy TEXT");
  if (!sql<{ name: string }>("PRAGMA table_info(proposals)").some(col => col.name === "message")) {
    sql("ALTER TABLE proposals ADD COLUMN message INTEGER");
    // What an agent proposed before this was kept came from the request it was working on, where there was only one.
    sql(`UPDATE proposals SET message=(SELECT CASE WHEN count(DISTINCT asked.seq)=1 THEN max(asked.seq) END FROM messages reply JOIN messages asked ON asked.seq=reply.answerTo
      WHERE reply.author=proposals.author AND reply.at>=proposals.at AND asked.at<=proposals.at)`);
    sql("UPDATE revision SET seq=seq+1 WHERE EXISTS (SELECT 1 FROM proposals WHERE message IS NOT NULL)");
  }
  const listsCols = sql<{ name: string }>("PRAGMA table_info(lists)").map(col => col.name);
  if (!listsCols.includes("position")) {
    sql("ALTER TABLE lists ADD COLUMN position INTEGER NOT NULL DEFAULT 0");
    sql("UPDATE lists SET position=(SELECT count(*) FROM lists l WHERE l.rowid < lists.rowid)");
  }
  if (!listsCols.includes("track_done")) {
    sql("ALTER TABLE lists ADD COLUMN track_done INTEGER NOT NULL DEFAULT 0");
  }
  const listItemCols = sql<{ name: string }>("PRAGMA table_info(list_items)").map(col => col.name);
  if (!listItemCols.includes("done")) {
    sql("ALTER TABLE list_items ADD COLUMN done INTEGER NOT NULL DEFAULT 0");
    // Preserve items that previously used the legacy `done` state by enabling Mark as done on their list.
    sql("UPDATE lists SET track_done=1 WHERE id IN (SELECT DISTINCT list FROM list_items WHERE state='done')");
    sql("UPDATE list_items SET done=1, state='pick' WHERE state='done'");
  }
  if (!listItemCols.includes("type")) sql("ALTER TABLE list_items ADD COLUMN type TEXT");
  if (!listItemCols.includes("suggested")) sql("ALTER TABLE list_items ADD COLUMN suggested INTEGER NOT NULL DEFAULT 0");
  if (!listItemCols.includes("trashed")) sql("ALTER TABLE list_items ADD COLUMN trashed INTEGER NOT NULL DEFAULT 0");
  if (!listItemCols.includes("manual_fields")) sql("ALTER TABLE list_items ADD COLUMN manual_fields TEXT");
  if (!listsCols.includes("layout")) sql("ALTER TABLE lists ADD COLUMN layout TEXT NOT NULL DEFAULT 'cards'");
  if (!listsCols.includes("type")) {
    sql("ALTER TABLE lists ADD COLUMN type TEXT NOT NULL DEFAULT 'activity'");
    // Lists from before types say what they hold in their name.
    for (const [type, words] of [["stay", ["stay", "hotel", "accommodation", "airbnb", "lodging"]], ["food", ["restaurant", "food"]]] as const)
      for (const word of words) sql("UPDATE lists SET type=? WHERE name LIKE ?", type, `%${word}%`);
  }
  if (sql("PRAGMA table_info(list_trash)").length) {
    // Deleted items and lists used to have their own table, which didn't say who deleted them.
    sql(`INSERT OR IGNORE INTO archive(id,kind,op,entity_id,parent_id,title,actor,at,expires_at,payload)
      SELECT id,kind,'delete',json_extract(data,'$.' || kind || '.id'),nullif(json_extract(data,'$.item.list'),''),
        json_extract(data,'$.' || kind || '.name'),'',at,at+30*86400000,data FROM list_trash`);
    sql("DROP TABLE list_trash");
  }
  keepDeletedItems(sql);
  if (messages.includes("card")) {
    // An HTML visual used to sit beside the text. It is a block at the end of it now, and the stored HTML stays where it is.
    migrateCardEdits(sql);
    const cards = sql<{ seq: number; text: string; card: string }>("SELECT seq,text,card FROM messages WHERE card IS NOT NULL");
    for (const row of cards) sql("UPDATE messages SET text=? WHERE seq=?", withoutCard(row).text, row.seq);
    sql("ALTER TABLE messages DROP COLUMN card");
    // Apps keep messages and only ask for newer ones, so everyone has to load the workspace again.
    if (cards.length) {
      sql("UPDATE revision SET seq=seq+1");
      sql("INSERT OR REPLACE INTO settings SELECT 'resync',seq FROM revision");
    }
  }
  if (sql<{ name: string }>("PRAGMA table_info(artifacts)").some(col => col.name === "format")) sql("ALTER TABLE artifacts DROP COLUMN format");
  migrateNotifications(sql);
}

/** Deletions of two lists that took confirmed bookings off the itinerary while the agent said they were still on it. */
const lostBookings = ["9701885dde424a9a", "ddb2de1cb0ec4e5c"];
/** Deleting used to remove items, which broke every message and page that showed them. Brings back the ones the archive still has. */
function keepDeletedItems(sql: SQL) {
  if (sql("SELECT 1 FROM settings WHERE name='items_kept'").length) return;
  sql("INSERT INTO settings VALUES('items_kept','1')");
  type Row = Record<string, Value>;
  type Old = { item?: Row; list?: Row; items?: Row[]; votes?: Row[]; plans?: Row[] };
  const insert = (table: string, row: Row) => {
    const names = Object.keys(row);
    return sql(`INSERT OR IGNORE INTO ${table}(${names.join(",")}) VALUES(${names.map(() => "?").join(",")}) RETURNING 1`, ...Object.values(row)).length;
  };
  let kept = 0;
  for (const { id, payload } of sql<{ id: string; payload: string }>("SELECT id,payload FROM archive WHERE kind IN ('item','list') AND op<>'edit' ORDER BY at DESC, rowid DESC")) {
    const { item, list, items = item ? [item] : [], votes = [], plans = [] }: Old = JSON.parse(payload);
    for (const row of items) {
      // An item without its fields can't be shown.
      if (typeof row.fields !== "string") continue;
      const own = lostBookings.includes(id) ? plans.filter(plan => plan.item === row.id) : [];
      const type = row.type ?? list?.type ?? sql<{ type: string }>("SELECT type FROM lists WHERE id=?", row.list)[0]?.type ?? null;
      // Any other plan stays off the itinerary, as someone chose. Restoring its list still brings it back.
      const away = !own.length || sql("SELECT 1 FROM list_items WHERE list='' AND key=?", row.key).length;
      const added = insert("list_items", { ...row, list: "", key: away ? `${row.id}:${row.key}` : row.key, type, ...(!own.length && { trashed: 1, state: "idea" }) });
      if (!added) continue;
      kept++;
      for (const vote of votes) if (vote.item === row.id) insert("list_votes", vote);
      for (const plan of own) insert("plans", plan);
    }
  }
  // Those bookings are on the itinerary again, so restoring their lists must not bring back what changes there later.
  for (const id of lostBookings) sql("UPDATE archive SET payload=json_set(payload,'$.plans',json('[]')) WHERE id=?", id);
  if (kept) sql("UPDATE revision SET seq=seq+1");
}

/** A deleted message from when an HTML visual sat beside its text, as it reads today. */
export function withoutCard<T extends { text?: Value }>(row: T & { card?: Value }): T {
  const { card, ...rest } = row;
  if (!card) return rest as unknown as T;
  const { key, title, height = 240 } = JSON.parse(String(card)) as { key: string; title: string; height?: number };
  return { ...rest, text: `${row.text ?? ""}\n\n:::html key=${key} title="${title.replaceAll('"', "")}" height=${height}\n:::`.trim() } as unknown as T;
}

/** What an edit replaced also had its visual beside the text. Going back from today's message tells what both were at each edit. */
function migrateCardEdits(sql: SQL) {
  type Patch = { text?: [string, string]; card?: [unknown, unknown] };
  const edits = sql<{ id: string; entity_id: string; payload: string }>(
    `SELECT id,entity_id,payload FROM archive WHERE kind='message' AND op='edit' AND entity_id IN (
      SELECT entity_id FROM archive WHERE kind='message' AND op='edit' AND json_type(payload,'$.card') IS NOT NULL
      UNION SELECT CAST(seq AS TEXT) FROM messages WHERE card IS NOT NULL
    ) ORDER BY at DESC, rowid DESC`,
  );
  const later = new Map<string, { text: string; card: string | null }>();
  for (const { id, entity_id: seq, payload } of edits) {
    const { card, ...patch } = JSON.parse(payload) as Patch;
    const live = later.get(seq) ?? sql<{ text: string; card: string | null }>("SELECT text,card FROM messages WHERE seq=?", Number(seq))[0];
    if (!live) continue;
    const stored = (value: unknown) => (value ? JSON.stringify(value) : null);
    const after = { text: patch.text?.[1] ?? live.text, card: card ? stored(card[1]) : live.card };
    const before = { text: patch.text?.[0] ?? after.text, card: card ? stored(card[0]) : after.card };
    later.set(seq, before);
    const text = [withoutCard(before).text, withoutCard(after).text];
    if (text[0] === text[1]) delete patch.text;
    sql("UPDATE archive SET payload=? WHERE id=?", JSON.stringify({ ...patch, ...(text[0] !== text[1] && { text }) }), id);
  }
}

type OldPreferences = Partial<Preferences> & {
  enabled?: boolean; humans?: boolean; agents?: boolean; sound?: boolean; channels?: Record<string, boolean>;
};
/**
 * Notifications used to be opt-in, and saving any other preference stored that default too. So "off" says nothing about
 * what someone wanted, and only the choices of people who had turned them on carry over.
 */
function migrateNotifications(sql: SQL) {
  const rows = sql<{ id: string; preferences: string }>(
    "SELECT id,preferences FROM members WHERE preferences IS NOT NULL AND json_type(preferences,'$.notify') IS NULL",
  );
  for (const row of rows) {
    const { enabled, humans, agents: _, sound, channels = {}, ...rest }: OldPreferences = JSON.parse(row.preferences);
    const preferences: Preferences = {
      ...rest,
      notify: enabled ? { level: humans ? "all" : "mentions", agents: "mine", sound: !!sound } : defaultPreferences.notify,
      channelNotify: Object.fromEntries(
        Object.entries(channels).map(([channel, on]) => [channel, { level: on ? "all" : "never" }]),
      ),
    };
    sql("UPDATE members SET preferences=? WHERE id=?", JSON.stringify(preferences), row.id);
  }
}

export function id() {
  return crypto.randomUUID().replaceAll("-", "").slice(0, 16);
}

export class Problem extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}

export function requireThat(condition: unknown, message: string, status = 400): asserts condition {
  if (!condition) throw new Problem(message, status);
}

export function errorResponse(error: unknown) {
  if (error instanceof Problem) {
    if (error.status >= 500) reportError(error);
    return Response.json({ error: error.message }, { status: error.status });
  }
  if (error instanceof SyntaxError) return Response.json({ error: "Invalid JSON." }, { status: 400 });
  console.error(error);
  reportError(error);
  return Response.json({ error: "Something went wrong. Please try again." }, { status: 500 });
}

export async function digest(secret: string) {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(secret));
  return Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, "0")).join("");
}
