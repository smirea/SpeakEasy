import type { Member } from "./index.ts";
import type { ItemState, ListItem, Rates, Trip, VoteLevel } from "./trip.ts";
import type { DistanceUnit, TemperatureUnit, TimeFormat } from "./units.ts";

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
  timeFormat: TimeFormat | "";
  rates: Rates | null;
};
/** What someone did inside a frame. */
export type FrameAct =
  | { op: "vote"; item: string; level: VoteLevel | null }
  | { op: "state"; item: string; state: ItemState }
  | { op: "done"; item: string; done: boolean }
  | { op: "open"; item: string }
  | { op: "unit"; kind: "currency" | "distance" | "temperature" | "timeFormat"; code: string };
export type FrameMessage = { type: "state"; value: FrameState };

/** Booking numbers, notes such as a door code, attachments and the history stay out of frames, which run code of their own. */
export function frameTrip({ lists, unlisted, seen, dates, proposals }: Trip): Trip {
  const bare = (item: ListItem): ListItem => ({ ...item, refs: undefined, plans: item.plans?.map(plan => ({ ...plan, ref: undefined, info: undefined })) });
  return { seen, dates, lists: lists.map(list => ({ ...list, items: list.items.map(bare) })), ...(unlisted && { unlisted: unlisted.map(bare) }),
    ...(proposals && { proposals: proposals.map(proposal => ({ ...proposal, ...(proposal.times && { times: { ...proposal.times, ref: undefined, info: undefined } }) })) }) };
}
