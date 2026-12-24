import { expect, test } from "bun:test";
import { parseDoc } from "./blocks.ts";
import { markdownParser, type MarkdownTokens } from "./markdown.ts";
import { amountRest, layoutPage, tableCells, tableLook } from "./pageLayout.ts";

const look = (text: string) => tableLook(tableCells(markdownParser.lexer(text)[0] as MarkdownTokens.Table));

test("A table is drawn as what it is about: key numbers, a bill, choices or records", () => {
  expect(look("| Nights | People |\n|---|---|\n| 6 | 3 |").kind).toBe("facts");
  expect(look("| Part | Cost |\n|---|---|\n| Stay | $400 |\n| Food | $100 |\n| **Total** | **$500** |")).toEqual({ kind: "bill", total: 2, shares: [1, 0.25, undefined] });
  expect(look("| | **Train** | Car |\n|---|---|---|\n| Time | 2 h | 3 h |\n| Cost | $20 | $60 |")).toMatchObject({ kind: "choices", pick: 1 });
  expect(look("| Town | Verdict | Drive |\n|---|---|---|\n| **Sintra** | Go | 40 min |\n| Évora | Skip | 90 min |")).toMatchObject({ kind: "records", pick: 0, verdict: 1 });
});

test("A bill in two currencies shows no shares, which would compare amounts that don’t compare", () => {
  expect(look("| Part | Cost |\n|---|---|\n| Stay | $400 |\n| Food | €100 |\n| **Total** | **$510** |")).toEqual({ kind: "bill", total: 2 });
});

test("A range in a bill counts as its middle", () => {
  expect(look("| Part | Cost |\n|---|---|\n| Stay | $150–$250 |\n| Food | $80–120 |\n| Train | $50 |\n| **Total** | **$350** |")).toEqual({ kind: "bill", total: 3, shares: [1, 0.5, 0.25, undefined] });
});

test("A comma inside an amount belongs to it, and one before words ends it", () => {
  expect(["2,050 MXN", "2,050 MXN, with insurance", "Included, with insurance"].map(amountRest)).toEqual([undefined, 9, undefined]);
});

test("Every word and block of a page is on its cover or in one section, at the place it was written", () => {
  const { parts } = parseDoc("![River](https://a.b/c.jpg)\n\nSix days.\n\n| Nights | People |\n|---|---|\n| 6 | 3 |\n\nBefore.\n\n## Stays\nTwo are left.\n\n:::poll one\nWhich?\n- A\n- B\n:::\n\nAfter.\n\n## Food\nEat well.");
  const { cover, sections } = layoutPage(parts);
  expect(cover).toMatchObject({ photos: [{ src: "https://a.b/c.jpg" }], lead: "Six days.", facts: expect.stringContaining("| 6 | 3 |") });
  expect(sections.map(({ title, intro, parts }) => [title, intro, parts.map(({ part, index }) => [part.kind === "text" ? part.text : part.kind, index])])).toEqual([
    [undefined, undefined, [["Before.", 1]]],
    ["## Stays", "Two are left.", [["poll", 2], ["After.", 3]]],
    ["## Food", undefined, [["Eat well.", 3]]],
  ]);
});
