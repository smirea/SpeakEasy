import { expect, test } from "bun:test";
import { activeLanes, endDate, itinerary, movePlan, groupLog, nextUp, placeNow, proposedTimes, railRows, shutAt, stopsLeft, upNext, type Plan, type PlanTimes } from "./itinerary.ts";
import { frameTrip } from "./frame.ts";
import { emailParts } from "./refs.ts";
import { itemFacts } from "./itemTypes.ts";
import { choicesOf, dayWith, moveText, type Proposal } from "./proposals.ts";
import type { ListItem, Trip } from "./trip.ts";
import { numberPins, pinLabel, type ViewRow } from "./views.ts";

let n = 0;
const plan = (times: PlanTimes, more: Partial<Plan> = {}): Plan => ({ id: `p${++n}`, by: "sam", at: n, ...times, ...more });
const item = (name: string, type: ListItem["type"], plans: Plan[], more: Partial<ListItem> = {}): ListItem =>
  ({ id: name, n: ++n, key: name, name, type, state: "idea", author: "sam", at: 0, votes: {}, plans, ...more });
const trip = (unlisted: ListItem[], more: Partial<Trip> = {}): Trip => ({ lists: [], seen: 0, unlisted, ...more });
const day = (value: Trip, date: string) => itinerary(value).days.find(entry => entry.date === date)!;
const rows = (value: Trip, date: string) => day(value, date).rows.map(row => `${row.kind} ${row.entry.item.name}`);

test("Moving a plan keeps its nights and its duration, and a stay always has a night", () => {
  expect(movePlan({ date: "2027-01-30", end: "2027-02-02" }, { date: "2027-02-27" }, "stay")).toEqual({ date: "2027-02-27", end: "2027-03-02" });
  expect(movePlan({ date: "2027-01-03", time: "22:00", endTime: "01:30" }, { time: "20:15" }, "activity"))
    .toEqual({ date: "2027-01-03", time: "20:15", endTime: "23:45" });
  expect(movePlan(undefined, { date: "2027-12-31" }, "stay")).toEqual({ date: "2027-12-31", end: "2028-01-01" });
  expect(movePlan({ date: "2027-01-03", time: "10:00", endTime: "11:00" }, { time: null }, "food")).toEqual({ date: "2027-01-03" });
});

test("A stay covers its nights and leaves the last morning free for the next one", () => {
  const value = trip([
    item("Loft", "stay", [plan({ date: "2027-01-02", end: "2027-01-04" })]),
    item("Casa", "stay", [plan({ date: "2027-01-04", end: "2027-01-05" })]),
    // After the trip, which adds a day but no night to sleep somewhere.
    item("Party", "activity", [plan({ date: "2027-01-08" })]),
  ], { dates: { start: "2027-01-02", end: "2027-01-07" } });
  expect(rows(value, "2027-01-03")).toEqual(["night Loft"]);
  expect(rows(value, "2027-01-04")).toEqual(["depart Loft", "arrive Casa"]);
  expect(rows(value, "2027-01-05")).toEqual(["depart Casa"]);
  // The bars reach the day people leave, and share the one on which they change places.
  expect(itinerary(value).stays.map(({ from, to, rivals }) => [from, to, rivals.length])).toEqual([[0, 2.5, 0], [2.5, 4, 0]]);
  expect([2, 3, 4].map(i => activeLanes(itinerary(value).lanes, i))).toEqual([1, 1, 0]);
});

test("Multi-day plans pack into non-overlapping lanes without capturing single-night flights", () => {
  const value = trip([
    item("Hotel", "stay", [plan({ date: "2027-01-02", end: "2027-01-06" })]),
    item("Festival", "event", [plan({ date: "2027-01-02", end: "2027-01-04" })]),
    item("Car rental", "travel", [plan({ date: "2027-01-03", end: "2027-01-05" })]),
    item("Trek", "activity", [plan({ date: "2027-01-05", end: "2027-01-06" })]),
    item("Red-eye", "travel", [plan({ date: "2027-01-02", end: "2027-01-03", time: "23:00", endTime: "06:00" })]),
  ]);
  const view = itinerary(value);
  expect(view.spans.map(lane => lane.map(({ entry, from, to }) => [entry.item.name, from, to]))).toEqual([
    [["Festival", 0, 3], ["Trek", 3, 5]],
    [["Car rental", 1, 4]],
  ]);
  expect(view.lanes.map(lane => lane.bars.map(bar => bar.kind))).toEqual([["stay"], ["span", "span"], ["span"]]);
});

