import { metersBetween, type Point } from "./geo.ts";
import { formatMinutes, itemType, weekdays, type ItemDetails, type Weekday } from "./itemTypes.ts";
import type { List, ListItem, Trip } from "./trip.ts";
import { rankListItems, voteWeights } from "./trip.ts";
import { clockAt, clockIn, momentAt, zoneCity, zoneGap, zoneShort } from "./zones.ts";
import { formatClock, formatClockText, type TimeFormat } from "./units.ts";

/** `YYYY-MM-DD` and `HH:MM` at the place itself, so nothing shifts with the reader's time zone. */
export type PlanTimes = {
  date: string;
  /** The last date. For a stay it is the morning people check out. */
  end?: string;
  time?: string;
  /** Earlier than `time` when it runs past midnight. */
  endTime?: string;
};
/** One time an item is on the itinerary. */
export type Plan = PlanTimes & {
  id: string;
  /** Set in stone. Changing it takes a deliberate yes. */
  confirmed?: true;
  /** Ticket, booking or confirmation number. */
  ref?: string;
  /** What people need to know then, in Markdown: where to meet, what is still to pay, a door code, what to bring. */
  info?: string;
  /** The time zone of `time`, when it isn't the place's own. A flight has one at each end. */
  zone?: string;
  /** The time zone of `endTime`, where a flight lands. */
  endZone?: string;
  by: string;
  at: number;
};
/** The first and last day, with when it starts and ends on them if anyone said. */
export type TripDates = { start: string; end: string; startTime?: string; endTime?: string };
export type LogEntry = {
  n: number;
  at: number;
  by: string;
  action:
    | "dates" | "schedule" | "move" | "confirm" | "reopen" | "ref" | "info" | "zone" | "remove" | "attach" | "detach"
    // What happens to a list rather than to the itinerary. These carry the list's name.
    | "add" | "edit" | "move-item" | "merge" | "restore" | "pick" | "backup" | "unpick" | "done" | "undone" | "trash" | "delete" | "vote"
    | "add-list" | "edit-list" | "delete-list" | "restore-list";
  name?: string;
  item?: string;
  /** The name of the list it happened on. */
  list?: string;
  /** Whom an agent voted for. */
  member?: string;
  /** Whether it was set in stone when it changed. */
  confirmed?: true;
  before?: string;
  after?: string;
};

const dayMs = 86_400_000;
const utc = (date: string) => Date.parse(date + "T00:00:00Z");
/** This century or the next. Counting days near the year 9999 would run past four digits. */
export function isDate(text: string) {
  return /^2[01]\d{2}-\d{2}-\d{2}$/.test(text) && Number.isFinite(utc(text)) && new Date(utc(text)).toISOString().startsWith(text);
}
export function addDays(date: string, days: number) {
  return new Date(utc(date) + days * dayMs).toISOString().slice(0, 10);
}
export function daysBetween(from: string, to: string) {
  return Math.round((utc(to) - utc(from)) / dayMs);
}
/** The date where this person is now. */
export const localDate = (now = new Date()) => clockIn(undefined, now.getTime()).date;
export function weekday(date: string) {
  return weekdays[(new Date(utc(date)).getUTCDay() + 6) % 7];
}

const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const dayNames = { mon: "Mon", tue: "Tue", wed: "Wed", thu: "Thu", fri: "Fri", sat: "Sat", sun: "Sun" };
export function dateParts(date: string) {
  return { weekday: dayNames[weekday(date)], month: months[Number(date.slice(5, 7)) - 1], day: Number(date.slice(8)) };
}
export function formatDay(date: string) {
  const parts = dateParts(date);
  return `${parts.weekday}, ${parts.month} ${parts.day}`;
}
export function formatRange(start: string, end: string) {
  const from = dateParts(start), to = dateParts(end);
  if (start === end) return formatDay(start);
  return `${from.month} ${from.day}–${from.month === to.month ? "" : to.month + " "}${to.day}`;
}
export function formatTimes(plan: Pick<PlanTimes, "time" | "endTime">, timeFormat?: TimeFormat | "") {
  if (!plan.time) return "";
  const start = formatClock(plan.time, timeFormat);
  return plan.endTime ? `${start}–${formatClock(plan.endTime, timeFormat)}` : start;
}
export function formatPlan(plan: PlanTimes, timeFormat?: TimeFormat | "") {
  const day = plan.end && plan.end !== plan.date ? formatRange(plan.date, plan.end) : formatDay(plan.date);
  return [day, formatTimes(plan, timeFormat)].filter(Boolean).join(" · ");
}
/** The travel dates in one line, with their times. */
export function formatDates({ start, end, startTime, endTime }: TripDates, timeFormat?: TimeFormat | "") {
  if (!startTime && !endTime) return formatRange(start, end);
  const at = (date: string, time?: string) => `${dateParts(date).month} ${dateParts(date).day}${time ? ` ${formatClock(time, timeFormat)}` : ""}`;
  return `${at(start, startTime)} – ${at(end, endTime)}`;
}
/** What goes under the travel dates. */
export function tripLength({ start, end, startTime, endTime }: TripDates, timeFormat?: TimeFormat | "") {
  const nights = daysBetween(start, end);
  return [
    `${nights + 1} day${nights ? "s" : ""}`, nights && `${nights} night${nights === 1 ? "" : "s"}`,
    startTime && `starts ${formatClock(startTime, timeFormat)}`, endTime && `ends ${formatClock(endTime, timeFormat)}`,
  ].filter(Boolean).join(" · ");
}
export function countNights(plan: PlanTimes) {
  return plan.end ? daysBetween(plan.date, plan.end) : 0;
}

