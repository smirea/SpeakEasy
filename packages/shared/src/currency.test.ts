import { expect, test } from "bun:test";
import { displayCurrencyMatch, findCurrencies, matchLeadingEquivalent, tooltipCurrencies, tooltipPrices } from "./currency.ts";
import type { Rates } from "./trip.ts";

const rates: Rates = {
  base: "USD",
  rates: { USD: 1, EUR: 0.9, MXN: 20, RON: 4.5, GBP: 0.8, JPY: 150 },
  at: 0,
};

test("Currency detection parses symbols, ISO codes, European decimals, dot-thousands, suffixes and magnitudes across common formats", () => {
  const found = findCurrencies(
    "Stay is $180, dinner €45, wine 12,50 €, rent 1.840 €, total 8.280 RON, hotel 1.840 lei, villa 1.250,50 €, micro $0.005, entry 210 MXN, cab 50 lei, flight ¥15,000, deposit $1.5k, local $3,550 MXN, bonus +310 MXN/pp and ~$2.51 /kg.",
  );
  expect(found.map(m => [m.raw, m.amount, m.currency, m.prefix])).toEqual([
    ["$180", 180, "USD", undefined],
    ["€45", 45, "EUR", undefined],
    ["12,50 €", 12.5, "EUR", undefined],
    ["1.840 €", 1840, "EUR", undefined],
    ["8.280 RON", 8280, "RON", undefined],
    ["1.840 lei", 1840, "RON", undefined],
    ["1.250,50 €", 1250.5, "EUR", undefined],
    ["$0.005", 0.005, "USD", undefined],
    ["210 MXN", 210, "MXN", undefined],
    ["50 lei", 50, "RON", undefined],
    ["¥15,000", 15000, "JPY", undefined],
    ["$1.5k", 1500, "USD", undefined],
    ["$3,550 MXN", 3550, "MXN", undefined],
    ["+310 MXN", 310, "MXN", "+"],
    ["~$2.51", 2.51, "USD", "~"],
  ]);
});

test("Currency detection collapses bracketed and slash-separated conversions into one primary price without duplicating currencies", () => {
  const samples = [
    "First choice · MXN 10,650 (~$533) for three",
    "Yep, I’ll show both — 1,000 MXN ($50).",
    "Flight is $178 (MXN 3,550 / €164) or €50 / $54.",
    "Shared van MXN 3,550/pp (~$178/pp) and MXN 1,500–2,400 (~$75–$120).",
  ];
  const results = samples.map(s => findCurrencies(s).map(m => [m.raw, m.amount, m.max, m.currency, m.unit, m.collapsed]));
  expect(results).toEqual([
    [["MXN 10,650 (~$533)", 10650, undefined, "MXN", undefined, true]],
    [["1,000 MXN ($50)", 1000, undefined, "MXN", undefined, true]],
    [
      ["$178 (MXN 3,550 / €164)", 178, undefined, "USD", undefined, true],
      ["€50 / $54", 50, undefined, "EUR", undefined, true],
    ],
    [
      ["MXN 3,550/pp (~$178/pp)", 3550, undefined, "MXN", "/pp", true],
      ["MXN 1,500–2,400 (~$75–$120)", 1500, 2400, "MXN", undefined, true],
    ],
  ]);

  // Same-currency breakdowns and options stay separate instead of collapsing.
  const separate = findCurrencies("~$554 for 3 incl. weight (~$526 base · ~$175 pp promo) or $50 / $75");
  expect(separate.map(m => [m.raw, m.amount, m.currency, m.collapsed])).toEqual([
    ["~$554", 554, "USD", undefined],
    ["~$526", 526, "USD", undefined],
    ["~$175", 175, "USD", undefined],
    ["$50", 50, "USD", undefined],
    ["$75", 75, "USD", undefined],
  ]);
});

test("Price ranges keep both bounds together and exchange rate equations and non-price text are ignored", () => {
  const ranges = findCurrencies("Driver ~$80 – ~$120, hotel $100–150/night, museum 50–80 EUR, flight $1.5k–2k.");
  expect(ranges.map(m => [m.raw, m.amount, m.max, m.currency, m.prefix])).toEqual([
    ["~$80 – ~$120", 80, 120, "USD", "~"],
    ["$100–150", 100, 150, "USD", undefined],
    ["50–80 EUR", 50, 80, "EUR", undefined],
    ["$1.5k–2k", 1500, 2000, "USD", undefined],
  ]);

  // Exchange rate equations, ambiguous words, version numbers and unsupported dollar currencies never convert.
  expect(
    findCurrencies(
      "mid-market ~19.96 MXN = $1 USD (18 Dec 2026); TRY 2 options on PHP 8.3; 10 pounds; 4.9★ (311); 08:00–17:00; $500 COP; BONUS$50; Option 3 - 50 EUR",
    ).map(m => m.raw),
  ).toEqual(["50 EUR"]);
});

test("Detected prices format in the viewer's preferred currency and build tooltip values for every configured currency", () => {
  const [match] = findCurrencies("MXN 10,650 (~$533)");
  expect(displayCurrencyMatch(match, "", rates)).toBe("MXN 10,650 (~$533)");
  expect(displayCurrencyMatch(match, "USD", rates)).toBe("$533");
  expect(displayCurrencyMatch(match, "EUR", rates)).toBe("€479");
  expect(displayCurrencyMatch(match, "MXN", rates)).toBe("MX$10,650");

  const codes = tooltipCurrencies([], rates, "USD", "JPY");
  expect(codes).toEqual(["USD", "EUR", "MXN", "RON", "JPY"]);
  expect(tooltipPrices(match, ["USD", "EUR", "MXN", "RON"], rates).map(row => row.code)).toEqual([
    "USD",
    "EUR",
    "MXN",
    "RON",
  ]);
  expect(matchLeadingEquivalent(" (~$533) for three", "MXN")).toBe(" (~$533)".length);
  expect(matchLeadingEquivalent(" (~$526 base)", "USD")).toBe(0);
});
