import type { Mcp } from "./mcp.ts";
import { fallback, needsInput, progress, result, stopped, type Snapshot } from "./turn.ts";
import type { Sessions, Turn } from "./session.ts";

type Thread = { title: string; threadId: string };
type Delivery = { threadId: string; runId: string | null; delivery?: string };

async function cli<T>(args: string[], message?: string): Promise<T> {
  const child = Bun.spawn(["t3", "thread", ...args, "--json"], {
    stdin: message ? new Blob([message]) : "ignore",
    stdout: "pipe",
    stderr: "ignore",
    timeout: 60000,
  });
  const [code, output] = await Promise.all([child.exited, child.stdout.text()]);
  if (code)
    throw new Error(
      `t3 thread ${args[0]} failed. Check the running T3 server and pass --project with a registered path or project ID.`,
    );
  try {
    return JSON.parse(output);
  } catch {
    throw new Error("Unexpected t3 output. Check your CLI version.");
  }
}

type Report = (text: string, input?: boolean) => Promise<void>;

export class T3 {
  constructor(
    private project: string,
    private mcp?: Mcp,
  ) {}
  private known = new Set<string>();

  async list() {
    let threads: Thread[];
    if (this.mcp) {
      const page = await this.mcp.list(this.project);
      this.project = page.id;
      threads = page.threads;
    } else {
      threads = await cli<Thread[]>(["list", "--project", this.project]);
    }
    for (const thread of threads) this.known.add(thread.threadId);
    return threads;
  }

  private async idle(threadId: string, report: Report, target?: { runId: string } | { marker: string }) {
    let count = 4;
    while (true) {
      const view = await cli<Snapshot>(["show", threadId, "--messages", String(count)]);
      if (view.thread.threadId !== threadId || view.thread.archived)
        throw new Error("Check the channel thread in T3 Code.");
      const activity = progress(view);
      if (!activity) {
        if (!target) return view;
        const found =
          "runId" in target
            ? view.messages.some(m => m.runId === target.runId)
            : view.messages.some(m => m.role === "user" && m.text.startsWith(target.marker));
        if (!found && view.messages.length === count && count < view.thread.itemCount) {
          count = Math.min(count * 4, view.thread.itemCount);
          continue;
        }
        if ("runId" in target && !found && view.thread.latestRunId !== target.runId) {
          throw new Error("Waiting for the sent run to appear in T3 Code.");
        }
        return view;
      }
      await report(activity, needsInput(view.thread));
      await Bun.sleep(2500);
    }
  }

  private async settle(mcp: Mcp, threadId: string, runId: string, report: Report) {
    let afterEvent = false;
    while (true) {
      const { thread, items, recentRuns } = await mcp.activity(threadId);
      const state = recentRuns.find(r => r.runId === runId)?.status;
      const settled = state && (state === "completed" || stopped(state));
      if (!settled) {
        const last = items.findLast(i => i.runId === runId);
        const messages =
          last?.type === "assistant_message" && last.text ? [{ role: "assistant", runId, text: last.text }] : [];
        await report(progress({ thread, messages }, last?.type) || "Working", needsInput(thread));
      }
      // Confirm events with a named wait. A timeout can still carry a
      // terminal status while T3 is starting a continuation after restart.
      const outcome = await mcp.wait(threadId, runId, !settled && !afterEvent);
      afterEvent = typeof outcome === "string";
      if (typeof outcome === "string") {
        if (outcome === "thread.needs_input") await report("Needs input in T3 Code", true);
        continue;
      }
      if (outcome.pendingQuestionRequestIds?.length) await report("Needs input in T3 Code", true);
      if (!outcome.timedOut && (stopped(outcome.status) || outcome.status === "completed")) return outcome;
      runId = outcome.runId;
      if (!outcome.timedOut) await Bun.sleep(2500);
    }
  }

  async run(sessions: Sessions, turn: Turn & { recover: boolean }, marker: string, prompt: string, report: Report) {
    let { threadId, runId } = turn;
    if (turn.answered) return null;
    if (threadId && !this.known.has(threadId)) {
      await this.list();
      if (!this.known.has(threadId))
        throw new Error("Channel thread missing from this T3 project. Check --project and archived threads.");
    }
    if (!runId) {
      // Only a lost receipt or a rediscovered thread needs a history scan.
      threadId ??= (await this.list()).find(t => t.title === turn.title)?.threadId ?? null;
      if (threadId) {
        const recover = turn.recover || !turn.threadId;
        if (this.mcp) {
          if (recover) runId = await this.mcp.find(threadId, { marker });
        } else {
          // Host send can answer a question, so wait even on fresh deliveries.
          const view = await this.idle(threadId, report, recover ? { marker } : undefined);
          const prior = view.messages.findLast(m => m.role === "user" && m.text.startsWith(marker));
          if (prior && !prior.runId) throw new Error("Waiting for T3 to assign the message to a run.");
          runId = prior?.runId ?? null;
        }
      }
      if (!runId) {
        await report("Working");
        const sent = this.mcp
          ? await this.mcp.call<Delivery>(threadId ? "t3_thread_send" : "t3_thread_launch", {
              ...(threadId ? { threadId, mode: "queue" } : { projectId: this.project, title: turn.title }),
              clientRequestId: marker,
              message: prompt,
            })
          : await cli<Delivery>(
              threadId ? ["send", threadId, "-"] : ["start", this.project, "-", "--title", turn.title],
              prompt,
            );
        if (sent.delivery === "answered" && threadId) {
          // A question arrived between show and send. The CLI consumed the
          // prompt as an answer. Retrying would submit the same input again.
          sessions.answered(turn, threadId);
          return null;
        }
        if (!sent.threadId || !sent.runId || (threadId && sent.threadId !== threadId)) {
          throw new Error("T3 did not start a turn. Check the thread in T3 Code.");
        }
        threadId = sent.threadId;
        runId = sent.runId;
        this.known.add(threadId);
      }
    }
    if (!threadId) throw new Error("Missing T3 thread receipt.");
    if (!turn.runId) sessions.attach(turn, threadId, runId);
    if (this.mcp) {
      const outcome = await this.settle(this.mcp, threadId, runId, report);
      const reply =
        outcome.status === "completed" && !sessions.get(turn.channel)!.handled
          ? await this.mcp.find(threadId, { runId: outcome.runId })
          : null;
      return result(outcome.status, reply);
    }
    return fallback(await this.idle(threadId, report, { runId }), runId);
  }
}