export type PlanPatch = { [K in keyof PlanTimes]?: PlanTimes[K] | null };
const clock = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
const toClock = (minutes: number) =>
  [Math.floor(minutes / 60) % 24, minutes % 60].map(part => String(part).padStart(2, "0")).join(":");

/** Moves a plan. It keeps its length unless the patch says otherwise, and a stay always has a night. */
export function movePlan(from: PlanTimes | undefined, patch: PlanPatch, type: string | undefined): PlanTimes {
  const { span } = itemType(type);
  const date = patch.date ?? from?.date ?? "";
  const pick = <K extends "end" | "time" | "endTime">(key: K) =>
    patch[key] === null ? undefined : (patch[key] ?? from?.[key]);
  let end = pick("end"), endTime = pick("endTime");
  const time = pick("time");
  if (from?.end && patch.end === undefined) end = addDays(date, daysBetween(from.date, from.end));
  if (from?.time && from.endTime && time && patch.endTime === undefined)
    endTime = toClock((clock(time) + clock(from.endTime) - clock(from.time) + 1440) % 1440);
  if (span === "nights" && !end) end = addDays(date, 1);
  if (end === date && span !== "nights") end = undefined;
  return { date, ...(end && { end }), ...(time && { time }), ...(time && endTime && { endTime }) };
}

/** What a plan says besides when it is and whether that is final. */
export const planNotes = ({ ref, info, zone, endZone }: Partial<Plan>) =>
  ({ ...(ref && { ref }), ...(info && { info }), ...(zone && { zone }), ...(endZone && { endZone }) });

export type Entry = {
  plan: Plan;
  item: ListItem;
  list?: List;
  /** The time zones it starts and ends in, once anything on the trip has one. */
  zone?: string;
  endZone?: string;
  /** A later day of something that started before. */
  continues?: true;
  /** Why this may not work, such as a museum that is closed that day. */
  warnings: string[];
};
/** One line of a day. A stay arrives, stays each night and departs. Everything else is an event. */
export type Row = {
  entry: Entry;
  kind: "event" | "arrive" | "night" | "depart";
  time?: string;
  /** Other stays for the same night, so people are still choosing. Later nights name only the ones that start then. */
  rivals: Row[];
};
export type Day = {
  date: string;
  /** The time zone people are in that day. */
  zone?: string;
  outside: boolean;
  cities: Entry[];
  /** In the order they happen. Things without a time come first. */
  rows: Row[];
  /** Other nights have a stay and this one doesn't. */
  noStay: boolean;
};
/** A stay or city across the days it covers, by index into `days`. `to` is the first day it no longer has. */
export type Bar = { entry: Entry; from: number; to: number; rivals: Entry[] };
export type Itinerary = {
  days: Day[];
  stays: Bar[];
  cities: Bar[];
  total: number;
  confirmed: number;
  /** Things with no date yet: picks first, then the ones people want most. */
  waiting: { item: ListItem; list?: List }[];
};

export function allItems(trip: Trip): { item: ListItem; list?: List }[] {
  return [
    ...trip.lists.flatMap(list => list.items.map(item => ({ item, list }))),
    ...(trip.unlisted ?? []).map(item => ({ item })),
  ];
}
export function findItem(trip: Trip | undefined, id: string) {
  return trip && id ? allItems(trip).find(({ item }) => item.id === id) : undefined;
}
export function countPlans(trip: Trip) {
  return allItems(trip).filter(({ item }) => !item.trashed).reduce((sum, { item }) => sum + (item.plans?.length ?? 0), 0);
}
export function openDays(item: { details?: ItemDetails; open?: ListItem["open"] }): readonly string[] | undefined {
  const days = item.details?.days;
  if (Array.isArray(days) && days.length) return days;
  const known = Object.keys(item.open ?? {});
  return known.length ? known : undefined;
}
/** Why something can't be done on a date, or nothing. */
export function closedOn(item: Pick<ListItem, "details" | "open">, date: string) {
  const open = openDays(item);
  return open && !open.includes(weekday(date)) ? `Closed on ${dayNames[weekday(date)]}` : undefined;
}
/** Its hours on one day of the week, such as `08:00–17:00`. Nothing means closed. What someone wrote goes before its listing, as for the days. */
export function weekdayHours(item: Pick<ListItem, "details" | "open">, day: Weekday, timeFormat?: TimeFormat | "") {
  const days = openDays(item);
  if (days && !days.includes(day)) return;
  const raw = (item.details?.hours as string | undefined) ?? item.open?.[day] ?? (days && "open");
  return raw ? formatClockText(raw, timeFormat) : raw;
}
export const hoursOn = (item: Pick<ListItem, "details" | "open">, date: string, timeFormat?: TimeFormat | "") =>
  weekdayHours(item, weekday(date), timeFormat);
