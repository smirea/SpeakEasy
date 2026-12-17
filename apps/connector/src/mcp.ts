// T3's stateless MCP transport (2026-07-28). The host CLI doesn't expose
// events. An existing outside-client grant can accelerate the same read loop.
export class Milestones {
  constructor(private url: string, private token: string) {}

  private async request(method: string, name: string, args: object, signal: AbortSignal) {
    const version = "2026-07-28";
    const res = await fetch(this.url, {
      method: "POST", redirect: "error", signal,
      headers: {
        Authorization: "Bearer " + this.token, "Content-Type": "application/json",
        Accept: "application/json, text/event-stream", "Mcp-Method": method,
        "Mcp-Name": name, "Mcp-Protocol-Version": version,
      },
      body: JSON.stringify({
        jsonrpc: "2.0", id: 1, method,
        params: {
          name, arguments: args, ...(method === "events/stream" && { cursor: null }),
          _meta: {
            "io.modelcontextprotocol/protocolVersion": version,
            "io.modelcontextprotocol/clientCapabilities": { extensions: { "io.modelcontextprotocol/events": {} } },
            "io.modelcontextprotocol/clientInfo": { name: "chat-stf", version: "1" },
          },
        },
      }),
    });
    if (!res.ok) throw new Error(`T3 MCP returned HTTP ${res.status}.`);
    return res;
  }

  private async stream(name: string, threadId: string, signal: AbortSignal) {
    const response = await this.request("events/stream", name, { threadIds: [threadId] }, signal);
    let buffer = "";
    for await (const chunk of response.body!.pipeThrough(new TextDecoderStream())) {
      const lines = (buffer + chunk).split("\n");
      buffer = lines.pop()!;
      for (const line of lines) {
        if (!line.startsWith("data:")) continue;
        const message = JSON.parse(line.slice(5));
        if (message.method === "notifications/events/event" && message.params.data.threadId === threadId) return;
      }
    }
    throw new Error("T3 event stream ended.");
  }

  async wait(threadId: string, runId: string | null) {
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]);
    try {
      // Milestones are hints. Re-read on timeout too, covering restarts and
      // a settlement between the previous snapshot and subscription.
      await Promise.race([
        this.stream("thread.run_settled", threadId, signal),
        this.stream("thread.needs_input", threadId, signal),
        this.request("tools/call", "t3_thread_wait", { threadId, runId: runId ?? undefined, timeoutMs: 8000 }, signal)
          .then(async res => {
            const result = await res.json() as { result?: { isError?: boolean } };
            if (!result.result || result.result.isError) throw new Error("MCP wait failed.");
          }),
      ]);
    } catch {
      console.error("T3 MCP monitoring unavailable. Checking via the local CLI.");
      await Bun.sleep(2500);
    } finally {
      controller.abort();
    }
  }
}