test("Timed plans fill whole days unless two bars share a day in the same lane", () => {
  const bars = (...items: ListItem[]) => itinerary(trip(items)).lanes.map(lane => lane.bars.map(({ entry, from, to }) => [entry.item.name, from, to]));
  expect(bars(
    item("Hotel", "stay", [plan({ date: "2027-01-02", end: "2027-01-08", time: "15:00", endTime: "11:00" })]),
    item("Car", "travel", [plan({ date: "2027-01-02", end: "2027-01-04", time: "16:00", endTime: "10:00" })]),
    item("Trek", "activity", [plan({ date: "2027-01-04", end: "2027-01-06", time: "12:00", endTime: "18:00" })]),
  )).toEqual([[["Hotel", 0, 7]], [["Car", 0, 2.5], ["Trek", 2.5, 5]]]);
  // Usual hours leave the day full, and rivals for the same nights stay one choice when only one has them.
  expect(bars(
    item("Inn", "stay", [plan({ date: "2027-01-02", end: "2027-01-04" })], { details: { checkIn: "15:00", checkOut: "11:00" } }),
    item("Other", "stay", [plan({ date: "2027-01-02", end: "2027-01-04" })]),
  )).toEqual([[["Inn", 0, 3]]]);
});

test("Same-night competing stays collapse into one lane while non-overlapping extras share tracks and side-trip rivals stay reachable", () => {
  const value = trip([
    item("Austin", "city", [plan({ date: "2026-12-20", end: "2026-12-31" })]),
    item("San Antonio", "city", [plan({ date: "2026-12-25", end: "2026-12-27" })]),
    item("Hotel", "stay", [plan({ date: "2026-12-20", end: "2026-12-30" })]),
    item("Hotel alt", "stay", [plan({ date: "2026-12-20", end: "2026-12-30" })]),
    item("Loft", "stay", [plan({ date: "2026-12-25", end: "2026-12-31" })]),
    item("Loft alt", "stay", [plan({ date: "2026-12-25", end: "2026-12-31" })]),
    item("Car rental", "travel", [plan({ date: "2026-12-21", end: "2026-12-24" })]),
  ]);
  const view = itinerary(value);
  // Car rental (Dec 21–24) and Loft (Dec 25–31) share one extra track; San Antonio takes the outermost track only on Dec 25–27.
  expect(view.lanes.map(lane => lane.bars.map(({ kind, entry, from, to, rivals }) => [kind, entry.item.name, from, to, rivals.length]))).toEqual([
    [["city", "Austin", 0, 12, 0]],
    [["stay", "Hotel", 0, 11, 1]],
    [["span", "Car rental", 1, 5, 0], ["stay", "Loft", 5, 12, 1]],
    [["city", "San Antonio", 5, 8, 0]],
  ]);
  expect([activeLanes(view.lanes, 0), activeLanes(view.lanes, 2), activeLanes(view.lanes, 5), activeLanes(view.lanes, 9)]).toEqual([2, 3, 4, 3]);
  // Overlapping side-trip stay and its same-night rival surface on their check-in day in chronological order, while same-day rivals with different check-out dates are not duplicated.
  const timed = trip([
    item("Hotel", "stay", [plan({ date: "2026-12-20", end: "2026-12-30" })]),
    item("Hotel shorter", "stay", [plan({ date: "2026-12-20", end: "2026-12-28" })]),
    item("Loft", "stay", [plan({ date: "2026-12-25", end: "2026-12-26", time: "15:00" })]),
    item("Loft alt", "stay", [plan({ date: "2026-12-25", end: "2026-12-26" })]),
    item("Dinner", "food", [plan({ date: "2026-12-25", time: "18:30" })]),
  ]);
  const timedView = itinerary(timed);
  expect(railRows(timedView, timedView.days[0]).map(row => [row.kind, row.entry.item.name, row.rivals.map(r => r.entry.item.name)])).toEqual([
    ["arrive", "Hotel", ["Hotel shorter"]],
  ]);
  expect(railRows(timedView, timedView.days[5]).map(row => [row.kind, row.entry.item.name, row.rivals.map(r => r.entry.item.name)])).toEqual([
    ["arrive", "Loft", ["Loft alt"]],
    ["event", "Dinner", []],
  ]);
});

