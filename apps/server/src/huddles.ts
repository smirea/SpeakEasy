import { maxFile, type FileRef, type Huddle, type Participant } from "@repo/shared";
import type { Store } from "./store.ts";

type Call = { id: string; channel: string; author: string; recorder: string | null };
type Clip = { key: string; type: string; size: number };

export class Huddles {
  constructor(private store: Store) {}

  live(channel: string) {
    return this.store.sql<Call>("SELECT * FROM huddles WHERE channel=? AND ended IS NULL", channel)[0];
  }

  // The roster lives on sockets. Only the recording decision and buffered audio must survive hibernation.
  reconcile(rosters: Map<string, Participant[]>) {
    const { sql, now } = this.store;
    const active: Record<string, Huddle> = {};
    for (const call of sql<Call>("SELECT * FROM huddles WHERE ended IS NULL")) {
      if (rosters.has(call.channel)) continue;
      if (call.recorder) sql("UPDATE huddles SET ended=? WHERE id=?", now(), call.id);
      else sql("DELETE FROM huddles WHERE id=?", call.id);
    }
    for (const [channel, participants] of rosters) {
      let call = this.live(channel);
      const first = participants[0];
      if (!call) {
        call = { id: crypto.randomUUID(), channel, author: first.member, recorder: first.peer };
        sql("INSERT INTO huddles(id,channel,author,recorder) VALUES(?,?,?,?)", call.id, channel, first.member, first.peer);
      } else if (call.recorder && !participants.some(p => p.peer === call.recorder)) {
        call.recorder = first.peer;
        sql("UPDATE huddles SET recorder=? WHERE id=?", first.peer, call.id);
      }
      active[channel] = { id: call.id, recorder: call.recorder, participants };
    }
    return active;
  }

  stopSaving(channel: string) {
    const call = this.live(channel);
    if (!call?.recorder) return;
    this.store.sql("UPDATE huddles SET recorder=NULL WHERE id=?", call.id);
    this.store.sql("DELETE FROM huddle_audio WHERE huddle=?", call.id);
  }

  append(channel: string, peer: string, clip: Clip, data: ArrayBuffer) {
    const call = this.live(channel);
    if (call?.recorder !== peer || !data.byteLength || data.byteLength > 1024 * 1024 || clip.size + data.byteLength > maxFile)
      return false;
    this.store.sql("INSERT INTO huddle_audio(huddle,clip,type,data) VALUES(?,?,?,?)", call.id, clip.key, clip.type, data);
    return true;
  }

  pending() {
    return this.store.sql<Call>("SELECT * FROM huddles WHERE ended IS NOT NULL ORDER BY ended LIMIT 1")[0];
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
