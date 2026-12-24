import { expect, test } from "bun:test";
import {
  displayDistanceMatch,
  displayTemperatureMatch,
  displayTimeMatch,
  findDistances,
  findTemperatures,
  findTimes,
  findUnits,
  followedByMeridiem,
  formatClock,
  formatClockText,
  matchLeadingUnitEquivalent,
  splitClockZone,
  tooltipDistances,
  tooltipTemperatures,
  tooltipTimes,
} from "./units.ts";

test("Distance detection parses miles, kilometers, speeds, ranges and decimals while ignoring non-distance text", () => {
  const found = findDistances(
    "Hike 12 km, loop 7.5 miles, dash 5-mile trail, pace ~2.5 km, stretch 10–15 km, route 3 to 5 mi, drive 100 km/h and gusts 15–20 mph.",
  );
  expect(found.map(m => [m.raw, m.value, m.max, m.unit, !!m.perHour, m.prefix])).toEqual([
    ["12 km", 12, undefined, "km", false, undefined],
    ["7.5 miles", 7.5, undefined, "mi", false, undefined],
    ["5-mile", 5, undefined, "mi", false, undefined],
    ["~2.5 km", 2.5, undefined, "km", false, "~"],
    ["10–15 km", 10, 15, "km", false, undefined],
    ["3 to 5 mi", 3, 5, "mi", false, undefined],
    ["100 km/h", 100, undefined, "km", true, undefined],
    ["15–20 mph", 15, 20, "mi", true, undefined],
  ]);

  // Minutes, millions, area, fuel economy, per-km prices, and equations must not match.
  expect(
    findDistances(
      "Wait 5m or 10 min; 5 mins; 2.5m users; 10 km² park; 5 sq mi; 15 km/L; $2/km; 1 mi = 1.61 km; Option 3 - 8 km",
    ).map(m => m.raw),
  ).toEqual(["8 km"]);
});

test("Distance detection collapses paired metric and imperial conversions while keeping same-unit options separate", () => {
  const samples = [
    "Airport is 12 km (~7.5 mi) away.",
    "Trail: 10–15 km (6–9 miles) or 5 km / 3.1 mi.",
    "Walk 10 km/day (~6.2 mi/day) and cruise 100 km/h (62 mph).",
  ];
  expect(samples.map(s => findDistances(s).map(m => [m.raw, m.value, m.max, m.unit, m.perUnit, m.collapsed]))).toEqual([
    [["12 km (~7.5 mi)", 12, undefined, "km", undefined, true]],
    [
      ["10–15 km (6–9 miles)", 10, 15, "km", undefined, true],
      ["5 km / 3.1 mi", 5, undefined, "km", undefined, true],
    ],
    [
      ["10 km/day (~6.2 mi/day)", 10, undefined, "km", "/day", true],
      ["100 km/h (62 mph)", 100, undefined, "km", undefined, true],
    ],
  ]);

  const separate = findDistances("Choose 5 km / 10 km loop.");
  expect(separate.map(m => [m.raw, m.collapsed])).toEqual([
    ["5 km", undefined],
    ["10 km", undefined],
  ]);
});

test("Temperature detection parses degree symbols, words, negative values and ranges while ignoring seats and floor codes", () => {
  const found = findTemperatures(
    "Room is 22°C, water 98.6°F, frost -5°C, mountain −10 to -2°C, afternoon 18°–24°C, oven 400 degrees F, crisp ~12 °c.",
  );
  expect(found.map(m => [m.raw, m.value, m.max, m.unit, m.precision, m.prefix])).toEqual([
    ["22°C", 22, undefined, "C", 0, undefined],
    ["98.6°F", 98.6, undefined, "F", 1, undefined],
    ["-5°C", -5, undefined, "C", 0, undefined],
    ["−10 to -2°C", -10, -2, "C", 0, undefined],
    ["18°–24°C", 18, 24, "C", 0, undefined],
    ["400 degrees F", 400, undefined, "F", 0, undefined],
    ["~12 °c", 12, undefined, "C", 0, "~"],
  ]);

  // Bare F/C (building floors, flight seats, gates) and equations must not match standalone.
  expect(
    findTemperatures("Meet on 3F or B1F, seat 14C and 22F, Gate 12C, 0°C = 32°F, Day 3 - 20°C").map(m => m.raw),
  ).toEqual(["20°C"]);
});