test("Stays competing for a night are one open choice, led by the confirmed one and then the pick", () => {
  const night = { date: "2027-01-02", end: "2027-01-05" };
  const options = [
    item("First", "stay", [plan(night)], { details: { checkIn: "17:00" } }),
    item("Picked", "stay", [plan(night)], { state: "pick" }),
    item("Booked", "stay", [plan(night, { confirmed: true })], { details: { checkIn: "15:00" } }),
  ];
  const [row] = day(trip(options), "2027-01-02").rows;
  expect([row, ...row.rivals].map(({ entry, time }) => [entry.item.name, time])).toEqual([["Booked", "15:00"], ["Picked", undefined], ["First", "17:00"]]);
  expect(itinerary(trip(options)).stays).toHaveLength(1);
  // One that starts later is offered on the day it starts.
  const later = trip([...options, item("Later", "stay", [plan({ date: "2027-01-03", end: "2027-01-04" })])]);
  const offered = (date: string) => day(later, date).rows.flatMap(row => row.rivals.map(({ entry }) => entry.item.name));
  expect([offered("2027-01-03"), offered("2027-01-04")]).toEqual([["Later"], []]);
});

test("The itinerary warns about a closed day, an overlap and anything outside the travel dates", () => {
  const value = trip([
    // A Monday.
    item("Museum", "activity", [plan({ date: "2027-01-04", time: "10:00", endTime: "12:00" })], { details: { days: ["tue", "wed"] } }),
    item("Tour", "activity", [plan({ date: "2027-01-04", time: "11:30" })]),
    item("Lunch", "food", [plan({ date: "2027-01-04", time: "12:00" })]),
    item("Late show", "activity", [plan({ date: "2027-01-05", time: "23:00", endTime: "01:00" })]),
    item("Club", "activity", [plan({ date: "2027-01-06", time: "00:30" })]),
    item("Flight", "travel", [plan({ date: "2027-01-09" })]),
  ], { dates: { start: "2027-01-04", end: "2027-01-08" } });
  const warnings = Object.fromEntries(itinerary(value).days.flatMap(entry => entry.rows.map(row => [row.entry.item.name, row.entry.warnings])));
  expect(warnings).toEqual({
    Museum: ["Closed on Mon", "Overlaps Tour"], Tour: ["Overlaps Museum"], Lunch: [],
    "Late show": ["Overlaps Club"], Club: ["Overlaps Late show"], Flight: ["Outside the travel dates"],
  });
});

test("Things wait for a date until they have one, except the losers of a decided list", () => {
  const picked = item("Loft", "stay", [plan({ date: "2027-01-02" })], { state: "pick" });
  const lists: Trip["lists"] = [
    { id: "stay", name: "Stay", kind: "one", items: [picked, item("Casa", "stay", [])] },
    { id: "do", name: "Do", kind: "several", items: [
      item("Market", "activity", []), item("Museum", "activity", [], { votes: { sam: "must" } }), item("Canal", "activity", [], { state: "pick" }),
    ] },
  ];
  expect(itinerary(trip([], { lists })).waiting.map(entry => entry.item.name)).toEqual(["Canal", "Museum", "Market"]);
});

test("Pages never receive booking numbers, notes or attachments", () => {
  const value = trip([item("Flight", "travel", [plan({ date: "2027-01-02", time: "08:00" }, { confirmed: true, ref: "SECRET42", info: "Door code SECRET42" })], { refs: [{ href: "https://example.com/SECRET42" }] })]);
  expect(JSON.stringify(frameTrip(value))).not.toContain("SECRET42");
});

test("One person's run of changes groups together until someone else or a pause breaks it", () => {
  const entry = (by: string, at: number) => ({ n: at, at, by, action: "schedule" as const });
  expect(groupLog([entry("bot", 500_000), entry("bot", 499_000), entry("sam", 498_000), entry("bot", 497_000), entry("bot", 100_000)])
    .map(group => [group.by, group.entries.length])).toEqual([["bot", 2], ["sam", 1], ["bot", 1], ["bot", 1]]);
});

