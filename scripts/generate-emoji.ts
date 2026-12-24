// Builds packages/shared/src/emoji-catalog.json from the pinned emojibase-data devDependency.
// Strips unused skin variants and metadata while preserving Slack (iamcal) shortcode precedence and all search tags.
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import compact from "../packages/shared/node_modules/emojibase-data/en/compact.json";
import cldrShortcodes from "../packages/shared/node_modules/emojibase-data/en/shortcodes/emojibase.json";
import githubShortcodes from "../packages/shared/node_modules/emojibase-data/en/shortcodes/github.json";
import iamcalShortcodes from "../packages/shared/node_modules/emojibase-data/en/shortcodes/iamcal.json";

type ShortcodeMap = Record<string, string | string[] | undefined>;
const rgiEmoji = /^\p{RGI_Emoji}$/v;
const slugChars = /^[a-z0-9_+-]{1,32}$/i;
const preferPrimary: Record<string, string[]> = {
  "1F44D": ["thumbsup", "+1"],
  "1F44E": ["thumbsdown", "-1"],
};

const toList = (value: string | string[] | undefined): string[] =>
  !value ? [] : Array.isArray(value) ? value : [value];

const eligible = compact.filter(item => rgiEmoji.test(item.unicode));
const claimed = new Set<string>();
const slugsByHex = new Map<string, string[]>(eligible.map(item => [item.hexcode, []]));

function claim(hex: string, candidates: string[]) {
  const out = slugsByHex.get(hex)!;
  for (const raw of candidates) {
    const clean = raw.toLowerCase();
    if (!slugChars.test(clean) || claimed.has(clean)) continue;
    claimed.add(clean);
    out.push(clean);
  }
}

// Claim slugs in strict priority passes so earlier aliases never displace Slack (iamcal) shortcodes.
const iamcal = iamcalShortcodes as ShortcodeMap;
const github = githubShortcodes as ShortcodeMap;
const cldr = cldrShortcodes as ShortcodeMap;
for (const item of eligible) claim(item.hexcode, [...(preferPrimary[item.hexcode] ?? []), ...toList(iamcal[item.hexcode])]);
for (const item of eligible) claim(item.hexcode, toList(github[item.hexcode]));
for (const item of eligible) claim(item.hexcode, toList(cldr[item.hexcode]));

const rows: ([string, string] | [string, string, string])[] = [];
for (const item of eligible) {
  const slugs = slugsByHex.get(item.hexcode)!;
  if (!slugs.length) continue;
  const slugWords = new Set(slugs.flatMap(s => s.split(/[_-]+/)));
  const tags: string[] = [];
  const seen = new Set<string>();
  const addTag = (raw: string) => {
    const tag = raw.toLowerCase().trim();
    if (!tag || tag.includes(",") || slugWords.has(tag) || seen.has(tag)) return;
    seen.add(tag);
    tags.push(tag);
  };
  for (const tag of item.tags ?? []) addTag(tag);
  for (const word of item.label.split(/[^a-z0-9]+/i)) addTag(word);
  rows.push(tags.length ? [item.unicode, slugs.join(","), tags.join(",")] : [item.unicode, slugs.join(",")]);
}

const outPath = resolve(import.meta.dirname, "../packages/shared/src/emoji-catalog.json");
const json = JSON.stringify(rows) + "\n";
writeFileSync(outPath, json);
console.log(`Wrote ${rows.length} emoji (${claimed.size} slugs, ${json.length} bytes) to ${outPath}`);
