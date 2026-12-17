import { expect, test } from "bun:test";
import { Mcp, messages } from "./mcp.ts";

test("An MCP event can span network chunks and multiple data lines without losing Unicode", async () => {
  const bytes = new TextEncoder().encode(': ping\r\n\r\ndata: {"text":\r\ndata: "東京"}\r\n\r\ndata: {"n":2}\n\n');
  const response = new Response(
    new ReadableStream({
      start(stream) {
        for (const byte of bytes) stream.enqueue(Uint8Array.of(byte));
        stream.close();
      },
    }),
    { headers: { "Content-Type": "text/event-stream; charset=utf-8" } },
  );
  expect(await Array.fromAsync(messages(response))).toEqual([{ text: "東京" }, { n: 2 }]);
});

test("A later message cannot hide a wake receipt or replace the original run's complete answer", async () => {
  const marker = "[Chat abc through 4]";
  const thread = { threadId: "t", archived: false };
  const item = { sourceThreadId: "t", type: "assistant_message", itemId: "a", runId: "chat", status: "completed" };
  const timeline = [
    { ...item, type: "user_message", text: marker + "\nrequest" },
    { ...item, text: "The ", textTruncated: true, nextTextOffset: 4 },
    { ...item, type: "reasoning", text: "private" },
    { ...item, sourceThreadId: "child", text: "child reply" },
    { ...item, type: "user_message", runId: "next", text: "later" },
    { ...item, runId: "next", text: "unrelated reply" },
  ];
  class History extends Mcp {
    override async call<T>(_name: string, args: { beforePosition?: number; textOffset?: number }): Promise<T> {
      const end = args.beforePosition ?? timeline.length;
      const items = args.textOffset === 4 ? [{ ...item, text: "answer" }] : timeline.slice(end - 2, end);
      return { thread, items, earlierPosition: end > 2 ? end - 2 : null } as T;
    }
  }
  const history = new History("", "");
  expect(await history.find("t", { marker })).toBe("chat");
  expect(await history.find("t", { runId: "chat" })).toBe("The answer");
});