test("A plan is warned about when it is shut at that time, also for a bar that closes after midnight", () => {
  const bar = { open: { mon: "18:00–02:00", tue: "12:00–15:00, 18:00–23:00" } };
  // A Monday, then a Tuesday.
  expect(shutAt(bar, "2027-01-04", "23:00", "01:30")).toBeUndefined();
  expect(shutAt(bar, "2027-01-05", "01:00")).toBeUndefined();
  expect(shutAt(bar, "2027-01-05", "16:00")).toBe("Opens at 18:00");
  expect(shutAt(bar, "2027-01-05", "14:00", "16:00")).toBe("Closes at 15:00");
  // Closed on Wednesdays, but Tuesday's evening can run into one.
  const late = { open: { tue: "18:00–02:00" } };
  expect([shutAt(late, "2027-01-06", "01:00"), shutAt(late, "2027-01-06", "01:00", "03:00"), shutAt(late, "2027-01-06", "20:00")]).toEqual([undefined, "Closes at 02:00", "Closed on Wed"]);
  expect(shutAt({ open: { mon: "00:00–24:00", tue: "00:00–24:00" } }, "2027-01-04", "23:00", "02:00")).toBeUndefined();
  expect(shutAt({ details: { hours: "ask the owner" } }, "2027-01-05", "03:00")).toBeUndefined();
});

test("The days and hours someone wrote go before the listing’s, and either fills what the other leaves out", () => {
  const open = { mon: "09:00–17:00", tue: "09:00–17:00" }, monday = "2027-01-04", wednesday = "2027-01-06";
  expect(shutAt({ open }, wednesday, "10:00")).toBe("Closed on Wed");
  expect(shutAt({ open, details: { days: ["wed"] } }, wednesday, "10:00")).toBeUndefined();
  expect(shutAt({ open, details: { hours: "12:00–14:00" } }, monday, "10:00")).toBe("Opens at 12:00");
  expect(itemFacts({ type: "place", open })).toEqual([["Open", "Mon, Tue"], ["Hours", "09:00–17:00"]]);
});

test("Something is still what's next until it ends, also past midnight", () => {
  const value = itinerary(trip([
    item("Bar", "food", [plan({ date: "2027-01-05", time: "23:00", endTime: "02:00" })]), item("Breakfast", "food", [plan({ date: "2027-01-06", time: "09:00" })]),
  ]));
  const next = (date: string, time: string) => nextUp(value, { date, time })?.row.entry.item.name;
  expect([next("2027-01-05", "23:30"), next("2027-01-06", "01:00"), next("2027-01-06", "02:00"), next("2027-01-06", "10:00")]).toEqual(["Bar", "Bar", "Breakfast", undefined]);
  // The Lock Screen counts to these moments by itself.
  expect(stopsLeft(value, { date: "2027-01-06", time: "01:00" }).map(({ row, starts, ends }) => [row.entry.item.name, starts, ends]))
    .toEqual([["Bar", "2027-01-05T23:00", "2027-01-06T02:00"], ["Breakfast", "2027-01-06T09:00", "2027-01-06T09:01"]]);
});

const flight = item("Flight", "travel", [plan({ date: "2027-04-11", time: "11:00", endTime: "15:20" }, { zone: "America/Los_Angeles", endZone: "Asia/Tokyo" })]);
const japan = trip([
  flight,
  item("Hotel", "stay", [plan({ date: "2027-04-12", end: "2027-04-14" })], { zone: "Asia/Tokyo" }),
  item("Dinner", "food", [plan({ date: "2027-04-13", time: "19:00" })]),
  item("Hop", "travel", [plan({ date: "2027-04-14", time: "10:00", endTime: "11:30" }, { endZone: "Asia/Taipei" })]),
  item("Tea", "food", [plan({ date: "2027-04-14", time: "11:45" })], { zone: "Asia/Taipei" }),
  item("Walk", "activity", [plan({ date: "2027-04-15" })]),
]);

test("Each day runs on the time of the place people are at, until they travel to another", () => {
  const view = itinerary(japan);
  expect(view.days.map(({ date, zone }) => [date, zone])).toEqual([
    ["2027-04-11", "America/Los_Angeles"], ["2027-04-12", "Asia/Tokyo"], ["2027-04-13", "Asia/Tokyo"], ["2027-04-14", "Asia/Taipei"], ["2027-04-15", "Asia/Taipei"],
  ]);
  const [dinner] = view.days[2].rows, [, hop] = view.days[3].rows;
  expect([dinner.entry.zone, hop.entry.zone, hop.entry.endZone]).toEqual(["Asia/Tokyo", "Asia/Tokyo", "Asia/Taipei"]);
  // Landing at 11:30 in Taipei is 12:30 in Tokyo, so tea at 11:45 starts after it.
  expect(view.days[3].rows.flatMap(row => row.entry.warnings)).toEqual([]);
});

