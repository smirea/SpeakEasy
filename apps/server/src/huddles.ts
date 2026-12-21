import { huddleReconnectMs, maxFile, type FileRef, type Huddle, type Participant } from "@repo/shared";
import type { Store } from "./store.ts";

type Call = { id: string; channel: string; author: string; saving: number; recorder: string | null; stoppedBy: string | null };
type Clip = { key: string; type: string; size: number };
const maxHuddleBytes = 10 * maxFile;

export class Huddles {
  constructor(private store: Store) {}

  live(channel: string) {
    return this.store.sql<Call>("SELECT * FROM huddles WHERE channel=? AND ended IS NULL", channel)[0];
  }

  resume(channel: string, id: string) {
    const live = this.live(channel);
    if (live) return live.id === id;
    return this.store.sql(
      "UPDATE huddles SET ended=NULL WHERE channel=? AND id=? AND ended>? RETURNING id",
      channel, id, this.store.now(),
    ).length > 0;
  }

  // The roster lives on sockets. Only the recording decision and buffered audio must survive hibernation.
  reconcile(rosters: Map<string, Participant[]>, failed = new Set<string>(), disconnected?: string) {
    const { sql, now } = this.store;
    const active: Record<string, Huddle> = {};
    for (const call of sql<Call>("SELECT * FROM huddles WHERE ended IS NULL")) {
      if (rosters.has(call.channel)) continue;
      // A dropped socket can return until the scheduled end. Explicit leave ends immediately.
      if (call.channel === disconnected) sql("UPDATE huddles SET ended=? WHERE id=?", now() + huddleReconnectMs, call.id);
      else if (call.saving) sql("UPDATE huddles SET ended=? WHERE id=?", now(), call.id);
      else sql("DELETE FROM huddles WHERE id=?", call.id);
    }
    for (const [channel, participants] of rosters) {
      let call = this.live(channel);
      const eligible = participants.filter(p => !failed.has(p.peer));
      const first = eligible[0]?.peer ?? null;
      if (!call) {
        // Starting a new call closes the previous one's reconnect window.
        const start = now();
        sql("UPDATE huddles SET ended=? WHERE channel=? AND ended>?", start, channel, start);
        call = { id: crypto.randomUUID(), channel, author: participants[0].member, saving: 1, recorder: first, stoppedBy: null };
        sql("INSERT INTO huddles(id,channel,author,recorder) VALUES(?,?,?,?)", call.id, channel, call.author, call.recorder);
      } else if (call.saving && !eligible.some(p => p.peer === call.recorder) && first !== call.recorder) {
        call.recorder = first;
        sql("UPDATE huddles SET recorder=? WHERE id=?", first, call.id);
      }
      active[channel] = {
        id: call.id, saving: !!call.saving, recorder: call.recorder,
        ...(call.stoppedBy && { stoppedBy: call.stoppedBy }), participants,
      };
    }
    return active;
  }

  stopSaving(channel: string, member: string) {
    const call = this.live(channel);
    if (!call?.saving) return;
    this.store.sql("UPDATE huddles SET saving=0, recorder=NULL, stoppedBy=? WHERE id=?", member, call.id);
    this.store.sql("DELETE FROM huddle_audio WHERE huddle=?", call.id);
  }

  append(channel: string, peer: string, clip: Clip, data: ArrayBuffer) {
    const call = this.live(channel);
    if (call?.recorder !== peer || !data.byteLength || data.byteLength > 1024 * 1024 || clip.size + data.byteLength > maxFile)
      return false;
    const total = this.store.sql<{ bytes: number }>(
      "SELECT coalesce(sum(length(data)),0) AS bytes FROM huddle_audio WHERE huddle=?", call.id,
    )[0].bytes;
    if (total + data.byteLength > maxHuddleBytes) return false;
    this.store.sql("INSERT INTO huddle_audio(huddle,clip,type,data) VALUES(?,?,?,?)", call.id, clip.key, clip.type, data);
    return true;
  }

  nextDue() {
    return this.store.sql<{ due: number | null }>(
      "SELECT min(coalesce(ended, ?)) AS due FROM huddles", this.store.now() + 60000,
    )[0].due;
  }

  pending() {
    return this.store.sql<Call>("SELECT * FROM huddles WHERE ended<=? ORDER BY ended LIMIT 1", this.store.now())[0];
  }

  defer(call: Call, delayMs = 30_000) {
    this.store.sql("UPDATE huddles SET ended=? WHERE id=?", this.store.now() + delayMs, call.id);
  }

  async publish(call: Call, bucket: R2Bucket, space: string) {
    const { sql, now } = this.store;
    // Each new MediaRecorder writes its own container header. Only concatenate slices of the same clip.
    const clips = sql<Clip>(
      "SELECT clip AS key,type,sum(length(data)) AS size FROM huddle_audio WHERE huddle=? GROUP BY clip ORDER BY min(seq)",
      call.id,
    );
    const files: FileRef[] = [];
    for (const { key, type, size } of clips) {
      const body = new Uint8Array(size);
      let offset = 0;
      for (const { data } of sql<{ data: ArrayBuffer }>(
        "SELECT data FROM huddle_audio WHERE huddle=? AND clip=? ORDER BY seq", call.id, key,
      )) {
        body.set(new Uint8Array(data), offset);
        offset += data.byteLength;
      }
      const name = `Huddle-${call.id.slice(0, 8)}${clips.length > 1 ? "-" + (files.length + 1) : ""}.${type === "audio/mp4" ? "m4a" : "webm"}`;
      await bucket.put(`${space}/${key}`, body, { customMetadata: { type, name } });
      files.push({ key, name, type, size });
    }
    // Posting on behalf of the starter must not clear their unread messages.
    // Split long recordings into batches of 10 clips instead of dropping audio.
    const posted = [];
    for (let i = 0; i < files.length; i += 10) {
      const part = i / 10;
      const clientId = part === 0 ? call.id : `${call.id}:${part}`;
      const existing = this.store.duplicate(call.author, clientId);
      if (existing) continue;
      const chunk = files.slice(i, i + 10);
      posted.push(this.store.post({
        channel: call.channel, author: call.author, clientId, origin: "human",
        text: files.length > 10 ? `Huddle recording (part ${part + 1})` : "Huddle recording",
        files: chunk, card: null, at: now(),
      }, false));
    }
    sql("DELETE FROM huddle_audio WHERE huddle=?", call.id);
    sql("DELETE FROM huddles WHERE id=?", call.id);
    return posted;
  }
}