const spans = (hours: string | undefined) => [...(hours ?? "").matchAll(/(\d{1,2}:\d{2})\s*[–-]\s*(\d{1,2}:\d{2})/g)].map(([, from, to]) => {
  const open = clock(from.padStart(5, "0")), close = clock(to.padStart(5, "0"));
  return { from, to, open, close: close > open ? close : close + 1440 };
});
/** When it is open from midnight of a date on, in minutes. What starts the evening before or goes on past midnight counts too. */
function openings(item: Pick<ListItem, "details" | "open">, date: string) {
  const all: ReturnType<typeof spans> = [];
  for (const by of [-1, 0, 1]) {
    const day = addDays(date, by);
    if (closedOn(item, day)) continue;
    for (const span of spans(hoursOn(item, day))) {
      const next = { ...span, open: span.open + by * 1440, close: span.close + by * 1440 }, last = all.at(-1);
      // Open around the clock is one long stretch.
      if (last && next.open - last.close <= 1) all[all.length - 1] = { ...last, to: next.to, close: next.close };
      else all.push(next);
    }
  }
  return all;
}
/** Why a visit doesn't work: closed that day or at that time. Hours written any other way than `09:00–17:00` say nothing. */
export function shutAt(item: Pick<ListItem, "details" | "open">, date: string, time?: string, endTime?: string) {
  const closed = closedOn(item, date);
  if (!time) return closed;
  const known = openings(item, date), at = clock(time), open = known.find(span => at >= span.open && at < span.close);
  if (open) {
    const until = endTime ? clock(endTime) + (clock(endTime) <= at ? 1440 : 0) : at;
    return until > open.close ? `Closes at ${open.to}` : undefined;
  }
  if (closed) return closed;
  const today = known.filter(span => span.open >= 0 && span.open < 1440);
  if (!today.length) return;
  const next = today.find(span => span.open > at);
  return next ? `Opens at ${next.from}` : `Closes at ${today.at(-1)!.to}`;
}
export const located = (item?: ListItem): Point | undefined =>
  item?.lat !== undefined && item.lng !== undefined ? { lat: item.lat, lng: item.lng } : undefined;
/** The same times, whatever order their fields were written in. */
export function sameTimes(a: PlanTimes, b: PlanTimes) {
  return a.date === b.date && a.end === b.end && a.time === b.time && a.endTime === b.endTime;
}

const detailTime = (item: ListItem, key: string) => item.details?.[key] as string | undefined;
const starts = ({ plan, zone }: Entry) => momentAt(zone, plan.date, plan.time);
/** Something without an end lasts as long as its type says, or else a minute, so two things at 19:00 still clash. */
function finish(entry: Entry) {
  const { plan, item, endZone } = entry, from = starts(entry);
  if (!plan.endTime) return from + (Number(item.details?.duration) || 1);
  if (plan.end) return Math.max(momentAt(endZone, plan.end, plan.endTime), from + 1);
  // Tickets leave the date out. Across the date line it can be two days later there, or the day before.
  let by = -1;
  while (momentAt(endZone, addDays(plan.date, by), plan.endTime) <= from) by++;
  return momentAt(endZone, addDays(plan.date, by), plan.endTime);
}
/** The day something ends on where it ends, which its times leave out when that is only past midnight. */
export function endDate(entry: Entry) {
  const { plan, endZone } = entry;
  return plan.end || !plan.time || !plan.endTime ? plan.end ?? plan.date : clockAt(endZone, finish(entry)).date;
}
/** Whether people have to set their watch between its start and its end. */
export const changesClock = (entry: Entry) =>
  zoneGap(entry.zone, entry.endZone, entry.plan.date, entry.plan.time) !== 0 || zoneGap(entry.zone, entry.endZone, endDate(entry), entry.plan.endTime) !== 0;
/** What its times are called where it starts and where it ends. */
export const startZone = ({ plan, zone }: Entry) => (zone ? zoneShort(zone, plan.date, plan.time) : "");
export const landZone = (entry: Entry) => (entry.endZone ? zoneShort(entry.endZone, endDate(entry), entry.plan.endTime) : "");
/** Its times, each with its zone where that isn't the one the day is in. */
export function entryTimes(entry: Entry, day?: string, timeFormat?: TimeFormat | "") {
  const { plan, zone, endZone } = entry, crosses = !!plan.endTime && changesClock(entry);
  if (!plan.time) return "";
  const mark = (name: string) => (name ? " " + name : "");
  return formatClock(plan.time, timeFormat) + (crosses || (!plan.endTime && zoneGap(day, zone, plan.date, plan.time)) ? mark(startZone(entry)) : "")
    + (plan.endTime ? `–${formatClock(plan.endTime, timeFormat)}${crosses || zoneGap(day, endZone, plan.date, plan.time) ? mark(landZone(entry)) : ""}` : "");
}
export type PlanEnd = { time?: string; date: string; label: string; zone?: string };
/** Where and when something starts and ends, for what takes people somewhere else or lasts for days. */
export function planEnds(entry: Entry): [PlanEnd, PlanEnd] | undefined {
  const { plan, item: { type, details }, zone, endZone } = entry;
  if (!(type === "travel" && (plan.endTime || details?.to)) && !plan.end) return;
  const crosses = changesClock(entry), nights = itemType(type).span === "nights";
  const end = (time: string | undefined, date: string, label: string, place: unknown, at: string | undefined, name: string): PlanEnd => ({
    ...(time && { time }), date, label: nights ? label : String(place ?? "") || (crosses && at ? zoneCity(at) : ""), ...(crosses && name && { zone: name }),
  });
  return [
    end(plan.time ?? (nights ? details?.checkIn as string : undefined), plan.date, "Check in", details?.from, zone, startZone(entry)),
    end(plan.endTime ?? (nights ? details?.checkOut as string : undefined), endDate(entry), "Check out", details?.to, endZone, landZone(entry)),
  ];
}
/** What the times of a plan say already, so its facts needn't. */
export const saidByTimes = (entries: Entry[], label: string) =>
  !!entries.length && ["Check-in", "Check-out", ...(entries.some(planEnds) ? ["From", "To"] : [])].includes(label);