test("A flight lands on the day it is there, however the clocks differ", () => {
  expect(endDate(itinerary(japan).days[0].rows[0].entry)).toBe("2027-04-12");
  const back = trip([item("Back", "travel", [plan({ date: "2027-04-21", time: "17:45", endTime: "11:10" }, { zone: "Asia/Tokyo", endZone: "America/Los_Angeles" })])]);
  expect(endDate(itinerary(back).days[0].rows[0].entry)).toBe("2027-04-21");
});

test("What is next goes by the clock there, wherever someone is reading", () => {
  const view = itinerary(japan), at = Date.parse("2027-04-13T09:30:00Z");
  expect(placeNow(view, at)).toEqual({ date: "2027-04-13", time: "18:30", zone: "Asia/Tokyo" });
  expect(upNext(view, placeNow(view, at))?.soon).toBe("In 30m");
  expect(stopsLeft(view, { date: "2027-04-14", time: "09:30", zone: "Asia/Taipei" }).map(({ row, starts, ends }) => [row.entry.item.name, row.entry.zone, starts, ends])).toEqual([
    ["Hop", "Asia/Tokyo", "2027-04-14T10:00", "2027-04-14T12:30"], ["Tea", "Asia/Taipei", "2027-04-14T11:45", "2027-04-14T11:46"],
  ]);
});

test("People stay on the time of where they are until they leave, even once it is tomorrow where they go", () => {
  const view = itinerary(japan), at = (time: string) => placeNow(view, Date.parse(time));
  // Tokyo's date changes at 8:00 in Los Angeles, and the flight leaves at 11:00.
  expect(at("2027-04-11T17:00:00Z")).toEqual({ date: "2027-04-11", time: "10:00", zone: "America/Los_Angeles" });
  expect(upNext(view, at("2027-04-11T17:00:00Z"))).toMatchObject({ date: "2027-04-11", soon: "In 1h" });
  expect(at("2027-04-11T18:30:00Z")).toEqual({ date: "2027-04-12", time: "03:30", zone: "Asia/Tokyo" });
  expect(upNext(view, at("2027-04-11T18:30:00Z"))).toMatchObject({ date: "2027-04-11", soon: "Now" });
  // The hop to Taipei leaves at 10:00 in Tokyo.
  expect([at("2027-04-14T00:30:00Z").time, at("2027-04-14T01:30:00Z").time]).toEqual(["09:30", "09:30"]);
});

test("A friend who flies in later doesn't move the others to another zone", () => {
  const joins = item("Kim flies in", "travel", [plan({ date: "2027-04-13", time: "12:00", endTime: "15:30" }, { zone: "America/Los_Angeles", endZone: "Asia/Tokyo" })]);
  const view = itinerary({ ...japan, unlisted: [...japan.unlisted!, joins] });
  const leaves = item("Kim flies home", "travel", [plan({ date: "2027-04-13", time: "09:00", endTime: "03:00" }, { zone: "Asia/Tokyo", endZone: "America/Los_Angeles" })]);
  const dinner = itinerary({ ...japan, unlisted: [...japan.unlisted!, leaves] }).days.find(day => day.date === "2027-04-13")!.rows.find(row => row.entry.item.name === "Dinner");
  expect(dinner?.entry.zone).toBe("Asia/Tokyo");
  for (const time of ["2027-04-13T09:30:00Z", "2027-04-13T18:00:00Z", "2027-04-13T20:00:00Z"]) expect(placeNow(view, Date.parse(time)).zone).toBe("Asia/Tokyo");
});

