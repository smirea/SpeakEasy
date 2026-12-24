import { describe, expect, test } from "bun:test";
import {
  completedEmojiAt,
  customEmojiRanges,
  emojiBySlug,
  emojiRanges,
  emojiTrigger,
  replaceStandardEmoji,
  resolveEmoji,
  scanEmojiSegment,
  searchEmoji,
} from "./emoji.ts";
import { plainTextSummary, type Emoji } from "./index.ts";

describe("emoji", () => {
  test("Workspace custom emoji shadow standard shortcodes and still match adjacent to words", () => {
    const custom: Emoji[] = [
      { name: "fire", key: "k-fire" },
      { name: "happy", key: "k-happy" },
    ];

    expect(resolveEmoji("fire", custom)).toEqual({ kind: "custom", emoji: custom[0]! });
    expect(resolveEmoji("FIRE", custom)).toEqual({ kind: "custom", emoji: custom[0]! });
    expect(resolveEmoji("tada", custom)).toEqual({ kind: "standard", emoji: "🎉", slug: "tada" });

    const fireResults = searchEmoji("fire", custom, 5);
    expect(fireResults[0]).toEqual({ kind: "custom", slug: "fire", key: "k-fire" });
    expect(fireResults.some(r => r.kind === "standard" && r.slug === "fire")).toBe(false);

    expect(completedEmojiAt(":fire:", 6, custom)).toBeUndefined();
    expect(completedEmojiAt(":tada:", 6, custom)).toEqual({ start: 0, end: 6, emoji: "🎉", slug: "tada" });
    expect(customEmojiRanges("yay:happy: `:happy:` :fire:", custom)).toEqual([
      { kind: "custom", start: 3, end: 10, emoji: custom[1]! },
      { kind: "custom", start: 21, end: 27, emoji: custom[0]! },
    ]);
    expect(plainTextSummary("_Shipped :tada:_ :fire: `:tada:`", 160, false, text => replaceStandardEmoji(text, custom))).toBe(
      "Shipped 🎉 :fire: :tada:",
    );
  });

  test("Autocomplete, closing-colon conversion and rendering skip emoticons, double colons, code, links and table alignment rows", () => {
    const custom: Emoji[] = [{ name: "happy", key: "k-happy" }];

    // Emoticons with noses or repeated letters must never hijack Enter.
    expect(emojiTrigger(":f", 2)).toBeUndefined();
    expect(emojiTrigger("hey :D", 6)).toBeUndefined();
    expect(emojiTrigger("hey :p", 6)).toBeUndefined();
    expect(emojiTrigger("We did it :-D", 13)).toBeUndefined();
    expect(emojiTrigger("cheeky :-P", 10)).toBeUndefined();
    expect(emojiTrigger("whoa :-O", 8)).toBeUndefined();
    expect(emojiTrigger("lol :DD", 7)).toBeUndefined();
    expect(emojiTrigger("nice :PP", 8)).toBeUndefined();
    expect(emojiTrigger("wow :OO", 7)).toBeUndefined();
    expect(emojiTrigger("see you at :30", 14)).toBeUndefined();
    expect(emojiTrigger("starts at :00", 13)).toBeUndefined();
    expect(emojiTrigger("10:30", 5)).toBeUndefined();
    expect(emojiTrigger("std::ro", 7, custom)).toBeUndefined();
    expect(emojiTrigger("https://example.com/?q=:ro", 26)).toBeUndefined();
    expect(emojiTrigger("[see :fi](https://example.com)", 8)).toBeUndefined();
    expect(emojiTrigger("`curl https://example.com -d :fi", 32)).toBeUndefined();
    expect(emojiTrigger("use `:fi", 8)).toBeUndefined();
    expect(emojiTrigger("> ```\n> :fi", 11)).toBeUndefined();
    expect(emojiTrigger("    x = :fi", 11)).toBeUndefined();

    // Valid triggers including +1/-1, zzz/llama, and chained after valid emoji.
    expect(emojiTrigger("hello :+1", 9)).toEqual({ query: "+1", start: 6, end: 9 });
    expect(emojiTrigger("nope :-1", 8)).toEqual({ query: "-1", start: 5, end: 8 });
    expect(emojiTrigger("keep it :100", 12)).toEqual({ query: "100", start: 8, end: 12 });
    expect(emojiTrigger("sleep :zz", 9)).toEqual({ query: "zz", start: 6, end: 9 });
    expect(emojiTrigger("pet :ll", 7)).toEqual({ query: "ll", start: 4, end: 7 });
    expect(emojiTrigger("🔥:fi", 5)).toEqual({ query: "fi", start: 2, end: 5 });
    expect(emojiTrigger(":happy::ro", 10, custom)).toEqual({ query: "ro", start: 7, end: 10 });
    expect(emojiTrigger("```\ncode\n```\n:fi", 16)).toEqual({ query: "fi", start: 13, end: 16 });

    // Table alignment colons must stay aligned with offsets below the table.
    const tableDoc = "A | B\n:-----:|---\na | b\n\n:happy:";
    expect(customEmojiRanges(tableDoc, custom)).toEqual([
      { kind: "custom", start: tableDoc.indexOf(":happy:"), end: tableDoc.length, emoji: custom[0]! },
    ]);
    const tableTrigger = "A | B\n:-----:|---\na | b\n\n:ha";
    expect(emojiTrigger(tableTrigger, tableTrigger.length, custom)).toEqual({
      query: "ha",
      start: tableTrigger.indexOf(":ha"),
      end: tableTrigger.length,
    });

    // Protected contexts for full-document rendering and closing-colon conversion.
    expect(emojiRanges("std::thread::id `code :fire:` foo:star:bar", custom)).toEqual([]);
    expect(completedEmojiAt("`:fire:`", 7)).toBeUndefined();
    expect(completedEmojiAt("`curl https://example.com -d :fire:`", 35)).toBeUndefined();
    expect(completedEmojiAt("`curl https://example.com -d :fire:", 35)).toBeUndefined();
    expect(completedEmojiAt("[see :fire:](https://example.com)", 11)).toBeUndefined();
    expect(completedEmojiAt("use `:fire:", 11)).toBeUndefined();
    expect(completedEmojiAt("`code` :fire:", 13)).toEqual({ start: 7, end: 13, emoji: "🔥", slug: "fire" });
    expect(completedEmojiAt("> ```\n> :rocket:", 16)).toBeUndefined();
    expect(completedEmojiAt("    x = :rocket:", 16)).toBeUndefined();
    expect(completedEmojiAt("https://example.com/?q=:rocket:", 31)).toBeUndefined();
    expect(completedEmojiAt("std::thread:", 12)).toBeUndefined();
    expect(completedEmojiAt(":x:", 3)).toEqual({ start: 0, end: 3, emoji: "❌", slug: "x" });
    expect(completedEmojiAt(":happy::rocket:", 15, custom)).toEqual({
      start: 7,
      end: 15,
      emoji: "🚀",
      slug: "rocket",
    });
  });

  test("Catalog keeps Slack shortcode precedence, everyday keyword queries, and linear-time chain scanning", () => {
    expect(emojiBySlug("thumbsup")).toBe("👍");
    expect(emojiBySlug("+1")).toBe("👍");
    expect(emojiBySlug("thinking_face")).toBe("🤔");
    expect(emojiBySlug("point_up")).toBe("☝️");
    expect(emojiBySlug("point_up_2")).toBe("👆");
    expect(emojiBySlug("train")).toBe("🚋");
    expect(emojiBySlug("pencil")).toBe("📝");
    expect(emojiBySlug("up")).toBe("🆙");
    expect(emojiBySlug("sun_behind_cloud")).toBe("🌥️");

    expect(searchEmoji("laugh", [], 5).some(r => r.kind === "standard" && r.emoji === "😂")).toBe(true);
    expect(searchEmoji("lol", [], 5).some(r => r.kind === "standard" && r.emoji === "😂")).toBe(true);
    expect(searchEmoji("thanks", [], 5).some(r => r.kind === "standard" && r.emoji === "🙏")).toBe(true);
    expect(searchEmoji("thumbs up", [], 3)[0]).toEqual({ kind: "standard", slug: "thumbsup", emoji: "👍" });
    expect(searchEmoji("red heart", [], 3)[0]).toEqual({ kind: "standard", slug: "red_heart", emoji: "❤️" });
    expect(searchEmoji("ice cream", [], 3).some(r => r.kind === "standard" && r.slug === "ice_cream")).toBe(true);
    expect(searchEmoji("palm tree", [], 3)[0]).toEqual({ kind: "standard", slug: "palm_tree", emoji: "🌴" });
    expect(searchEmoji("party face", [{ name: "party-face", key: "k1" }], 3)[0]).toEqual({
      kind: "custom",
      slug: "party-face",
      key: "k1",
    });

    // 30,000 adjacent `:x:` tokens must scan linearly without stack overflow.
    const chain = ":x:".repeat(30_000);
    expect(scanEmojiSegment(chain).length).toBe(30_000);
  });
});
