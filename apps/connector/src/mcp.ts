import { realpathSync } from "node:fs";
import { sep } from "node:path";
import type { Snapshot } from "./turn.ts";

type Project = { id: string; workspaceRoot: string };
type Thread = { threadId: string; title: string };
type Item = {
  type: string;
  status: string;
  runId: string | null;
  itemId: string;
  text: string | null;
  textTruncated: boolean;
  nextTextOffset?: number | null;
  sourceThreadId: string;
  subagentId?: string;
};
type Page = {
  thread: Snapshot["thread"];
  items: Item[];
  earlierPosition?: number;
  recentRuns: { runId: string; status: string }[];
};
type Wait = {
  threadId: string;
  runId: string;
  status: string;
  timedOut: boolean;
  pendingQuestionRequestIds?: string[];
};

export async function* messages(response: Response) {
  if (!response.headers.get("content-type")?.includes("text/event-stream")) {
    yield await response.json();
    return;
  }
  let buffer = "";
  for await (const chunk of response.body!.pipeThrough(new TextDecoderStream())) {
    const frames = (buffer + chunk).split(/\r?\n\r?\n/);
    buffer = frames.pop()!;
    for (const frame of frames) {
      const data = frame
        .split(/\r?\n/)
        .filter(line => line.startsWith("data:"))
        .map(line => line.slice(5))
        .join("\n");
      if (data.trim()) yield JSON.parse(data);
    }
  }
}

function canonical(path: string) {
  try {
    return realpathSync(path);
  } catch {
    return undefined;
  }
}

function projectId(projects: Project[], value: string) {
  const exact = projects.find(p => p.id === value);
  if (exact) return exact.id;
  const path = canonical(value);
  const match = projects
    .map(p => ({ id: p.id, root: canonical(p.workspaceRoot) ?? p.workspaceRoot }))
    .filter(p => path === p.root || path?.startsWith(p.root + sep))
    .sort((a, b) => b.root.length - a.root.length)[0];
  if (!match)
    throw new Error(
      "No T3 project matches. Pass --project with its T3 project ID or a path under its registered root.",
    );
  return match.id;
}

// Stateless MCP. The grant belongs only to the specified loopback endpoint.
export class Mcp {
  constructor(
    private url: string,
    private token: string,
  ) {}