/** The times of an item in order, the one to look at first: the one asked for, or else the next. */
export function planOrder(view: Itinerary, item: ListItem, today: string, asked?: string) {
  const entries = entriesOf(view);
  const found = (item.plans ?? []).flatMap(plan => entries.get(plan.id) ?? []).sort((a, b) => a.plan.date.localeCompare(b.plan.date));
  const first = found.find(({ plan }) => plan.id === asked) ?? found.find(entry => endDate(entry) >= today) ?? found[0];
  return first ? [first, ...found.filter(entry => entry !== first)] : [];
}
/** The likeliest of several: confirmed, then picked, then what was scheduled first. */
const rank = ({ plan, item }: Entry) => (plan.confirmed ? 0 : item.state === "pick" ? 1 : item.state === "backup" ? 3 : 2);
const likeliest = (a: Entry, b: Entry) => rank(a) - rank(b) || a.plan.at - b.plan.at;
/** Without travel dates, a plan far from the rest would otherwise fill the page with empty days. */
const longestGap = 31;

/**
 * The zone of each day, and of each thing on it. It comes from where people sleep, or else the city or the last place
 * they go that day, and stays the same until something says otherwise.
 */
function findZones(days: string[], events: Entry[], cities: Entry[], stayOn: (date: string) => Entry | undefined, fallback?: string) {
  const own = ({ plan, item }: Entry) => plan.zone ?? (item.type === "travel" ? undefined : item.zone);
  const zones = new Map<string, string | undefined>(), before = new Map<string, string | undefined>(), alone = new Set<string>();
  const byDate = Map.groupBy(events.toSorted((a, b) => (a.plan.time ?? "").localeCompare(b.plan.time ?? "")), ({ plan }) => plan.date);
  let here: string | undefined;
  for (const date of days) {
    const stay = stayOn(date), city = cities.findLast(({ plan }) => plan.date <= date && date <= (plan.end ?? plan.date));
    const today = byDate.get(date) ?? [], trips = today.filter(({ item }) => item.type === "travel");
    // Whoever flies to another zone than the bed everyone has that night goes alone, unless they fly on from there.
    const bed = stay && (own(stay) ?? (stay.plan.date < date ? here : undefined));
    trips.forEach(({ plan }, i) => {
      if (bed && plan.endZone && zoneGap(plan.endZone, bed, date) && !trips.slice(i + 1).some(({ plan: next }) => !zoneGap(plan.endZone, next.zone, date))) alone.add(plan.id);
    });
    const landed = trips.findLast(({ plan }) => plan.endZone && !alone.has(plan.id))?.plan.endZone;
    before.set(date, here);
    const zone = (stay && own(stay)) ?? (city && own(city)) ?? today.filter(entry => entry.item.type !== "travel").map(own).findLast(Boolean) ?? here ?? trips.find(({ plan }) => plan.zone)?.plan.zone ?? landed;
    zones.set(date, zone);
    here = landed ?? zone;
  }
  const first = [...zones.values()].find(Boolean) ?? fallback;
  for (const date of days) {
    const zone = zones.get(date) ?? first;
    zones.set(date, zone);
    const today = byDate.get(date) ?? [];
    // Until people leave, a day they travel on still runs on the time of where they woke up.
    let now = today.some(({ item }) => item.type === "travel") ? before.get(date) ?? zone : zone;
    for (const entry of today) {
      entry.zone = own(entry) ?? now;
      const past = entry.plan.end ?? (entry.plan.endTime && entry.plan.time && entry.plan.endTime < entry.plan.time ? addDays(date, 1) : date);
      entry.endZone = entry.plan.endZone ?? (entry.item.type === "travel" ? zones.get(past) ?? zone : entry.zone);
      if (entry.item.type === "travel" && !alone.has(entry.plan.id)) now = entry.endZone;
    }
  }
  for (const entry of cities) entry.zone = entry.endZone = own(entry) ?? zones.get(entry.plan.date);
  return zones;
}
/** The date and time at a place. */
export type Now = { date: string; time: string; zone?: string };
/** Travel that takes everyone to another zone, in the order it leaves. A friend who flies in or out alone doesn't move the rest. */
function legsOf({ days }: Itinerary) {
  const travel = days.flatMap(day => day.rows.filter(({ entry }) => entry.item.type === "travel" && entry.plan.time && !entry.continues).map(({ entry }) => entry))
    .sort((a, b) => starts(a) - starts(b));
  return travel.filter(entry => {
    const { plan, endZone } = entry, next = days.find(day => day.date > plan.date), lands = finish(entry);
    return changesClock(entry) && (!next || !zoneGap(next.zone, endZone, next.date)
      || travel.some(other => starts(other) >= lands && starts(other) - lands < 1440 && !zoneGap(other.zone, endZone, other.plan.date)));
  });
}
/**
 * The date and time at the part of the trip people are on, or will start on, whatever time it is where they are reading
 * this. They stay on the time of where they are until they leave, even once it is already the next day where they are going.
 */
