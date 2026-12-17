import type { Ping } from "@repo/shared";

export class Workspace {
  constructor(
    readonly base: string,
    private token: string,
  ) {}

  async request(path: string, method = "GET", data?: unknown) {
    // Tool responses pass straight through the local Unix socket. Bun otherwise
    // decodes the upstream body while forwarding its original encoding header.
    const headers = new Headers({ Authorization: "Bearer " + this.token, "Accept-Encoding": "identity" });
    if (data && !(data instanceof FormData)) headers.set("Content-Type", "application/json");
    return fetch(this.base + path, {
      method,
      headers,
      redirect: "error",
      signal: AbortSignal.timeout(60000),
      body: data instanceof FormData ? data : JSON.stringify(data),
    });
  }

  async json<T>(path: string, data?: unknown): Promise<T> {
    const res = await this.request(path, data === undefined ? "GET" : "POST", data);
    if (!res.ok) throw new Error(`Chat ${path.split("?")[0]} failed (HTTP ${res.status}).`);
    return res.status === 204 ? (undefined as T) : (res.json() as Promise<T>);
  }

  listen(machine: string, onWake: (ping: Ping) => void) {
    const url = new URL(this.base + "/socket");
    url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
    url.searchParams.set("machine", machine);
    const activity = new Map<string, string>();
    let socket: WebSocket;
    let backoff = 1000;
    function send(channel: string, text: string) {
      if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type: "status", channel, text }));
    }
    const connect = () => {
      const ws = new WebSocket(url, { headers: { Authorization: "Bearer " + this.token } });
      socket = ws;
      let alive = true;
      const timer = setInterval(() => {
        if (!alive || ws.readyState !== WebSocket.OPEN) return ws.terminate();
        alive = false;
        ws.send("ping");
      }, 25000);
      ws.onopen = () => {
        backoff = 1000;
        for (const [channel, text] of activity) send(channel, text);
      };
      ws.onmessage = ({ data }) => {
        alive = true;
        if (data === "pong" || typeof data !== "string") return;
        let ping: Ping;
        try {
          ping = JSON.parse(data);
        } catch {
          return;
        }
        if (ping?.type === "wake" && /^[0-9a-f]{16}$/.test(ping.channel) && Number.isSafeInteger(ping.through))
          onWake(ping);
      };
      ws.onerror = () => ws.terminate();
      ws.onclose = ({ code }) => {
        clearInterval(timer);
        if (code === 4001 || code === 4009) {
          console.error(code === 4001 ? "Agent access revoked." : "Another connector took over this account.");
          process.exit(1);
        }
        console.error("Chat socket closed. Reconnecting…");
        setTimeout(connect, backoff);
        backoff = Math.min(30000, backoff * 2);
      };
    };
    connect();
    return (channel: string, text: string) => {
      if (activity.get(channel) === text) return;
      if (text) activity.set(channel, text);
      else activity.delete(channel);
      send(channel, text);
    };
  }
}

// One worker per channel. A wake may arrive after the server commits an ack
// but before its response reaches us, so remember it across the await.
export function queue(deliver: (channel: string) => Promise<number | undefined>) {
  const pending = new Map<string, number>();
  async function drain(channel: string) {
    let delay = 1000;
    while (true) {
      try {
        const target = pending.get(channel)!;
        const through = await deliver(channel);
        if (pending.get(channel)! <= (through ?? target)) {
          pending.delete(channel);
          return;
        }
        delay = 1000;
      } catch (error) {
        console.error(error instanceof Error ? error.message : "Delivery failed.", "Retrying…");
        await Bun.sleep(delay);
        delay = Math.min(30000, delay * 2);
      }
    }
  }
  return ({ channel, through }: Ping) => {
    const previous = pending.get(channel);
    pending.set(channel, Math.max(previous ?? 0, through));
    if (previous === undefined) void drain(channel);
  };
}
