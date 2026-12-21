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
</script>

<script lang="ts">
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import { CirclePause, Clock3, RefreshCw } from "@whimsical-icons/lucide-svelte";
  import type { AgentProgress } from "@repo/shared";
  import type { Dialog } from "./dialogs.ts";
  import type { Room } from "./room.svelte.ts";
  import { useActive } from "./activity.svelte.ts";
  import ProgressTimeline from "./ProgressTimeline.svelte";
  import RichText from "./RichText.svelte";

  let { room, progress, open, compact = false, hideName = false }: {
    room: Room;
    progress: AgentProgress;
    open: (dialog: Dialog, target: string) => void;
    compact?: boolean;
    hideName?: boolean;
  } = $props();
  const isActive = useActive();
  const member = $derived(room.member(progress.agent));
  const integration = $derived(room.integrationMap.get(progress.agent));
  const working = $derived(progress.startedAt !== null);
  const detailed = $derived(working && !!progress.text);
  const paused = $derived(!working && integration?.paused);
  const now = $derived.by(() => {
    if (working && isActive()) trackClock();
    return Date.now() + room.clockOffset;
  });
  const stale = $derived(working && progress.updatedAt !== null && now - progress.updatedAt >= 300_000);
  const label = $derived.by(() => {
    if (working) return progress.text || "Replying";
    if (paused || room.channel?.stopped) return "Paused";
    if (progress.phase === "retrying") return "Retrying delivery";
    if (!integration || integration.needsToken) return "Waiting for connection";
    if (!integration.connected && !room.presence.machines[member.id]) return "On demand";
    if (integration.used >= integration.budget) return "Daily wake limit reached";
    return "Queued";
  });
</script>

<div class="progress" class:working class:stale class:detailed={detailed && !compact} class:compact
  {@attach feedback(undefined, () => ({ working, paused: !!paused, stale, compact }))}>
  {#if working && !stale}
    <span class="pulse" aria-hidden="true"></span>
  {:else if paused}
    <CirclePause size={13}/>
  {:else if progress.phase === "retrying"}
    <RefreshCw size={12} active/>
  {:else}
    <Clock3 size={12}/>
  {/if}
  {#if !hideName}
    <button class="agent-name truncate" onclick={()=>open("member",member.id)}>{member.name}</button>
  {/if}
  <ProgressTimeline {progress} detailed={detailed && !compact} at={now}>
    <span class="label-text" role="status">
      {#key label}<span class:truncate={compact}><RichText {room} text={label} inline/></span>{/key}
    </span>
  </ProgressTimeline>
  {#if stale && !compact}
    <span class="ago">Updated {Math.floor((now-progress.updatedAt!)/60000)}m ago</span>
  {:else if paused}
    <button class="link" onclick={()=>room.call("pause",{agent:member.id, paused:false}).catch(room.report)}>Resume</button>
  {/if}
</div>

<style>
  .progress { display:flex; align-items:center; gap:6px; margin-top:6px; min-height:20px; font-size:12px; line-height:1.45; color:var(--muted); min-width:0; }
  .progress.compact { flex:1 1 0; margin-top:0; gap:5px; }
  .progress.compact .label-text { overflow:hidden; white-space:nowrap; text-overflow:ellipsis; }
  .agent-name { font-weight:600; flex:none; max-width:32%; }
  .agent-name:hover { text-decoration:underline; }
  .working:not(.stale) .label-text { color:var(--dim); }
  .label-text { min-width:0; overflow-wrap:anywhere; }
  .label-text span { display:block; animation:reveal 145ms var(--ease-out-fast); }
  .pulse { width:7px; height:7px; flex:none; margin-inline:3px; border-radius:50%; background:var(--agent-name); animation:pulse 1.9s ease-in-out infinite; }
  @keyframes pulse {
    50% { box-shadow:0 0 0 3px color-mix(in srgb,var(--agent-name) 14%,transparent); }
  }
  .ago { font-size:11px; }
  @media(max-width:500px) {
    .progress:not(.compact) { --control-height:32px; --status-indent:19px; /* icon and gap */ }
    .progress:not(.compact) .agent-name, .progress:not(.compact) .link { min-height:var(--control-height); }
    .progress.compact { --control-height:24px; }
    .progress.compact .agent-name { max-width:36%; }
    .stale:not(.compact), .detailed { flex-wrap:wrap; row-gap:0; }
    .detailed .agent-name { max-width:calc(100% - var(--status-indent) - 80px); }
    .detailed .label-text { font-size:13px; }
    .detailed .ago { margin-inline-start:var(--status-indent); }
  }
</style>