test("Temperature detection collapses paired °F/°C equivalents while keeping same-unit high/low pairs separate", () => {
  const collapsed = findTemperatures("Expect 22°C (72°F), 18–24°C (64–75F), or 72°F / 22C.");
  expect(collapsed.map(m => [m.raw, m.value, m.max, m.unit, m.collapsed])).toEqual([
    ["22°C (72°F)", 22, undefined, "C", true],
    ["18–24°C (64–75F)", 18, 24, "C", true],
    ["72°F / 22C", 72, undefined, "F", true],
  ]);

  const highLow = findTemperatures("Forecast: 24°C / 12°C");
  expect(highLow.map(m => [m.raw, m.value, m.collapsed])).toEqual([
    ["24°C", 24, undefined],
    ["12°C", 12, undefined],
  ]);
});

test("Distances and temperatures convert accurately (including negative temperatures) and combine cleanly with currencies", () => {
  const [dist] = findDistances("12 km (~7.5 mi)");
  expect(displayDistanceMatch(dist, "")).toBe("12 km (~7.5 mi)");
  expect(displayDistanceMatch(dist, "mi")).toBe("7.5 mi");
  expect(displayDistanceMatch(dist, "km")).toBe("12 km");
  expect(tooltipDistances(dist)).toEqual([
    { code: "mi", text: "7.5 mi" },
    { code: "km", text: "12 km" },
  ]);

  const [speed] = findDistances("100 km/h");
  expect(displayDistanceMatch(speed, "mi")).toBe("62 mph");
  expect(tooltipDistances(speed)).toEqual([
    { code: "mi", text: "62 mph" },
    { code: "km", text: "100 km/h" },
  ]);

  // 3-digit decimals like marathon distance stay decimal instead of European dot-thousands.
  const [marathon, lap] = findDistances("Marathon: 42.195 km; Lap 1.609 km");
  expect(marathon.value).toBe(42.195);
  expect(displayDistanceMatch(marathon, "mi")).toBe("26.2 mi");
  expect(lap.value).toBe(1.609);
  expect(displayDistanceMatch(lap, "mi")).toBe("1 mi");

  const [neg] = findTemperatures("-5°C");
  expect(displayTemperatureMatch(neg, "F")).toBe("23°F");
  expect(displayTemperatureMatch(neg, "C")).toBe("-5°C");

  const [body] = findTemperatures("98.6°F");
  expect(displayTemperatureMatch(body, "C")).toBe("37°C");

  const [tempRange] = findTemperatures("18–24°C (64–75°F)");
  expect(displayTemperatureMatch(tempRange, "")).toBe("18–24°C (64–75°F)");
  expect(displayTemperatureMatch(tempRange, "F")).toBe("64–75°F");
  expect(tooltipTemperatures(tempRange)).toEqual([
    { code: "F", text: "64–75°F" },
    { code: "C", text: "18–24°C" },
  ]);

  const mixed = findUnits("Drive 12 km (~7.5 mi) for $45 (~€41), weather 22°C (72°F).");
  expect(mixed.map(m => [m.kind, m.raw])).toEqual([
    ["distance", "12 km (~7.5 mi)"],
    ["currency", "$45 (~€41)"],
    ["temperature", "22°C (72°F)"],
  ]);

  expect(matchLeadingUnitEquivalent(" (~7.5 mi) away", dist)).toBe(" (~7.5 mi)".length);
  expect(matchLeadingUnitEquivalent(" (72°F) today", { ...neg, collapsed: false })).toBe(" (72°F)".length);
});