export function placeNow(view: Itinerary | undefined, at = Date.now()): Now {
  const days = view?.days ?? [], legs = view ? legsOf(view) : [], now = at / 60_000;
  const last = legs.findLast(leg => starts(leg) <= now), next = legs.find(leg => starts(leg) > now);
  const day = days.findLast(day => day.zone && (!next || day.date < next.plan.date) && clockIn(day.zone, at).date >= day.date);
  const zone = last && (!day || last.plan.date >= day.date) ? last.endZone
    : day?.zone ?? (next && next.plan.date === days[0].date ? next.zone : days[0]?.zone);
  return { ...clockIn(zone, at), ...(zone && { zone }) };
}

export function itinerary(trip: Trip): Itinerary {
  const { dates } = trip;
  const things = allItems(trip).filter(({ item }) => !item.trashed);
  const entries: Entry[] = things.flatMap(({ item, list }) =>
    (item.plans ?? []).map(plan => ({ plan, item, list, warnings: [] })));
  const spanOf = (entry: Entry) => itemType(entry.item.type).span;
  const lastDate = (entry: Entry) => entry.plan.end ?? entry.plan.date;
  /** Travel is still on the day it arrives. A late night out needs no line on the next one. */
  const isOn = (entry: Entry, date: string) => entry.plan.date === date || (entry.plan.date < date && date <= (entry.item.type === "travel" ? endDate(entry) : lastDate(entry)));

  const covered = new Set<string>();
  const cover = (from: string, to: string) => {
    for (let date = from; date <= to; date = addDays(date, 1)) covered.add(date);
  };
  if (dates) cover(dates.start, dates.end);
  for (const entry of entries) cover(entry.plan.date, lastDate(entry));
  const known = [...covered].sort();
  if (!dates) known.slice(1).forEach((date, i) => {
    if (daysBetween(known[i], date) <= longestGap) cover(known[i], date);
  });

  const events = entries.filter(entry => spanOf(entry) === "day");
  const nights = entries.filter(entry => spanOf(entry) === "nights").sort(likeliest);
  const cities = entries.filter(entry => spanOf(entry) === "range").sort((a, b) => a.plan.date.localeCompare(b.plan.date) || likeliest(a, b));
  const dayList = [...covered].sort();
  const sleeping = (date: string) => nights.filter(({ plan }) => plan.date <= date && date < lastDate({ plan } as Entry));
  const zones = findZones(dayList, events, cities, date => sleeping(date)[0], trip.zone);
  for (const entry of nights) entry.zone = entry.endZone = entry.plan.zone ?? entry.item.zone ?? zones.get(entry.plan.date);
  for (const entry of events) {
    const { plan, item } = entry;
    const closed = shutAt(item, plan.date, plan.time, plan.endTime);
    if (closed) entry.warnings.push(closed);
    if (!plan.time) continue;
    const clash = events.find(other => other !== entry && other.plan.time &&
      Math.max(starts(entry), starts(other)) < Math.min(finish(entry), finish(other)));
    if (clash) entry.warnings.push(`Overlaps ${clash.item.name}`);
  }
  /** Someone who flies the night before is on their way, not outside the trip. */
  const onTheWay = (entry: Entry) => !!dates && entry.item.type === "travel" && entry.plan.date <= dates.end && endDate(entry) >= dates.start;
  if (dates) for (const entry of entries) {
    if (!onTheWay(entry) && (entry.plan.date < dates.start || lastDate(entry) > dates.end)) entry.warnings.push("Outside the travel dates");
  }

  /** A stay on one of its nights, with its own times. */
  const staying = (entry: Entry, date: string, rivals: Entry[] = []): Row => ({
    entry, rivals: rivals.map(rival => staying(rival, date)),
    ...(entry.plan.date === date ? { kind: "arrive", time: entry.plan.time ?? detailTime(entry.item, "checkIn") } : { kind: "night" }),
  });
  const days = dayList.map((date): Day => {
    const outside = !!dates && (date < dates.start || date > dates.end) && !events.some(entry => entry.plan.date === date && onTheWay(entry));
    const [stay, ...rivals] = sleeping(date);
    const [left] = sleeping(addDays(date, -1));
    const rows: Row[] = events.filter(entry => isOn(entry, date)).map(entry =>
      entry.plan.date === date ? { entry, kind: "event", time: entry.plan.time, rivals: [] }
        : { entry: { ...entry, continues: true }, kind: "event", rivals: [] });
    if (left && left !== stay && left.plan.end === date)
      rows.push({ entry: left, kind: "depart", time: left.plan.endTime ?? detailTime(left.item, "checkOut"), rivals: [] });
    if (stay?.plan.date === date)
      rows.push(staying(stay, date, rivals));
    // Without a time, people leave a stay before anything else and reach the next one last.
    const place = ({ kind, time }: Row) => (time ? 0 : { depart: -2, event: -1, night: 1, arrive: 1 }[kind]);
    rows.sort((a, b) => place(a) - place(b) || (a.time && b.time ? begins(a, date) - begins(b, date) : 0) || a.entry.plan.at - b.entry.plan.at);
    if (stay && stay.plan.date !== date) rows.push(staying(stay, date, rivals.filter(entry => entry.plan.date === date)));
    return {
      date, outside, rows, ...(zones.get(date) && { zone: zones.get(date) }),
      cities: cities.filter(entry => entry.plan.date <= date && date <= lastDate(entry)),
      // A night in the air or on a sleeper train needs no bed.
      noStay: !!nights.length && !stay && !outside && !events.some(entry => entry.item.type === "travel" && entry.plan.date === date && endDate(entry) > date) && date < (dates?.end ?? dayList.at(-1)!),
    };
  });

  const index = new Map(dayList.map((date, i) => [date, i]));
  const bars = (group: Entry[]) => {
    const placed: Bar[] = [];
    for (const entry of group.toSorted(likeliest)) {
      const from = index.get(entry.plan.date)!, to = index.get(lastDate(entry))!;
      const rival = placed.find(bar => bar.from < Math.max(to, from + 1) && from < Math.max(bar.to, bar.from + 1));
      if (rival) rival.rivals.push(entry);
      else placed.push({ entry, from, to, rivals: [] });
    }
    // The next stay or city starts on the day the last one ends. Whichever is last in a city keeps that day.
    for (const bar of placed) {
      bar.to = Math.max(bar.to, bar.from + 1);
      if (spanOf(bar.entry) === "range" && bar.entry.plan.end && !placed.some(other => other.from === bar.to)) bar.to++;
    }
    return placed.sort((a, b) => a.from - b.from);
  };

  // Once a pick-one list has its winner on the itinerary, the ones that lost no longer wait for a date.
  const waiting = [
    ...(trip.unlisted ?? []).map(item => ({ item })),
    ...trip.lists.flatMap(list => {
      const decided = list.kind === "one" && list.items.some(item => item.state === "pick" && item.plans?.length);
      return decided ? [] : rankListItems(list).map(item => ({ item, list }));
    }),
  ].filter(({ item }) => !item.plans?.length && !item.done && !item.suggested && !item.trashed);
  const score = (item: ListItem) => Object.values(item.votes).reduce((sum, level) => sum + (voteWeights[level] ?? 0), 0);
  const chosen = (item: ListItem) => (item.state === "pick" ? 0 : 1);
  waiting.sort((a, b) => chosen(a.item) - chosen(b.item) || score(b.item) - score(a.item));

  return {
    days, waiting,
    stays: bars(nights),
    cities: bars(cities),
    total: entries.length,
    confirmed: entries.filter(entry => entry.plan.confirmed).length,
  };
}

