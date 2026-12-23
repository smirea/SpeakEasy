import { itemMark } from "@repo/shared";
import type { Artifact, DistanceUnit, ItemState, Leg, ListItem, Member, Point, Polls, Rates, TemperatureUnit, Trip, VoteLevel } from "@repo/shared";

/**
 * What the views of a document need from around them. The app gives them its room. A frame gives them what the app sent
 * it, so the same components draw inside an agent's own HTML.
 */
export type BlockHost = {
  /** Inside an agent's HTML, where nothing can cover the app or ask for the person's position. */
  framed?: true;
  user: string;
  trip: Trip | undefined;
  polls: Polls;
  currency: string;
  distance: DistanceUnit | "";
  temperature: TemperatureUnit | "";
  rates: Rates | null;
  member(id: string): Member;
  fileUrl(key: string): string;
  /** The address of an item's or a page's picture. `cover` keeps it for reading without a connection. */
  photo(source: string, cover?: boolean): string;
  vote(item: ListItem, level: VoteLevel | null): unknown;
  setItemState(item: ListItem, state: ItemState): unknown;
  setItemDone(item: ListItem, done: boolean): unknown;
  toggleUnitPreference(kind: "currency" | "distance" | "temperature", code: string): unknown;
  /** Shows everything about an item. */
  open(item: ListItem): void;
  /** Asks when to go. Only the app itself can. */
  plan?(item: ListItem): void;
  /** How to get between these stops, one after the other. A stretch nobody would walk or drive has none. */
  legs(points: Point[]): Promise<(Leg | null)[]>;
};
/** Where a document is, which decides how much room its blocks take. */
export type Place = { page?: Artifact; onDraft?: (text: string) => void };

/** Colors that tell groups and series apart, always in this order. */
export const seriesColor = (index: number) => `var(--series-${(index % 6) + 1})`;
export const memberName = (room: BlockHost) => (id: string) => room.member(id).name;
/** With neither a picture nor a fact to stand in for it, its type needs only a narrow strip. */
export const slim = (item?: ListItem) => !item?.photo && !(item && itemMark(item));
