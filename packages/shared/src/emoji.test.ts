import { describe, expect, test } from "bun:test";
import {
  completedEmojiAt,
  customEmojiRanges,
  emojiBySlug,
  emojiTrigger,
  plainTextSummary,
  replaceStandardEmoji,
  resolveEmoji,
  searchEmoji,
  type Emoji,
} from "./index.ts";

describe("emoji", () => {
  test("Workspace custom emoji shadow standard shortcodes of the same name across lookup, search and auto-conversion", () => {
    const custom: Emoji[] = [
      { name: "fire", key: "k-fire" },
      { name: "party_parrot", key: "k-parrot" },
    ];

    expect(resolveEmoji("fire", custom)).toEqual({ kind: "custom", emoji: custom[0]! });
    expect(resolveEmoji("FIRE", custom)).toEqual({ kind: "custom", emoji: custom[0]! });
    expect(resolveEmoji("tada", custom)).toEqual({ kind: "standard", emoji: "🎉", slug: "tada" });

    const fireResults = searchEmoji("fire", custom, 5);
    expect(fireResults[0]).toEqual({ kind: "custom", slug: "fire", key: "k-fire" });
    expect(fireResults.some(r => r.kind === "standard" && r.slug === "fire")).toBe(false);

    expect(completedEmojiAt(":fire:", 6, custom)).toBeUndefined();
    expect(completedEmojiAt(":tada:", 6, custom)).toEqual({ start: 0, end: 6, emoji: "🎉", slug: "tada" });
    expect(replaceStandardEmoji(":fire: :tada: :party_parrot:", custom)).toBe(":fire: 🎉 :party_parrot:");
    expect(customEmojiRanges(":fire: `:fire:` :party_parrot:", custom)).toEqual([
      { start: 0, end: 6, emoji: custom[0]! },
      { start: 16, end: 30, emoji: custom[1]! },
    ]);
  });

  test("Emoji autocomplete and closing-colon conversion skip code spans, code fences, double colons and single-letter emoticons", () => {
    expect(emojiTrigger(":f", 2)).toBeUndefined();
    expect(emojiTrigger("hey :D", 6)).toBeUndefined();
    expect(emojiTrigger("hey :p", 6)).toBeUndefined();
    expect(emojiTrigger("10:30", 5)).toBeUndefined();
    expect(emojiTrigger("https://example", 10)).toBeUndefined();
    expect(emojiTrigger("std::vec", 8)).toBeUndefined();
    expect(emojiTrigger("use `:fi", 8)).toBeUndefined();
    expect(emojiTrigger("```\n:fi", 7)).toBeUndefined();
    expect(emojiTrigger("```\ncode\n```\n:fi", 16)).toEqual({ query: "fi", start: 13, end: 16 });
    expect(emojiTrigger("hello :+1", 9)).toEqual({ query: "+1", start: 6, end: 9 });
    expect(emojiTrigger("🔥:fi", 5)).toEqual({ query: "fi", start: 2, end: 5 });

    expect(completedEmojiAt("`:fire:`", 7)).toBeUndefined();
    expect(completedEmojiAt("std::x:", 7)).toBeUndefined();
    expect(completedEmojiAt("foo:fire:", 9)).toBeUndefined();
    expect(completedEmojiAt(":x:", 3)).toEqual({ start: 0, end: 3, emoji: "❌", slug: "x" });
    expect(completedEmojiAt("🔥:tada:", 8)).toEqual({ start: 2, end: 8, emoji: "🎉", slug: "tada" });
    expect(completedEmojiAt(":party_parrot::tada:", 20, [{ name: "party_parrot", key: "k" }])).toEqual({
      start: 14,
      end: 20,
      emoji: "🎉",
      slug: "tada",
    });
  });

  test("Standard emoji shortcodes render in plain text summaries while leaving inline code untouched", () => {
    expect(emojiBySlug("thumbsup")).toBe("👍");
    expect(emojiBySlug("+1")).toBe("👍");
    expect(emojiBySlug("thinking_face")).toBe("🤔");
    expect(plainTextSummary("Ship it :rocket: and use `:rocket:` in code")).toBe("Ship it 🚀 and use :rocket: in code");
    expect(plainTextSummary("foo:star:bar :star::tada:")).toBe("foo:star:bar ⭐🎉");
  });
});
