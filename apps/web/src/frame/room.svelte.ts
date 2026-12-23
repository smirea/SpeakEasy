import { photoUrl, type FrameAct, type FrameMessage, type FrameState, type Leg, type ListItem, type Point, type VoteLevel } from "@repo/shared";
import type { BlockHost } from "../lib/blocks/host.ts";

/** Stands in for the app's room inside a frame: it shows what the app sent, and passes on what someone does. */
export class FrameRoom implements BlockHost {
  readonly framed = true;
  private state = $state.raw<FrameState>();
  private act: (value: FrameAct) => void;
  private asked = 0;
  private waiting = new Map<number, (legs: (Leg | null)[]) => void>();
  constructor() {
    const connect = (window as unknown as Record<symbol, (receive: (message: FrameMessage) => void) => (value: FrameAct) => void>)[Symbol.for("speakeasy.blocks")];
    this.act = connect(message => {
      if (message.type === "state") this.state = message.value;
      else this.waiting.get(message.ask)?.(message.value);
    });
  }
  ready = $derived(!!this.state);
  user = $derived(this.state?.user ?? "");
  trip = $derived(this.state?.trip);
  polls = {};
  currency = $derived(this.state?.currency ?? "");
  distance = $derived(this.state?.distance ?? "");
  temperature = $derived(this.state?.temperature ?? "");
  rates = $derived(this.state?.rates ?? null);
  private members = $derived(new Map(this.state?.members.map(member => [member.id, member])));
  member(id: string) {
    return this.members.get(id) ?? { id, name: "Member", handle: "member", kind: "human" as const };
  }
  /** Pictures of people arrive as data. */
  fileUrl = (key: string) => key;
  photo = (source: string) => photoUrl(source, key => `/api/photo/${this.state?.space}/${key}`, url => url);
  vote = (item: ListItem, level: VoteLevel | null) => this.act({ op: "vote", item: item.id, level });
  setItemState = (item: ListItem, state: ListItem["state"]) => this.act({ op: "state", item: item.id, state });
  setItemDone = (item: ListItem, done: boolean) => this.act({ op: "done", item: item.id, done });
  toggleUnitPreference = (kind: "currency" | "distance" | "temperature", code: string) => this.act({ op: "unit", kind, code });
  open = (item: ListItem) => this.act({ op: "open", item: item.id });
  legs = (points: Point[]) => {
    const ask = ++this.asked;
    this.act({ op: "legs", ask, points: points.map(({ lat, lng }) => ({ lat, lng })) });
    return new Promise<(Leg | null)[]>(resolve => this.waiting.set(ask, resolve));
  };
}