  private async *request(method: string, name: string, args: object, signal: AbortSignal) {
    const version = "2026-07-28";
    const res = await fetch(this.url, {
      method: "POST",
      redirect: "error",
      signal,
      headers: {
        Authorization: "Bearer " + this.token,
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        "Mcp-Method": method,
        "Mcp-Name": name,
        "Mcp-Protocol-Version": version,
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method,
        params: {
          name,
          arguments: args,
          ...(method === "events/stream" && { cursor: null }),
          _meta: {
            "io.modelcontextprotocol/protocolVersion": version,
            "io.modelcontextprotocol/clientCapabilities": { extensions: { "io.modelcontextprotocol/events": {} } },
            "io.modelcontextprotocol/clientInfo": { name: "chat-stf", version: "1" },
          },
        },
      }),
    });
    if (!res.ok) throw new Error(`T3 MCP returned HTTP ${res.status}.`);
    yield* messages(res);
  }

  async call<T>(name: string, args: object, signal = AbortSignal.timeout(60000)): Promise<T> {
    for await (const message of this.request("tools/call", name, args, signal)) {
      if (message.method || message.id !== 1) continue;
      const result = message.result;
      if (!result || result.isError || message.error) break;
      if (result.structuredContent) return result.structuredContent;
      const text = result.content?.find((part: { type: string }) => part.type === "text")?.text;
      if (text) {
        try {
          return JSON.parse(text);
        } catch {
          break;
        }
      }
    }
    throw new Error(`T3 MCP ${name} failed. Check the grant and running T3 server.`);
  }

  private async pages<T>(key: "projects" | "threads", projectId?: string) {
    const rows: T[] = [];
    let cursor: number | null = 0;
    while (cursor !== null) {
      const name = key === "projects" ? "t3_project_list" : "t3_thread_list";
      const page: Partial<Record<typeof key, T[]>> & { nextCursor: number | null } = await this.call(name, {
        projectId,
        cursor,
        limit: 100,
      });
      const batch = page[key];
      if (!batch || (page.nextCursor !== null && !(page.nextCursor > cursor))) throw new Error("Invalid T3 list page.");
      rows.push(...batch);
      cursor = page.nextCursor;
    }
    return rows;
  }

  async list(project: string) {
    const id = projectId(await this.pages<Project>("projects"), project);
    return { id, threads: await this.pages<Thread>("threads", id) };
  }

  private async read(threadId: string, args: object) {
    const page = await this.call<Page>("t3_thread_read", { threadId, ...args });
    if (page.thread.threadId !== threadId || page.thread.archived)
      throw new Error("Check the channel thread in T3 Code.");
    return page;
  }

  async activity(threadId: string) {
    return this.read(threadId, { view: "activity", limit: 8, runLimit: 8, maxCharsPerItem: 128 });
  }

  // Search backwards, keeping tool output and reasoning out of chat entirely.
  async find(threadId: string, target: { marker: string } | { runId: string }) {
    let beforePosition: number | undefined;
    while (true) {
      const page = await this.read(threadId, { view: "messages", beforePosition, limit: 100, maxCharsPerItem: 512 });
      const item = page.items.findLast(
        i =>
          i.sourceThreadId === threadId &&
          !i.subagentId &&
          ("marker" in target
            ? i.type === "user_message" && i.text?.startsWith(target.marker)
            : i.type === "assistant_message" && i.runId === target.runId && i.status === "completed"),
      );
      if (item) {
        if (!item.runId) throw new Error("Waiting for T3 to assign the message to a run.");
        if ("marker" in target) return item.runId;
        let text = item.text ?? "";
        let chunk = item;
        let offset = 0;
        while (chunk.textTruncated) {
          if (!chunk.nextTextOffset || chunk.nextTextOffset <= offset) throw new Error("Incomplete T3 reply.");
          offset = chunk.nextTextOffset;
          const rest = await this.read(threadId, { itemId: item.itemId, textOffset: offset, maxCharsPerItem: 20000 });
          const next = rest.items.find(
            i =>
              i.itemId === item.itemId &&
              i.runId === item.runId &&
              i.sourceThreadId === threadId &&
              i.type === item.type &&
              i.status === "completed",
          );
          if (!next) throw new Error("Incomplete T3 reply.");
          text += next.text ?? "";
          chunk = next;
        }
        return text;
      }
      if (
        "runId" in target &&
        page.items.some(
          i => i.type === "user_message" && i.runId === target.runId && i.sourceThreadId === threadId && !i.subagentId,
        )
      )
        return null;
      if (page.earlierPosition == null) return null;
      if (page.earlierPosition >= (beforePosition ?? Infinity)) throw new Error("Invalid T3 timeline page.");
      beforePosition = page.earlierPosition;
    }
  }

  private async event(name: string, threadId: string, runId: string, signal: AbortSignal) {
    for await (const message of this.request("events/stream", name, { threadIds: [threadId] }, signal)) {
      const data = message.params?.data;
      if (
        message.method === "notifications/events/event" &&
        message.params.name === name &&
        data?.threadId === threadId &&
        (name === "thread.needs_input" || data.runId === runId)
      )
        return name;
    }
    throw new Error("T3 event stream ended.");
  }

  async wait(threadId: string, runId: string, listen: boolean) {
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]);
    try {
      // A dropped stream can't cancel the authoritative, bounded run wait.
      const wait = this.call<Wait>("t3_thread_wait", { threadId, runId, timeoutMs: 5000 }, signal);
      const result = listen
        ? await Promise.race([
            wait,
            Promise.any([
              this.event("thread.run_settled", threadId, runId, signal),
              this.event("thread.needs_input", threadId, runId, signal),
            ]).catch(() => wait),
          ])
        : await wait;
      if (typeof result === "string") return result;
      // The named wait follows a T3 restart continuation or a queued message
      // moved by Send now. Only that wait can name a replacement run.
      if (result.threadId !== threadId || !result.runId) throw new Error("Unexpected T3 wait receipt.");
      return result;
    } finally {
      controller.abort();
    }
  }
}
