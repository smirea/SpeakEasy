import { expect, test } from "bun:test";
import { htmlKeys, parseDoc, replaceEntryLinks, rewriteBlocks } from "./blocks.ts";
import { compareItems, viewChart, viewItems, viewPoll, withPollTaps } from "./views.ts";
import type { ListItem, Trip } from "./trip.ts";

const casa = "0123456789abcdef", loft = "fedcba9876543210";
const item = (id: string, more: Partial<ListItem> = {}): ListItem =>
  ({ id, n: 1, key: id, name: "Casa", type: "stay", state: "idea", author: "sam", at: 0, votes: {}, plans: [], ...more });
const trip = (...unlisted: ListItem[]): Trip => ({ lists: [], seen: 0, unlisted });

test("A block inside a code fence is an example, and an unclosed or misspelled one says what is wrong", () => {
  expect(parseDoc("```\n:::poll one\n:::\n```")).toMatchObject({ parts: [{ kind: "text" }], problems: [] });
  expect(parseDoc(`:::items strip\n- [Casa](?item=${casa})`).problems).toHaveLength(1);
  expect(parseDoc(`:::items grid\n- [Casa](?item=${casa})\n:::`).problems[0]).toContain("strip, rows, map");
});

test("Rewriting a block leaves the text around it and the rows it doesn’t touch exactly as they were", () => {
  const text = "Hi  \n\n:::items rows list=1\n### Old town\n- [Casa (big)](https://a.b/c_(d)) — by the *park*\n- 09:30 Walk\n:::\n\tBye\n";
  expect(rewriteBlocks(text, () => undefined)).toBe(text);
  expect(rewriteBlocks(text, block => ({ body: replaceEntryLinks(block, ({ href }) => (href === "https://a.b/c_(d)" ? `?item=${casa}` : undefined)) })))
    .toBe(text.replace("https://a.b/c_(d)", `?item=${casa}`));
  expect(htmlKeys(":::html key=a1 title=\"x\"\n:::\n\n```\n:::html key=b2\n:::\n```")).toEqual(["a1"]);
});

test("Prices compare in one currency, and no cell is best when everything is the same", () => {
  const rates = { base: "USD", rates: { USD: 1, JPY: 150 }, at: 0 };
  const items = [item(casa, { price: 100, currency: "USD", rating: 4 }), item(loft, { price: 12_000, currency: "JPY", rating: 4 })];
  const best = (key: string) => compareItems(items, undefined, { rates }).find(row => row.key === key)!.cells.map(cell => cell.best);
  expect([best("price"), best("rating")]).toEqual([[false, true], [false, false]]);
});

test("A stop on a dated heading is checked against that day’s hours, and a deleted item stays as its name", () => {
  const [part] = parseDoc(`:::items days\n### 2027-01-04 Old town\n- 9:30 [Museum](?item=${casa})\n- [Gone](?item=${loft})\n:::`).parts;
  const [{ rows }] = viewItems(part as never, trip(item(casa, { type: "activity", details: { days: ["tue"] } })));
  expect(rows).toMatchObject([{ time: "09:30", warnings: [expect.any(String)] }, { name: "Gone", gone: true }]);
});

test("Votes follow the words of a choice, so moving or adding one keeps them", () => {
  const votes = { p: { Friday: ["sam", "kim"], Sunday: ["ana"] } };
  const view = (choices: string[]) => viewPoll({ kind: "poll", id: "p", several: true, question: "?", choices }, votes, "sam").choices.map(({ text, members, mine }) => [text, members.length, mine]);
  expect(view(["Monday", "Friday"])).toEqual([["Monday", 0, false], ["Friday", 2, true]]);
});

test("Votes on their way go on top of what the server says, so nobody else's are lost", () => {
  const polls = { p: { Friday: ["sam", "kim"], Sunday: ["ana"] }, q: { Yes: ["ana"] } };
  const tap = { poll: "p", choice: "Sunday", on: true, several: false };
  expect(withPollTaps(polls, [tap], "sam")).toEqual({ p: { Friday: ["kim"], Sunday: ["ana", "sam"] }, q: { Yes: ["ana"] } });
  // Saved already, but not yet known to be.
  expect(withPollTaps(withPollTaps(polls, [tap], "sam"), [tap, { ...tap, on: false }], "sam").p).toEqual({ Friday: ["kim"], Sunday: ["ana"] });
});

test("Item links outside Markdown’s allowed destinations keep only their label", () => {
  const [part] = parseDoc(":::items days\n- [Lobby](custom:room)\n- [Desk](mailto:desk@example.org)\n:::").parts;
  if (part.kind !== "items") throw new Error();
  expect(part.groups[0].entries).toEqual([{ name: "Lobby" }, { name: "Desk", href: "mailto:desk@example.org" }]);
});

test("A time is part of a poll’s choice, so votes for one time never count for another", () => {
  const [part] = parseDoc(":::poll one\nWhen?\n- 10:00 Breakfast\n- 11:00 Breakfast\n:::").parts;
  expect(part).toMatchObject({ choices: ["10:00 Breakfast", "11:00 Breakfast"] });
});

test("Prices in different currencies are never compared or drawn together without an exchange rate", () => {
  const saved = trip(item(casa, { price: 100, currency: "USD" }), item(loft, { price: 900, currency: "MXN" }));
  const [part] = parseDoc(`:::chart bar show=price\n- [Casa](?item=${casa})\n- [Loft](?item=${loft})\n:::`).parts;
  expect(viewChart(part as never, saved, { currency: "USD", rates: null }).series[0].values).toEqual([100, null]);
  expect(compareItems(saved.unlisted!, undefined, { rates: null })[0].cells.some(cell => cell.best)).toBe(false);
});

test("A price chart converts to the reader’s currency, or without one to the first price’s", () => {
  const rates = { base: "USD", rates: { USD: 1, JPY: 150, EUR: 0.5 }, at: 0 };
  const saved = trip(item(casa, { price: 100, currency: "USD" }), item(loft, { price: 15_000, currency: "JPY" }));
  const [part] = parseDoc(`:::chart bar show=price\n- [Casa](?item=${casa})\n- [Loft](?item=${loft})\n:::`).parts;
  const values = (currency: string) => viewChart(part as never, saved, { currency, rates }).series[0].values;
  expect([values(""), values("EUR")]).toEqual([[100, 100], [50, 50]]);
});

test("Bars start at zero, also when every number is below it", () => {
  const [part] = parseDoc(":::chart bar\n| Day | Low |\n|---|---|\n| Mon | -10 |\n| Tue | -5 |\n:::").parts;
  expect(viewChart(part as never, undefined, { rates: null }).ticks.at(-1)!.value).toBe(0);
});

test("A block that says nothing we know stays the text someone typed", () => {
  for (const block of [":::note\nBring cash\n:::", ":::chart bar show=\",\"\n- Bring cash\n:::"])
    expect(parseDoc(`Hi\n\n${block}`)).toMatchObject({ parts: [{ kind: "text", text: `Hi\n\n${block}` }], problems: [expect.any(String)] });
});

test("A misspelled view shows its places as rows, so one typo never hides a message", () => {
  expect(parseDoc(`:::items row\n- [Casa](?item=${casa})\n:::`)).toMatchObject({ parts: [{ kind: "items", view: "rows" }], problems: [expect.any(String)] });
});