/** Everything scheduled by its plan's ID, with what its day adds to it. */
export function entriesOf(view: Itinerary) {
  const rows = (row: Row): Entry[] => [row.entry, ...row.rivals.flatMap(rows)];
  return new Map([...view.cities.flatMap(({ entry, rivals }) => [entry, ...rivals]), ...view.days.flatMap(day => day.rows.flatMap(rows)).filter(entry => !entry.continues)]
    .map(entry => [entry.plan.id, entry] as const));
}
/** What happens on one date, without the bed people already have: what the sidebar shows for today. */
export function eventsOn(view: Itinerary, date: string) {
  return view.days.find(day => day.date === date)?.rows.filter(row => row.kind !== "night") ?? [];
}
/** The moment a line of a day with a time starts. */
const begins = ({ entry, time }: Row, date: string) => momentAt(entry.zone, date, time);
/** The moment it is over. What lasts longer than a day counts as over once it started, like what has no length. */
function over(row: Row, date: string) {
  const from = begins(row, date), to = row.kind === "event" ? finish(row.entry) : from + 1;
  return to - from > 1440 ? from + 1 : to;
}
const momentOf = ({ zone, date, time }: Now) => momentAt(zone, date, time);
const ahead = (row: Row, date: string, now: Now) =>
  row.kind !== "night" && !row.entry.continues && (row.time ? over(row, date) > momentOf(now) : date > now.date);
/** What comes next: what is going on, or else the first thing today or on the next day with something. */
export function nextUp(view: Itinerary, now: Now): { date: string; row: Row } | undefined {
  const left = view.days.flatMap(({ date, rows }) => rows.filter(row => ahead(row, date, now)).map(row => ({ date, row })));
  // Over the date line it can be yesterday again before a flight lands.
  return left.find(({ date, row }) => row.time && begins(row, date) <= momentOf(now)) ?? left[0];
}
/** Everything with a time that is still going or still to come today. `starts` and `ends` are like `2027-01-05T23:00`, by the clock in the entry's `zone`. */
export function stopsLeft(view: Itinerary, now: Now) {
  const left = view.days.flatMap(({ date, rows }) => rows.filter(row => row.time && ahead(row, date, now) && (date <= now.date || begins(row, date) <= momentOf(now))).map(row => ({ date, row })));
  return left.sort((a, b) => begins(a.row, a.date) - begins(b.row, b.date)).map(({ date, row }) => {
    const end = clockAt(row.entry.zone, over(row, date));
    return { date, row, starts: `${date}T${row.time}`, ends: `${end.date}T${end.time}` };
  });
}

