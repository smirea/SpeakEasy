import type { Member } from "./index.ts";
import type { ItemState, ListItem, Rates, Trip, VoteLevel } from "./trip.ts";
import type { DistanceUnit, TemperatureUnit } from "./units.ts";
import type { Leg, Point } from "./views.ts";

/** What an agent's HTML gets to draw live blocks from. The app sends it again after every change. */
export type FrameState = {
  user: string;
  space: string;
  /** Pictures come along as small data URLs, since a frame can't open the app's files. */
  members: Member[];
  trip?: Trip;
  currency: string;
  distance: DistanceUnit | "";
  temperature: TemperatureUnit | "";
  rates: Rates | null;
};
/** What someone did inside a frame. */
export type FrameAct =
  | { op: "vote"; item: string; level: VoteLevel | null }
  | { op: "state"; item: string; state: ItemState }
  | { op: "done"; item: string; done: boolean }
  | { op: "open"; item: string }
  | { op: "unit"; kind: "currency" | "distance" | "temperature"; code: string }
  | { op: "legs"; ask: number; points: Point[] };
export type FrameMessage =
  | { type: "state"; value: FrameState }
  | { type: "legs"; ask: number; value: (Leg | null)[] };

/** Booking numbers and the history stay out of frames, which run code of their own. */
export function frameTrip({ lists, unlisted, seen, dates }: Trip): Trip {
  const bare = (item: ListItem): ListItem => (item.plans ? { ...item, plans: item.plans.map(plan => ({ ...plan, ref: undefined })) } : item);
  return { seen, dates, lists: lists.map(list => ({ ...list, items: list.items.map(bare) })), ...(unlisted && { unlisted: unlisted.map(bare) }) };
}
