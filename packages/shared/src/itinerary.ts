import { metersBetween, type Point } from "./geo.ts";
import { formatMinutes, itemType, weekdays, type ItemDetails } from "./itemTypes.ts";
import type { List, ListItem, Trip } from "./trip.ts";
import { rankListItems, voteWeights } from "./trip.ts";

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
    | "dates" | "schedule" | "move" | "confirm" | "reopen" | "ref" | "remove"
    // What happens to a list rather than to the itinerary. These carry the list's name.
    | "add" | "edit" | "move-item" | "merge" | "restore" | "pick" | "backup" | "unpick" | "done" | "undone" | "delete" | "vote"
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
export function localDate(now = new Date()) {
  return [now.getFullYear(), now.getMonth() + 1, now.getDate()].map(part => String(part).padStart(2, "0")).join("-");
}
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
export function formatTimes(plan: Pick<PlanTimes, "time" | "endTime">) {
  return plan.time ? plan.time + (plan.endTime ? "–" + plan.endTime : "") : "";
}
export function formatPlan(plan: PlanTimes) {
  const day = plan.end && plan.end !== plan.date ? formatRange(plan.date, plan.end) : formatDay(plan.date);
  return [day, formatTimes(plan)].filter(Boolean).join(" · ");
}
/** The travel dates in one line, with their times. */
export function formatDates({ start, end, startTime, endTime }: TripDates) {
  if (!startTime && !endTime) return formatRange(start, end);
  const at = (date: string, time?: string) => `${dateParts(date).month} ${dateParts(date).day}${time ? ` ${time}` : ""}`;
  return `${at(start, startTime)} – ${at(end, endTime)}`;
}
/** What goes under the travel dates. */
export function tripLength({ start, end, startTime, endTime }: TripDates) {
  const nights = daysBetween(start, end);
  return [
    `${nights + 1} day${nights ? "s" : ""}`, nights && `${nights} night${nights === 1 ? "" : "s"}`,
    startTime && `starts ${startTime}`, endTime && `ends ${endTime}`,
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

export type Entry = {
  plan: Plan;
  item: ListItem;
  list?: List;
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
  rivals: Entry[];
};
export type Day = {
  date: string;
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
  return allItems(trip).reduce((sum, { item }) => sum + (item.plans?.length ?? 0), 0);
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
/** Its hours on one date, such as `08:00–17:00`. */
export function hoursOn(item: Pick<ListItem, "details" | "open">, date: string) {
  return item.open?.[weekday(date)] ?? (item.details?.hours as string | undefined);
}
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
/** Why two stops are too close in time for how far apart they are. It only speaks up when even a fast way would hardly do. Times are in minutes. */
export function tooFar(from: { item: ListItem; end: number }, to: { item: ListItem; start: number }) {
  const a = located(from.item), b = located(to.item), free = to.start - from.end;
  if (!a || !b || free < 0 || from.item.id === to.item.id) return;
  const meters = metersBetween(a, b);
  // On foot, across a city, by a fast train.
  const least = Math.min(meters / 70, 8 + meters / 350, 45 + meters / 3000);
  if (least <= 10 || free >= least) return;
  return `${free ? `Only ${formatMinutes(free)}` : "No time"} to get here from ${from.item.name}`;
}
/** Warnings for one day someone wrote down, such as an agent's draft. A plain step may be how they get there. */
export function draftWarnings(date: string | undefined, stops: { item?: ListItem; time?: string }[]) {
  let before: { item: ListItem; end: number } | undefined;
  return stops.map(({ item, time }) => {
    const [from, to] = (time?.match(/\d{1,2}:\d{2}/g) ?? []).map(value => value.padStart(5, "0"));
    if (!item) {
      before = undefined;
      return [];
    }
    const warnings = [date && shutAt(item, date, from, to)];
    if (itemType(item.type).span === "day" && item.type !== "travel" && from) {
      const start = clock(from);
      if (before) warnings.push(tooFar(before, { item, start }));
      before = { item, end: to ? clock(to) : start + (Number(item.details?.duration) || 1) };
    } else before = undefined;
    return warnings.filter((warning): warning is string => !!warning);
  });
}

/** The same times, whatever order their fields were written in. */
export function sameTimes(a: PlanTimes, b: PlanTimes) {
  return a.date === b.date && a.end === b.end && a.time === b.time && a.endTime === b.endTime;
}

const detailTime = (item: ListItem, key: string) => item.details?.[key] as string | undefined;
const start = (plan: Plan) => utc(plan.date) / 60_000 + clock(plan.time!);
/** Something without an end lasts as long as its type says, or else a minute, so two things at 19:00 still clash. */
function finish({ plan, item }: Entry) {
  if (!plan.endTime) return start(plan) + (Number(item.details?.duration) || 1);
  const end = utc(plan.end ?? plan.date) / 60_000 + clock(plan.endTime);
  return end > start(plan) ? end : end + 1440;
}
/** The likeliest of several: confirmed, then picked, then what was scheduled first. */
const rank = ({ plan, item }: Entry) => (plan.confirmed ? 0 : item.state === "pick" ? 1 : item.state === "backup" ? 3 : 2);
const likeliest = (a: Entry, b: Entry) => rank(a) - rank(b) || a.plan.at - b.plan.at;
/** Without travel dates, a plan far from the rest would otherwise fill the page with empty days. */
const longestGap = 31;

export function itinerary(trip: Trip): Itinerary {
  const { dates } = trip;
  const things = allItems(trip);
  const entries: Entry[] = things.flatMap(({ item, list }) =>
    (item.plans ?? []).map(plan => ({ plan, item, list, warnings: [] })));
  const spanOf = (entry: Entry) => itemType(entry.item.type).span;
  const lastDate = (entry: Entry) => entry.plan.end ?? entry.plan.date;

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
  for (const entry of events) {
    const { plan, item } = entry;
    const closed = shutAt(item, plan.date, plan.time, plan.endTime);
    if (closed) entry.warnings.push(closed);
    if (!plan.time) continue;
    const clash = events.find(other => other !== entry && other.plan.time &&
      Math.max(start(plan), start(other.plan)) < Math.min(finish(entry), finish(other)));
    if (clash) entry.warnings.push(`Overlaps ${clash.item.name}`);
  }
  const timed = events.filter(entry => entry.plan.time).sort((a, b) => start(a.plan) - start(b.plan));
  timed.slice(1).forEach((entry, i) => {
    const before = timed[i];
    if (before.item.type === "travel" || entry.item.type === "travel") return;
    const far = tooFar({ item: before.item, end: finish(before) }, { item: entry.item, start: start(entry.plan) });
    if (far) entry.warnings.push(far);
  });
  if (dates) for (const entry of entries) {
    if (entry.plan.date < dates.start || lastDate(entry) > dates.end) entry.warnings.push("Outside the travel dates");
  }

  const nights = entries.filter(entry => spanOf(entry) === "nights").sort(likeliest);
  const cities = entries.filter(entry => spanOf(entry) === "range").sort((a, b) => a.plan.date.localeCompare(b.plan.date) || likeliest(a, b));
  const dayList = [...covered].sort();
  const sleeping = (date: string) => nights.filter(({ plan }) => plan.date <= date && date < lastDate({ plan } as Entry));
  const days = dayList.map((date): Day => {
    const outside = !!dates && (date < dates.start || date > dates.end);
    const [stay, ...rivals] = sleeping(date);
    const [left] = sleeping(addDays(date, -1));
    const rows: Row[] = events.filter(entry => entry.plan.date <= date && date <= lastDate(entry)).map(entry =>
      entry.plan.date === date ? { entry, kind: "event", time: entry.plan.time, rivals: [] }
        : { entry: { ...entry, continues: true }, kind: "event", rivals: [] });
    if (left && left !== stay && left.plan.end === date)
      rows.push({ entry: left, kind: "depart", time: left.plan.endTime ?? detailTime(left.item, "checkOut"), rivals: [] });
    if (stay?.plan.date === date)
      rows.push({ entry: stay, kind: "arrive", time: stay.plan.time ?? detailTime(stay.item, "checkIn"), rivals });
    // Without a time, people leave a stay before anything else and reach the next one last.
    const minute = ({ kind, time }: Row) => (time ? clock(time) : { depart: -2, event: -1, night: 1440, arrive: 1440 }[kind]);
    rows.sort((a, b) => minute(a) - minute(b) || a.entry.plan.at - b.entry.plan.at);
    if (stay && stay.plan.date !== date) rows.push({ entry: stay, kind: "night", rivals: rivals.filter(entry => entry.plan.date === date) });
    return {
      date, outside, rows,
      cities: cities.filter(entry => entry.plan.date <= date && date <= lastDate(entry)),
      noStay: !!nights.length && !stay && !outside && date < (dates?.end ?? dayList.at(-1)!),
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
  ].filter(({ item }) => !item.plans?.length && !item.done && !item.suggested);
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

/** What happens on one date, without the bed people already have: what the sidebar shows for today. */
export function eventsOn(view: Itinerary, date: string) {
  return view.days.find(day => day.date === date)?.rows.filter(row => row.kind !== "night") ?? [];
}
/** What comes next, from a day and time on: today's, or else the first thing on the next day with something. */
export function nextUp(view: Itinerary, date: string, time: string): { date: string; row: Row } | undefined {
  const now = utc(date) / 60_000 + clock(time);
  for (const day of view.days) {
    // Last night's bar can still be going.
    if (day.date < addDays(date, -1)) continue;
    const row = day.rows.find(({ kind, entry, time: at }) => {
      if (kind === "night" || entry.continues) return false;
      if (day.date > date) return true;
      if (kind === "event" && at && !entry.plan.end) return finish(entry) > now;
      return day.date === date && !!at && at >= time;
    });
    if (row) return { date: day.date, row };
  }
}

/** What to show people while they are away: the next thing today or tomorrow, and how soon it is. */
export function upNext(view: Itinerary, today: string, now: string): { date: string; row: Row; when: string } | undefined {
  const next = nextUp(view, today, now);
  if (!next || next.date > addDays(today, 1)) return;
  const { date, row: { time, kind } } = next, label = rowLabels[kind];
  if (date > today) return { ...next, when: [label || "Tomorrow", label && "tomorrow", time && `at ${time}`].filter(Boolean).join(" ") };
  const left = time && date === today ? clock(time) - clock(now) : 0;
  const when = !time ? "Today" : left <= 0 ? `Now, since ${time}` : left < 180 ? `In ${formatMinutes(left)}, at ${time}` : `Today at ${time}`;
  return { ...next, when: [label, when].filter(Boolean).join(" · ") };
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
export type FreeTime = { from: string; to: string; ideas: Idea[] };
const freeDay = [9 * 60, 21 * 60], longEnough = 150, usualVisit = 60, nearby = 3500, ideasShown = 3;
const suits: (string | undefined)[] = ["activity", "food", "place"];
/** The longest free stretch of each day, with saved places that are open then and close to where people will be. */
export function freeTime(trip: Trip, view: Itinerary, today: string, now = "00:00"): Record<string, FreeTime> {
  const found: Record<string, FreeTime> = {}, { dates } = trip;
  // What people saved comes before what an agent only mentioned.
  const wanted = [...view.waiting, ...allItems(trip).filter(({ item }) => item.suggested)]
    .filter(({ item }) => suits.includes(item.type) && item.state !== "backup" && !item.plans?.length && located(item));
  const spots = view.days.flatMap(day => {
    if (day.outside || day.date < today) return [];
    const events = day.rows.filter(row => row.kind === "event").map(row => row.entry);
    // Something without a time, or without an end after its last day, could take all of it.
    if (events.some(({ plan }) => !plan.time || (plan.end && !plan.endTime))) return [];
    const near = [...day.rows.map(row => row.entry), ...day.cities].filter(({ item }) => item.type !== "travel").flatMap(({ item }) => located(item) ?? []);
    if (!near.length) return [];
    const midnight = utc(day.date) / 60_000;
    const begins = Math.max(freeDay[0], day.date === today ? clock(now) : 0, day.date === dates?.start && dates.startTime ? clock(dates.startTime) : 0);
    const ends = Math.min(freeDay[1], day.date === dates?.end && dates.endTime ? clock(dates.endTime) : 1440);
    const busy = events.map(entry => ({ start: start(entry.plan) - midnight, end: finish(entry) - midnight + (entry.plan.endTime || entry.item.details?.duration ? 0 : 60) }));
    let from = begins, best = { from: 0, to: 0 };
    for (const { start, end } of [...busy.sort((a, b) => a.start - b.start), { start: ends, end: ends }]) {
      const until = Math.min(start, ends);
      if (until - from > best.to - best.from) best = { from, to: until };
      from = Math.max(from, end);
    }
    return best.to - best.from >= longEnough ? [{ date: day.date, near, ...best }] : [];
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
    const { spot: { date, from, to }, at, meters } = best;
    (found[date] ??= { from: toClock(from), to: toClock(to), ideas: [] }).ideas.push({ item, ...(list && { list }), meters, at: toClock(at) });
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
    case "delete": return `deleted ${name} from ${list}`;
    case "vote": return after ? `voted ${after} on ${name} for ${names(entry.member!)}` : `cleared ${names(entry.member!)}’s vote on ${name}`;
    case "add-list": return `made the list ${name}`;
    case "edit-list": return before && before !== name ? `renamed the list ${before} to ${name}` : `changed the settings of ${name}`;
    case "delete-list": return `deleted the list ${name}`;
    case "restore-list": return `restored the list ${name}`;
  }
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