/** What to show people while they are away: the next thing today or tomorrow, and how soon it is. */
export function upNext(view: Itinerary, now: Now): { date: string; row: Row; soon: string } | undefined {
  const next = nextUp(view, now);
  if (!next || next.date > addDays(now.date, 1)) return;
  const { date, row } = next;
  const left = begins(row, date) - momentOf(now);
  if (date > now.date && !(row.time && left <= 0)) return { ...next, soon: "Tomorrow" };
  return { ...next, soon: left >= 180 ? "Today" : left <= 0 ? "Now" : `In ${formatMinutes(left)}` };
}
/** How many nights in a row have no stay, on the first of them. */
export function nightsWithoutStay({ days }: Itinerary) {
  const runs: Record<string, number> = {};
  let first = "";
  days.forEach((day, i) => {
    if (!day.noStay) first = "";
    else if (first && days[i - 1].date === addDays(day.date, -1)) runs[first]++;
    else runs[(first = day.date)] = 1;
  });
  return runs;
}

/** `at` is when it is open long enough, which may be later than the free time starts. */
export type Idea = { item: ListItem; list?: List; meters: number; at: string };
/** Time nobody has plans for, and what people saved that would fit there. */
export type FreeTime = { from: string; to: string; ideas: Idea[]; /** The line of the day that follows it. */ before?: Row };
const freeDay = [9 * 60, 21 * 60], longEnough = 150, usualVisit = 60, nearby = 3500, ideasShown = 3;
const suits: (string | undefined)[] = ["activity", "food", "place"];
/** The longest free stretch of each day, with saved places that are open then and close to where people will be. */
export function freeTime(trip: Trip, view: Itinerary, now: Now): Record<string, FreeTime> {
  const found: Record<string, FreeTime> = {}, { dates } = trip;
  // What people saved comes before what an agent only mentioned.
  const wanted = [...view.waiting, ...allItems(trip).filter(({ item }) => item.suggested && !item.trashed)]
    .filter(({ item }) => suits.includes(item.type) && item.state !== "backup" && !item.plans?.length && located(item));
  const spots = view.days.flatMap(day => {
    if (day.outside || day.date < now.date) return [];
    const events = day.rows.filter(row => row.kind === "event").map(row => row.entry);
    // Something without a time, or without an end after its last day, could take all of it.
    if (events.some(({ plan }) => !plan.time || (plan.end && !plan.endTime))) return [];
    const near = [...day.rows.map(row => row.entry), ...day.cities].filter(({ item }) => item.type !== "travel").flatMap(({ item }) => located(item) ?? []);
    if (!near.length) return [];
    const opens = Math.max(freeDay[0], day.date === now.date ? clock(now.time) : 0, day.date === dates?.start && dates.startTime ? clock(dates.startTime) : 0);
    const ends = Math.min(freeDay[1], day.date === dates?.end && dates.endTime ? clock(dates.endTime) : 1440);
    // Minutes on that day's clock, which skips or repeats an hour when the clocks change.
    const reads = (moment: number) => {
      const { date, time } = clockAt(day.zone, moment);
      return daysBetween(day.date, date) * 1440 + clock(time);
    };
    const busy = events.map(entry => ({ start: reads(starts(entry)), end: reads(finish(entry)) + (entry.plan.endTime || entry.item.details?.duration ? 0 : 60) }));
    let from = opens, best = { from: 0, to: 0 };
    for (const { start, end } of [...busy.sort((a, b) => a.start - b.start), { start: ends, end: ends }]) {
      const until = Math.min(start, ends);
      if (until - from > best.to - best.from) best = { from, to: until };
      from = Math.max(from, end);
    }
    return best.to - best.from >= longEnough ? [{ date: day.date, near, ...best, before: day.rows.find(row => row.time && reads(begins(row, day.date)) >= best.from) }] : [];
  });
  /** The first moment in a free stretch when it is open for as long as a visit takes. */
  const fitting = (item: ListItem, { date, from, to }: (typeof spots)[number]) => {
    if (closedOn(item, date)) return;
    const known = openings(item, date), visit = Number(item.details?.duration) || usualVisit;
    return (known.length ? known : [{ open: from, close: to }]).map(span => Math.max(from, span.open))
      .find((at, i) => at + visit <= Math.min(to, known[i]?.close ?? to));
  };
  // A place is suggested once, on the day people are closest to it.
  for (const { item, list } of wanted) {
    const point = located(item)!;
    const best = spots.flatMap(spot => {
      const at = fitting(item, spot), meters = Math.min(...spot.near.map(near => metersBetween(near, point)));
      return at !== undefined && meters < nearby && (found[spot.date]?.ideas.length ?? 0) < ideasShown ? [{ spot, at, meters }] : [];
    }).sort((a, b) => a.meters - b.meters)[0];
    if (!best) continue;
    const { spot: { date, from, to, before }, at, meters } = best;
    (found[date] ??= { from: toClock(from), to: toClock(to), ideas: [], ...(before && { before }) }).ideas.push({ item, ...(list && { list }), meters, at: toClock(at) });
  }
  return found;
}
export const rowLabels: Record<Row["kind"], string> = { event: "", arrive: "Check in", night: "Staying", depart: "Check out" };