test("A range that names its unit once converts both ends, while a label or time before a spaced dash stays out of it", () => {
  const spans = (text: string) =>
    findUnits(text)
      .filter(m => m.kind === "distance" || m.kind === "temperature")
      .map(m => [m.raw, m.value, m.max]);
  expect(spans("Walk 5 - 10 km, highs 20 - 25°C, between 15 and 20°C, between -5 and 5 °C, between 3 and 5 miles")).toEqual([
    ["5 - 10 km", 5, 10],
    ["20 - 25°C", 20, 25],
    ["15 and 20°C", 15, 20],
    ["-5 and 5 °C", -5, 5],
    ["3 and 5 miles", 3, 5],
  ]);
  expect(spans("Day 3 – 20°C, Stage 4 — 12 km, May 3 - 8 km, 10:30 - 45 km, bus 3 and 5 km")).toEqual([
    ["20°C", 20, undefined],
    ["12 km", 12, undefined],
    ["8 km", 8, undefined],
    ["45 km", 45, undefined],
    ["5 km", 5, undefined],
  ]);
  const [range] = findDistances("5 - 10 km");
  expect(displayDistanceMatch(range, "mi")).toBe("3.1–6.2 mi");
});

test("Time detection parses 12h and 24h clock times and ranges while ignoring durations, ratios, ISO timestamps, timezone offsets and equations", () => {
  const found = findTimes(
    "Meet at 9:30 AM, dinner 7pm, midnight 12:00 a.m., noon 12pm, flight 14:30, early 08:05, open 9:00–17:00, brunch 9–11 AM, late 10:00–11:00 PM, bar 10:00–2:00 AM, close 10:00–12:00 AM, arrive between 10:00 and 11:00 PM, lunch 11:00–2:00 PM, club 22:00–02:00.",
  );
  expect(found.map(m => [m.raw, m.minutes, m.endMinutes, m.unit])).toEqual([
    ["9:30 AM", 570, undefined, "12h"],
    ["7pm", 1140, undefined, "12h"],
    ["12:00 a.m.", 0, undefined, "12h"],
    ["12pm", 720, undefined, "12h"],
    ["14:30", 870, undefined, "24h"],
    ["08:05", 485, undefined, "24h"],
    ["9:00–17:00", 540, 1020, "24h"],
    ["9–11 AM", 540, 660, "12h"],
    ["10:00–11:00 PM", 1320, 1380, "12h"],
    ["10:00–2:00 AM", 1320, 120, "12h"],
    ["10:00–12:00 AM", 1320, 0, "12h"],
    ["10:00 and 11:00 PM", 1320, 1380, "12h"],
    ["11:00–2:00 PM", 660, 840, "12h"],
    ["22:00–02:00", 1320, 120, "24h"],
  ]);

  expect(
    findTimes(
      "Timer 0:07 and 1:02:09, ratio 16:9, port localhost:3000, ISO 2027-01-05T14:30:00Z, ISO offset 2027-01-05T14:30:00-05:00, Meet at 15:00 UTC+02:00, GMT-07:00, offset -05:00, 14:00 = 2:00 PM, takes 2h, Day 3 – 10:00 AM, Sat 4/12 - 7 PM, 2027-04-05 - 6 PM, 2027-01-05 - 2 PM, 04.12 - 8 PM, Lunch 12:00–2:00, open 11:30–2:30, from 11:00 to 3:00",
    ).map(m => m.raw),
  ).toEqual(["15:00", "10:00 AM", "7 PM", "6 PM", "2 PM", "8 PM", "12:00", "11:30", "11:00"]);
});