test("A flight lasts until it lands, on whichever date that is there", () => {
  const lands = (times: Parameters<typeof plan>[0], zone: string, endZone: string) => {
    const [day] = itinerary(trip([item("Flight", "travel", [plan(times, { zone, endZone })])])).days;
    return endDate(day.rows[0].entry);
  };
  expect(lands({ date: "2027-01-01", time: "23:30", endTime: "02:40" }, "America/Los_Angeles", "Asia/Tokyo")).toBe("2027-01-03");
  expect(lands({ date: "2027-01-02", time: "00:30", endTime: "12:00" }, "Asia/Tokyo", "Pacific/Honolulu")).toBe("2027-01-01");
  // The clocks change in New York while it is in the air.
  expect(lands({ date: "2027-03-13", time: "22:00", endTime: "06:20" }, "America/Los_Angeles", "America/New_York")).toBe("2027-03-14");
  const dated = itinerary(trip([item("Flight", "travel", [plan({ date: "2027-04-11", end: "2027-04-12", time: "11:00", endTime: "15:20" }, { zone: "America/Los_Angeles", endZone: "Asia/Tokyo" })])]));
  expect(nextUp(dated, { date: "2027-04-12", time: "10:00", zone: "Asia/Tokyo" })?.row.entry.item.name).toBe("Flight");
});

test("A day is in the order things happen, not the order the clocks read", () => {
  const zone = "America/Los_Angeles";
  const view = itinerary(trip([
    item("Lunch", "food", [plan({ date: "2027-04-21", time: "13:00" })], { zone }),
    item("Back", "travel", [plan({ date: "2027-04-21", time: "17:45", endTime: "11:45" }, { zone: "Asia/Tokyo", endZone: zone })]),
  ]));
  expect(view.days[0].rows.map(row => row.entry.item.name)).toEqual(["Back", "Lunch"]);
  expect(nextUp(view, placeNow(view, Date.parse("2027-04-21T05:00:00Z")))?.row.entry.item.name).toBe("Back");
});

test("A flight that lands the day before it left is still what is going on until then", () => {
  const view = itinerary(trip([
    item("Flight", "travel", [plan({ date: "2027-01-02", time: "00:30", endTime: "12:00" }, { zone: "Asia/Tokyo", endZone: "Pacific/Honolulu" })]),
    item("Luau", "food", [plan({ date: "2027-01-01", time: "19:00" })], { zone: "Pacific/Honolulu" }),
  ])), now = { date: "2027-01-01", time: "08:00", zone: "Pacific/Honolulu" };
  expect(upNext(view, now)).toMatchObject({ date: "2027-01-02", soon: "Now" });
  expect(stopsLeft(view, now).map(({ row }) => row.entry.item.name)).toEqual(["Flight", "Luau"]);
});

test("An email loses only the lines a forward put above it", () => {
  expect(emailParts("Your ferry\nDate: Jan 3\nFrom: Naha\n\nSee you aboard").body).toStartWith("Date: Jan 3");
  expect(emailParts("Fwd: Your ferry\nFrom: Ferries <a@example.com>\nDate: Dec 1\n\nDate: Jan 3\nSee you aboard")).toEqual({ subject: "Your ferry", body: "Date: Jan 3\nSee you aboard" });
});

test("A place far from where people sleep that day warns, unless it is booked, near a trip they are fine with, or nobody knows where they sleep", () => {
  const kyoto = { lat: 35.0055, lng: 135.7747 }, dunes = { lat: 35.5416, lng: 134.2286 }, castle = { lat: 34.8394, lng: 134.6939 }, park = { lat: 35.0258, lng: 135.7621 };
  const warned = (...items: ListItem[]) => Object.fromEntries(itinerary(trip([
    item("Flat", "stay", [plan({ date: "2027-01-02", end: "2027-01-08" })], kyoto), ...items,
  ])).days.flatMap(day => day.rows).filter(row => row.kind === "event").map(({ entry }) => [entry.item.name, entry.warnings]));
  const far = "100 km from your stay";
  expect(warned(item("Castle", "activity", [plan({ date: "2027-01-06" })], castle), item("Park", "activity", [plan({ date: "2027-01-06" })], park)))
    .toEqual({ Castle: [far], Park: [] });
  // The balloon is booked, so the dunes below it are where people are that morning.
  expect(warned(item("Balloon", "activity", [plan({ date: "2027-01-05" }, { confirmed: true })], dunes), item("Dunes", "activity", [plan({ date: "2027-01-05" })], dunes)))
    .toEqual({ Balloon: [], Dunes: [] });
  expect(warned(item("Castle", "activity", [plan({ date: "2027-01-06" }, { ok: [far] })], castle), item("Lunch there", "food", [plan({ date: "2027-01-06" })], castle)))
    .toEqual({ Castle: [], "Lunch there": [] });
  expect(warned(item("Castle", "activity", [plan({ date: "2027-01-08" })], castle))).toEqual({ Castle: [] });
});