/** Why a confirmed plan shouldn't just change. Every way to change one asks with these words. */
export function confirmedNotice(name: string, plan: Plan) {
  return `${name} is confirmed for ${formatPlan(plan)}${plan.ref ? ` and tied to booking ${plan.ref}` : ""}.`;
}

/** What a change was, to follow the name of whoever made it. `names` finds the member an agent acted for. */
export function logText(entry: LogEntry, names: (member: string) => string = () => "its owner") {
  const { name, before, after, list } = entry;
  const booked = entry.confirmed ? ", which was confirmed" : "";
  switch (entry.action) {
    case "dates":
      return after ? (before ? `moved the trip from ${before} to ${after}` : `set the travel dates to ${after}`) : "cleared the travel dates";
    case "schedule": return `added ${name} on ${after}`;
    case "move": return `moved ${name} from ${before} to ${after}${booked}`;
    case "confirm": return `confirmed ${name}${after ? ` for ${after}` : ""}`;
    case "reopen": return `made ${name} tentative again`;
    case "ref": return after ? `set the booking of ${name} to ${after}` : `cleared the booking of ${name}`;
    case "info": return after ? `wrote what to know for ${name}` : `cleared what to know for ${name}`;
    case "zone": return `set the time zone of ${name}`;
    case "attach": return `attached ${after} to ${name}`;
    case "detach": return `took ${before} off ${name}`;
    case "remove": return `took ${name} off ${before}${booked}`;
    case "add": return `added ${name} to ${list}`;
    case "edit": {
      const detail = after ? ` (${after})` : "";
      return before && before !== name ? `renamed ${before} to ${name}${detail}` : `edited ${name}${detail}`;
    }
    case "move-item": return before ? `moved ${name} from ${before} to ${list}` : `moved ${name} to ${list}`;
    case "merge": return `merged ${before} into ${name}`;
    case "restore": return list ? `restored ${name} to ${list}` : `restored ${name}`;
    case "pick": return `picked ${name} for ${list}`;
    case "backup": return `made ${name} the backup for ${list}`;
    case "unpick": return `put ${name} back among the ideas for ${list}`;
    case "done": return `marked ${name} as done`;
    case "undone": return `marked ${name} as not done`;
    case "trash": return `moved ${name} to the dumpster`;
    case "delete": return `deleted ${name} from ${list}`;
    case "vote": return after ? `voted ${after} on ${name} for ${names(entry.member!)}` : `cleared ${names(entry.member!)}’s vote on ${name}`;
    case "add-list": return `made the list ${name}`;
    case "edit-list": return before && before !== name ? `renamed the list ${before} to ${name}` : `changed the settings of ${name}`;
    case "delete-list": return `deleted the list ${name}`;
    case "restore-list": return `restored the list ${name}`;
  }
}

/** What a change was, on the item itself, where its name would only repeat. */
function itemChange(entry: LogEntry, names: (member: string) => string) {
  const { name, before, after } = entry;
  switch (entry.action) {
    case "schedule": return `scheduled it for ${after}`;
    case "ref": return after ? `added booking ${after}` : "cleared the booking number";
    case "info": return after ? "wrote down what to know" : "cleared what to know";
    case "attach": return `attached ${after}`;
    case "detach": return `took off ${before}`;
    case "edit": return [before && before !== name ? `renamed it from ${before}` : "", after ? `changed ${after}` : ""].filter(Boolean).join(" and ") || "edited it";
    default: return logText({ ...entry, name: "it" }, names);
  }
}
/** What happened to one item, newest first. Quick changes by one person are one line, in the order they were made. */
export function itemHistory(item: ListItem, trip: Pick<Trip, "log" | "listLog"> | undefined, names: (member: string) => string) {
  const changes = [...(trip?.log ?? []), ...(trip?.listLog ?? [])]
    .filter(entry => entry.item === item.id && entry.action !== "add").sort((a, b) => b.at - a.at || b.n - a.n);
  const groups = groupLog(changes).map(({ by, at, entries }) => {
    const said = entries.toReversed();
    // Being confirmed for a day that the same line already names says it twice.
    const lines = said.map(entry => itemChange(entry.action === "confirm" && said.some(({ action }) => action === "schedule" || action === "move") ? { ...entry, after: undefined } : entry, names));
    const all = [...new Set(lines)];
    return { by, at, text: all.length > 1 ? `${all.slice(0, -1).join(", ")} and ${all.at(-1)}` : all[0] };
  });
  const last = groups.at(-1);
  if (last && last.by === item.author && last.at - item.at < 120_000) return groups;
  return [...groups, { by: item.author, at: item.at, text: item.suggested ? "suggested it" : "added it" }];
}

/** One person's run of changes reads as one line. An agent planning a week would otherwise bury everything else. */
export function groupLog(log: readonly LogEntry[]) {
  const groups: { by: string; at: number; entries: LogEntry[] }[] = [];
  for (const entry of log) {
    const last = groups.at(-1);
    if (last && last.by === entry.by && last.entries.at(-1)!.at - entry.at < 120_000) last.entries.push(entry);
    else groups.push({ by: entry.by, at: entry.at, entries: [entry] });
  }
  return groups;
}