test("Time detection collapses only matching 12h/24h equivalents and keeps distinct times separate", () => {
  const collapsed = findTimes("Boarding 14:30 (2:30 PM), doors 9:00 AM–5:00 PM (09:00–17:00), or 2:30 PM / 14:30.");
  expect(collapsed.map(m => [m.raw, m.minutes, m.endMinutes, m.unit, m.collapsed])).toEqual([
    ["14:30 (2:30 PM)", 870, undefined, "24h", true],
    ["9:00 AM–5:00 PM (09:00–17:00)", 540, 1020, "12h", true],
    ["2:30 PM / 14:30", 870, undefined, "12h", true],
  ]);

  const separate = findTimes("Trains 10:00 / 14:00, or 14:30 / 4 PM, or 14:30 (4 PM).");
  expect(separate.map(m => [m.raw, m.collapsed])).toEqual([
    ["10:00", undefined],
    ["14:00", undefined],
    ["14:30", undefined],
    ["4 PM", undefined],
    ["14:30", undefined],
    ["4 PM", undefined],
  ]);

  expect(displayTimeMatch(collapsed[0], "")).toBe("14:30 (2:30 PM)");
  expect(displayTimeMatch(collapsed[0], "12h")).toBe("2:30 PM");
  expect(displayTimeMatch(collapsed[0], "24h")).toBe("14:30");
  expect(tooltipTimes(collapsed[0])).toEqual([
    { code: "12h", text: "2:30 PM" },
    { code: "24h", text: "14:30" },
  ]);
  expect(displayTimeMatch(collapsed[1], "24h")).toBe("09:00–17:00");
  expect(displayTimeMatch(collapsed[1], "12h")).toBe("9:00 AM–5:00 PM");

  expect(matchLeadingUnitEquivalent(" (2:30 PM) sharp", { ...collapsed[0], collapsed: false })).toBe(" (2:30 PM)".length);
  expect(matchLeadingUnitEquivalent(" (4:00 PM) sharp", { ...collapsed[0], collapsed: false })).toBe(0);
  expect(formatClock("00:05", "12h")).toBe("12:05 AM");
  expect(formatClock("14:30", "12h")).toBe("2:30 PM");
  expect(formatClock("9:05", "24h")).toBe("09:05");
  expect(formatClockText("Closes at 17:00", "12h")).toBe("Closes at 5:00 PM");
  expect(formatClockText("Opens at 5:00", "12h")).toBe("Opens at 5:00 AM");
  expect(formatClockText("Opens at 5:00", "24h")).toBe("Opens at 05:00");
  expect(formatClockText("5:00–14:00", "12h")).toBe("5:00 AM–2:00 PM");
  expect(formatClockText("18:00–4:00", "12h")).toBe("6:00 PM–4:00 AM");
  expect(formatClockText("18:00–4:00", "24h")).toBe("18:00–04:00");
  expect(formatClockText("7:30–9:30", "12h")).toBe("7:30 AM–9:30 AM");
  expect(formatClockText("7:30–9:30", "24h")).toBe("07:30–09:30");
  expect(formatClockText("9:30", "12h")).toBe("9:30 AM");
  const [tenThirty] = findTimes("10:30");
  expect(followedByMeridiem(" PM", tenThirty, "10:30".length)).toBe(true);
  expect(followedByMeridiem("PM", tenThirty, "10:30".length)).toBe(true);
  expect(followedByMeridiem(" PM me", tenThirty, "10:30".length)).toBe(true);
  expect(followedByMeridiem(" sharp", tenThirty, "10:30".length)).toBe(false);
  expect(splitClockZone("2:30 PM")).toEqual({ at: "2:30 PM" });
  expect(splitClockZone("12:10 PM PDT")).toEqual({ at: "12:10 PM", zone: "PDT" });
  expect(splitClockZone("5:45 PM GMT+9")).toEqual({ at: "5:45 PM", zone: "GMT+9" });
  expect(splitClockZone("14:30 JST")).toEqual({ at: "14:30", zone: "JST" });
  expect(splitClockZone("14:30")).toEqual({ at: "14:30" });
});
