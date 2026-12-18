<script module lang="ts">
  import { createSubscriber } from "svelte/reactivity";

  // All active rows share a clock. Hidden tabs catch up from the server timestamp on return.
  const trackClock = createSubscriber(update => {
    let timer: ReturnType<typeof setInterval>;
    function resume() {
      clearInterval(timer);
      if (!document.hidden) {
        timer = setInterval(update, 1000);
        update();
      }
    }
    document.addEventListener("visibilitychange", resume);
    if (!document.hidden) timer = setInterval(update, 1000);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", resume);
    };
  });

  function elapsed(ms: number) {
    const seconds = Math.max(0, Math.floor(ms / 1000));
    const minutes = Math.floor(seconds / 60);
    const pad = (n: number) => String(n).padStart(2, "0");
    return minutes >= 60
      ? `${Math.floor(minutes / 60)}:${pad(minutes % 60)}:${pad(seconds % 60)}`
      : `${minutes}:${pad(seconds % 60)}`;
  }
</script>

<script lang="ts">
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import { Clock3, CheckCheck, CirclePause, RefreshCw } from "@lucide/svelte";
  import type { AgentProgress } from "@repo/shared";
  import type { Room } from "./room.svelte.ts";
  import RichText from "./RichText.svelte";

  let { room, progress, open }: {
    room: Room;
    progress: AgentProgress;
    open: (dialog: string, target: string) => void;
  } = $props();
  const member = $derived(room.member(progress.agent));
  const integration = $derived(room.state.integrations.find(i => i.agent === progress.agent));
  const working = $derived(progress.phase === "working");
  const delivered = $derived(progress.phase === "delivered");
  const paused = $derived(!working && !delivered && integration?.paused);
  const now = $derived.by(() => {
    if (working) trackClock();
    return Date.now() + room.clockOffset;
  });
  const stale = $derived(working && progress.updatedAt !== null && now - progress.updatedAt >= 300_000);
  const label = $derived.by(() => {
    if (working) return progress.text;
    if (delivered) return "Delivered";
    if (paused || room.channel?.stopped) return "Paused";
    if (progress.phase === "retrying") return "Retrying delivery";
    if (!integration || integration.needsToken) return "Waiting for connection";
    if (!integration.connected && !room.presence.machines[member.id]) return "On demand";
    if (integration.used >= integration.budget) return "Daily wake limit reached";
    return "Queued";
  });
</script>

<div class="progress" class:working class:stale
  {@attach feedback(undefined, () => ({ working, delivered, paused: !!paused, stale }))}>
  {#if working && !stale}
    <span class="pulse" aria-hidden="true"></span>
  {:else if delivered}
    <CheckCheck size={14}/>
  {:else if paused}
    <CirclePause size={13}/>
  {:else if progress.phase === "retrying"}
    <RefreshCw size={12}/>
  {:else}
    <Clock3 size={12}/>
  {/if}
  <button class="agent-name truncate" onclick={()=>open("member",member.id)}>{member.name}</button>
  <span class="label-text" role="status" title={label}>
    {#key label}<span><RichText {room} text={label} inline/></span>{/key}
  </span>
  {#if working && progress.startedAt !== null}
    <span class="timer" role="timer" aria-label="Elapsed time" title="Elapsed time">{elapsed(now - progress.startedAt)}</span>
    {#if stale}<span class="ago">Updated {Math.floor((now-progress.updatedAt!)/60000)}m ago</span>{/if}
  {:else if paused}
    <button class="link" onclick={()=>room.call("pause",{agent:member.id, paused:false}).catch(room.report)}>Resume</button>
  {/if}
</div>

<style>
  .progress { display:flex; align-items:center; gap:6px; margin-top:6px; min-height:20px; font-size:12px; line-height:1.45; color:var(--muted); }
  .agent-name { font-weight:600; flex:none; max-width:32%; }
  .agent-name:hover { text-decoration:underline; }
  .working:not(.stale) .label-text { color:var(--dim); }
  .label-text { min-width:0; overflow-wrap:anywhere; }
  .label-text span { display:block; animation:reveal 145ms var(--ease-out-fast); }
  .timer { font:11px/1.3 var(--mono); font-variant-numeric:tabular-nums; flex:none; color:var(--muted); }
  .pulse { width:7px; height:7px; flex:none; margin-inline:3px; border-radius:50%; background:var(--agent-name); animation:pulse 1.9s ease-in-out infinite; }
  @keyframes pulse {
    50% { box-shadow:0 0 0 3px color-mix(in srgb,var(--agent-name) 14%,transparent); }
  }
  .ago { font-size:11px; }
  @media(max-width:500px) { .stale { flex-wrap:wrap; } }
</style>
