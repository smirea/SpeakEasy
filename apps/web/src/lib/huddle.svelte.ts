import { SvelteSet } from "svelte/reactivity";
import { huddleReconnectMs } from "@repo/shared";
import { HuddleEngine } from "./huddle.ts";
import type { Room } from "./room.svelte.ts";

const reloadKey = "speakeasy:huddle";

export class Voice extends HuddleEngine {
  channel = $state("");
  peer = $state("");
  muted = $state(false);
  leaving = $state(false);
  needsAudioResume = $state(false);
  speaking = new SvelteSet<string>();
  failed = new SvelteSet<string>();
  connected = new SvelteSet<string>();

  constructor(private workspace: Room) {
    super(workspace);
  }

  saveForReload() {
    if (!this.call || this.leaving) return;
    try {
      sessionStorage.setItem(reloadKey, JSON.stringify({
        user: this.workspace.user, space: this.workspace.space.id, channel: this.channel, call: this.call, muted: this.muted,
        deadline: this.deadline || Date.now() + huddleReconnectMs,
      }));
    } catch {
      // Storage can be unavailable in private browsing.
    }
  }

  restore() {
    try {
      const raw = sessionStorage.getItem(reloadKey);
      sessionStorage.removeItem(reloadKey);
      // Pagehide also fires on navigation. Only a refresh should reopen the microphone.
      const navigation = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming;
      if (!raw || navigation?.type !== "reload") return;
      const { user, space, channel, call, muted, deadline } = JSON.parse(raw);
      const remaining = deadline - Date.now();
      if (user !== this.workspace.user || space !== this.workspace.space.id || !(remaining > 0 && remaining <= huddleReconnectMs))
        return;
      if (!call?.id || !call.peer || !channel || typeof muted !== "boolean") return;
      this.channel = channel;
      this.call = call;
      this.muted = muted;
      this.waitForReconnect(deadline);
    } catch {
      // A missing or unreadable snapshot should never prevent the workspace from opening.
    }
  }
}
