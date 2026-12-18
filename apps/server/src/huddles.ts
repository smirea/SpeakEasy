import { huddleReconnectMs, maxFile, type FileRef, type Huddle, type Participant } from "@repo/shared";
import type { Store } from "./store.ts";

type Call = { id: string; channel: string; author: string; saving: number; recorder: string | null };
type Clip = { key: string; type: string; size: number };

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
        call = { id: crypto.randomUUID(), channel, author: participants[0].member, saving: 1, recorder: first };
        sql("INSERT INTO huddles(id,channel,author,recorder) VALUES(?,?,?,?)", call.id, channel, call.author, call.recorder);
      } else if (call.saving && !eligible.some(p => p.peer === call.recorder) && first !== call.recorder) {
        call.recorder = first;
        sql("UPDATE huddles SET recorder=? WHERE id=?", first, call.id);
      }
      active[channel] = { id: call.id, saving: !!call.saving, recorder: call.recorder, participants };
    }
    return active;
  }

  stopSaving(channel: string) {
    const call = this.live(channel);
    if (!call?.saving) return;
    this.store.sql("UPDATE huddles SET saving=0, recorder=NULL WHERE id=?", call.id);
    this.store.sql("DELETE FROM huddle_audio WHERE huddle=?", call.id);
  }

  append(channel: string, peer: string, clip: Clip, data: ArrayBuffer) {
    const call = this.live(channel);
    if (call?.recorder !== peer || !data.byteLength || data.byteLength > 1024 * 1024 || clip.size + data.byteLength > maxFile)
      return false;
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
    const message = files.length ? this.store.post({
      channel: call.channel, author: call.author, clientId: call.id, origin: "human",
      text: "Huddle recording", files, card: null, at: now(),
    }, false) : undefined;
    sql("DELETE FROM huddle_audio WHERE huddle=?", call.id);
    sql("DELETE FROM huddles WHERE id=?", call.id);
    return message;
  }
}