test("What one person proposes together is checked as one, and against nobody else's proposals", () => {
  const museum = plan({ date: "2027-01-05", time: "10:00", endTime: "12:00" });
  const propose = (id: string, by: string, time: string, more: Partial<Proposal> = {}): Proposal =>
    ({ id, item: id, by, at: ++n, times: { date: "2027-01-05", time, endTime: "13:00" }, ...more });
  const value = trip([item("Museum", "activity", [museum]), ...["Market", "Lunch", "Garden"].map(name => item(name, "activity", []))], {
    proposals: [
      propose("Market", "bot", "11:00"), propose("Lunch", "bot", "12:30"), propose("Garden", "ana", "12:00"),
      { id: "off", item: "Museum", plan: museum.id, by: "bot", at: ++n },
    ],
  });
  expect(Object.fromEntries(itinerary(value).proposed.map(({ entry, proposal }) => [proposal.id, entry.warnings]))).toEqual({
    Market: ["Overlaps Lunch"], Lunch: ["Overlaps Market"], Garden: [], off: [],
  });
});

test("A proposed plan is checked against the bed proposed with it", () => {
  const value = trip([item("Hotel", "stay", [], { lat: 35, lng: 135 }), item("Castle", "place", [], { lat: 36, lng: 135 })], {
    proposals: [
      { id: "Hotel", item: "Hotel", by: "bot", at: ++n, times: { date: "2027-01-05", end: "2027-01-07" } },
      { id: "Castle", item: "Castle", by: "bot", at: ++n, times: { date: "2027-01-06" } },
    ],
  });
  expect(itinerary(value).proposed.map(({ entry }) => entry.warnings)).toEqual([[], ["111 km from your stay"]]);
});

test("A proposed plan is checked at the hours everything would have once accepted", () => {
  const value = trip([
    item("Motel", "stay", [plan({ date: "2027-01-04", end: "2027-01-05" })], { zone: "America/Los_Angeles" }),
    item("Museum", "activity", [plan({ date: "2027-01-05", time: "10:00", endTime: "11:00" })]),
    item("Hotel", "stay", [], { zone: "America/New_York" }), item("Tour", "activity", [], { zone: "America/New_York" }),
  ], { proposals: [
    { id: "Hotel", item: "Hotel", by: "bot", at: ++n, times: { date: "2027-01-05", end: "2027-01-07" } },
    { id: "Tour", item: "Tour", by: "bot", at: ++n, times: { date: "2027-01-05", time: "10:15", endTime: "12:00" } },
  ] });
  expect(itinerary(value).proposed.map(({ entry }) => entry.warnings)).toEqual([[], ["Overlaps Museum"]]);
});

test("A proposed flight takes as long as it would once accepted", () => {
  const times = { date: "2027-01-05", time: "10:00", endTime: "14:00", zone: "Europe/Rome" };
  const hotel = item("Hotel", "stay", [plan({ date: "2027-01-05", end: "2027-01-08" })], { zone: "Asia/Tokyo" });
  const planned = itinerary(trip([hotel, item("Flight", "travel", [plan(times)])])).days.flatMap(day => day.rows).find(({ entry }) => entry.item.name === "Flight")!.entry;
  const [{ entry }] = itinerary(trip([hotel, item("Flight", "travel", [])], { proposals: [{ id: "Flight", item: "Flight", by: "bot", at: ++n, times }] })).proposed;
  expect([entry.zone, entry.endZone]).toEqual([planned.zone, planned.endZone]);
  expect(entry.endZone).toBe("Asia/Tokyo");
});

test("Stays that only share the day between them are separate choices", () => {
  const propose = (option: string, date: string, end: string): Proposal => ({ id: option, item: option, by: "bot", at: ++n, option, times: { date, end } });
  const legs = [["North", "2027-01-05", "2027-01-07"], ["South", "2027-01-05", "2027-01-07"], ["East", "2027-01-07", "2027-01-09"], ["West", "2027-01-07", "2027-01-09"]];
  const view = itinerary(trip(legs.map(([name]) => item(name, "stay", [])), { proposals: legs.map(([name, date, end]) => propose(name, date, end)) }));
  expect(choicesOf(view.proposed).map(({ options }) => options.map(({ name }) => name).sort())).toEqual([["North", "South"], ["East", "West"]]);
});

