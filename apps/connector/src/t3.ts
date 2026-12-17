import type { Milestones } from "./mcp.ts";
import { progress, type Snapshot } from "./turn.ts";
import type { Sessions, Turn } from "./session.ts";

type Thread = { title: string; threadId: string };
type Delivery = { threadId: string; runId: string | null; delivery?: string };

async function cli<T>(args: string[], message?: string): Promise<T> {
  const child = Bun.spawn(["t3", "thread", ...args, "--json"], {
    stdin: message ? new Blob([message]) : "ignore", stdout: "pipe", stderr: "ignore",
    timeout: 60000,
  });
  const [code, output] = await Promise.all([child.exited, child.stdout.text()]);
  if (code) throw new Error(`t3 thread ${args[0]} failed. Check the project and running T3 server.`);
  try { return JSON.parse(output); }
  catch { throw new Error("Unexpected t3 output. Check your CLI version."); }
}

export class T3 {
  constructor(private project: string, private events?: Milestones) {}
  private known = new Set<string>();

  async list() {
    const threads = await cli<Thread[]>(["list", "--project", this.project]);
    for (const thread of threads) this.known.add(thread.threadId);
    return threads;
  }

  private async idle(threadId: string, status: (s: string) => void, runId?: string) {
    let count = 4;
    while (true) {
      const view = await cli<Snapshot>(["show", threadId, "--messages", String(count)]);
      if (view.thread.archived) throw new Error("Unarchive the channel thread in T3 Code.");
      const activity = progress(view);
      if (!activity) {
        const found = runId
          ? view.thread.latestRunId === runId || view.messages.some(m => m.runId === runId)
          : view.messages.some(m => m.role === "user");
        if (!found && count < view.thread.itemCount) {
          count = Math.min(count * 4, view.thread.itemCount);
          continue;
        }
        if (runId && !found) throw new Error("Waiting for the sent run to appear in T3 Code.");
        return view;
      }
      status(activity);
      if (this.events && !view.thread.pendingRequestCount) {
        await this.events.wait(threadId, view.thread.activeRunId);
      } else await Bun.sleep(2500);
    }
  }

  async run(sessions: Sessions, turn: Turn, marker: string, prompt: string, status: (s: string) => void) {
    let { threadId, runId } = turn;
    if (threadId && !this.known.has(threadId)) {
      await this.list();
      if (!this.known.has(threadId)) throw new Error("Channel thread missing from this T3 project. Check --project and archived threads.");
    }
    if (!runId) {
      // A crash can land between T3 accepting a launch/send and saving its
      // receipt. Match the stable title and wake marker before resending.
      threadId ??= (await this.list()).find(t => t.title === turn.title)?.threadId ?? null;
      if (threadId) {
        // Host 'send' answers a pending question. Wait for human input in T3
        // instead of letting the next batch answer an approval or question.
        const view = await this.idle(threadId, status);
        runId = view.messages.findLast(m => m.role === "user" && m.text.startsWith(marker))?.runId ?? null;
      }
      if (!runId) {
        status("Working");
        const args = threadId ? ["send", threadId, "-"] : ["start", this.project, "-", "--title", turn.title];
        const sent = await cli<Delivery>(args, prompt);
        if (sent.delivery === "answered" || !sent.threadId || !sent.runId) {
          throw new Error("T3 did not start a turn. Check the thread in T3 Code.");
        }
        threadId = sent.threadId;
        runId = sent.runId;
        this.known.add(threadId);
      }
    }
    if (!threadId) throw new Error("Missing T3 thread receipt.");
    if (!turn.runId) sessions.attach(turn, threadId, runId);
    const view = await this.idle(threadId, status, runId);
    return { view, runId };
  }
}