test("A proposed city counts its days and a proposed stay its nights", () => {
  const lasts = (type: ListItem["type"], end?: string) => {
    const [{ entry }] = itinerary(trip([item("Kyoto", type, [])], { proposals: [{ id: "a", item: "Kyoto", by: "bot", at: 1, times: { date: "2027-01-05", ...(end && { end }) } }] })).proposed;
    return proposedTimes(entry).length;
  };
  expect([lasts("city"), lasts("city", "2027-01-07"), lasts("stay", "2027-01-07")]).toEqual(["1 day", "3 days", "2 nights"]);
});

test("What someone would change has a line on its day, also where it is only a bar", () => {
  const city = plan({ date: "2027-01-05", end: "2027-01-07" });
  const change = (id: string, times?: PlanTimes): Proposal => ({ id, item: "Tokyo", plan: city.id, by: "bot", at: 1, ...(times && { times }) });
  const view = itinerary(trip([item("Tokyo", "city", [city])], { proposals: [change("move", { date: "2027-01-06", end: "2027-01-08" }), change("off")] }));
  const lines = view.days.map(day => dayWith(view.proposed, day, day.rows).lines.map(line => ("row" in line ? line.changes.map(({ kind }) => kind).sort() : line.ghost.kind)));
  expect(lines.slice(0, 2)).toEqual([[["move", "remove"]], ["move"]]);
});

test("A move between time zones says what really changes, also at the same hours", () => {
  const train = plan({ date: "2027-01-05", time: "10:00", endTime: "11:00" }, { zone: "Europe/Rome", endZone: "Europe/Rome" });
  const says = (zone: string, endZone: string) => {
    const [change] = itinerary(trip([item("Train", "travel", [train])], { proposals: [{ id: "a", item: "Train", plan: train.id, by: "bot", at: 1, times: { date: "2027-01-05", time: "10:00", endTime: "11:00", zone, endZone } }] })).proposed;
    return [moveText(change, false), moveText(change, true)];
  };
  expect(says("Europe/London", "Europe/London")).toEqual(["1h earlier", "1h later"]);
  expect(says("Europe/Rome", "Europe/London")).toEqual(["1h", "2h"]);
  expect(says("Europe/Athens", "Europe/Rome")).toEqual(["1h · 1h later", "2h · 1h earlier"]);
});

test("A plan without a time zone moves from the reader's own clock, which it is on until then", () => {
  const before = process.env.TZ;
  process.env.TZ = "America/Chicago";
  try {
    const train = plan({ date: "2027-01-05", time: "10:00", endTime: "11:00" });
    const view = (plans: Plan[], more: Partial<Trip> = {}) => itinerary(trip([item("Train", "travel", plans)], more));
    const zones = { zone: "America/New_York", endZone: "America/New_York" }, { by: _, at: __, id: ___, ...times } = train;
    const [change] = view([train], { proposals: [{ id: "a", item: "Train", plan: train.id, by: "bot", at: 1, times: { ...times, ...zones } }] }).proposed;
    expect(moveText(change, true)).toBe("1h earlier");
    // The same as what is next says before and after.
    const at = Date.parse("2027-01-05T14:30:00Z");
    expect([[train], [{ ...train, ...zones }]].map(plans => upNext(view(plans), placeNow(view(plans), at))?.soon)).toEqual(["In 1h 30m", "In 30m"]);
  } finally {
    if (before === undefined) delete process.env.TZ;
    else process.env.TZ = before;
  }
});

test("Suggestions never renumber the plan on a map, and need no pin where the plan has one", () => {
  const at = { lat: 35, lng: 135 }, place = (name: string) => item(name, "place", [], at), shrine = place("Shrine");
  const row = (item: ListItem, isProposed = false): ViewRow =>
    ({ id: `r${++n}`, item, name: item.name, warnings: [], ...(isProposed && { proposed: { kind: "add", proposal: { id: "s", item: item.id, by: "sam", at: 0 }, entry: { item, plan: plan({ date: "2027-01-03" }), warnings: [] } } }) });
  const first = [row(place("Garden"), true), row(shrine), row(place("Market")), row(shrine, true)], second = [row(shrine), row(place("Tower"), true)];
  numberPins([first, second]);
  expect([first, second].map(rows => rows.map(pinLabel))).toEqual([["A", "1", "2", ""], ["1", "B"]]);
});
