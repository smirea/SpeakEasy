<script lang="ts">
  import type { Snippet } from "svelte";
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import { celebrate } from "@whimsical-icons/lucide-svelte/runtime";
  import { Check, Copy } from "@whimsical-icons/lucide-svelte";
  import type { AgentProgress } from "@repo/shared";
  import { useActive, whenActive } from "./activity.svelte.ts";
  import { time } from "./api.ts";
  import { popover } from "./popover.ts";

  let { progress, at, completed = false, detailed = false, linkUrl = "", onCopyError, children }: {
    progress: Pick<AgentProgress, "startedAt" | "timeline">;
    at: number;
    completed?: boolean;
    detailed?: boolean;
    linkUrl?: string;
    onCopyError?: () => void;
    children?: Snippet;
  } = $props();
  const isActive = useActive();
  const tooltipId = $props.id();
  let showTimeline = $state(false);
  let copied = $state(false);
  let lastPointerType = "";
  let closeTimer: ReturnType<typeof setTimeout> | undefined;
  let copiedTimer: ReturnType<typeof setTimeout> | undefined;
  let copyButton = $state<HTMLButtonElement>();

  let container = $state<HTMLDivElement>();
  const displayLink = $derived(linkUrl.replace(/^https?:\/\//, ""));

  function cancelClose() {
    clearTimeout(closeTimer);
    closeTimer = undefined;
  }
  function scheduleClose() {
    cancelClose();
    closeTimer = setTimeout(() => (showTimeline = false), 140);
  }
  async function copyLink() {
    if (!linkUrl) return;
    try {
      await navigator.clipboard.writeText(linkUrl);
      copied = true;
      if (copyButton) celebrate(copyButton);
      clearTimeout(copiedTimer);
      copiedTimer = setTimeout(() => (copied = false), 1600);
    } catch {
      onCopyError?.();
    }
  }

  $effect(() => {
    if (!isActive()) showTimeline = false;
  });
  $effect(() => () => {
    clearTimeout(closeTimer);
    clearTimeout(copiedTimer);
  });

  whenActive(
    document,
    "keydown",
    e => {
      if (!e.defaultPrevented && e.key === "Escape") {
        e.preventDefault();
        showTimeline = false;
      }
    },
    { when: () => showTimeline },
  );

  whenActive(
    document,
    "pointerdown",
    e => {
      if (!container?.contains(e.target as Node)) showTimeline = false;
    },
    { when: () => showTimeline },
  );

  function elapsed(ms: number) {
    const seconds = Math.max(0, Math.floor(ms / 1000));
    const minutes = Math.floor(seconds / 60);
    const pad = (n: number) => String(n).padStart(2, "0");
    return minutes >= 60
      ? `${Math.floor(minutes / 60)}:${pad(minutes % 60)}:${pad(seconds % 60)}`
      : `${minutes}:${pad(seconds % 60)}`;
  }
</script>

<div class="status" class:detailed role="group" bind:this={container} {@attach feedback(undefined, () => ({ completed, showTimeline }))}
  onpointerenter={e => { if (e.pointerType !== "touch") { cancelClose(); showTimeline = true; } }}
  onpointerleave={e => { if (e.pointerType !== "touch") scheduleClose(); }}>
  {@render children?.()}
  {#if progress.startedAt !== null}
    {@const start = progress.startedAt}
    <button class:timer={!completed} class:timestamp={completed}
      aria-label={completed ? time(at) + ", show progress timeline" : "Show progress timeline"}
      aria-describedby={showTimeline ? tooltipId : undefined}
      onpointerdown={e => (lastPointerType = e.pointerType)}
      onfocus={e => { if (e.currentTarget.matches(":focus-visible")) showTimeline = true; }}
      onblur={e => { if (!container?.contains(e.relatedTarget as Node | null)) showTimeline = false; }}
      onclick={e => {
        e.currentTarget.focus({ preventScroll: true });
        showTimeline = lastPointerType === "touch" ? !showTimeline : true;
        lastPointerType = "";
      }}>
      {#if completed}
        <time datetime={new Date(at).toISOString()}>{time(at)}</time>
      {:else}
        <span role="timer" aria-label="Elapsed time">{elapsed(at - start)}</span>
      {/if}
    </button>
    {#if showTimeline}
      <div class="popover timeline" role="tooltip" id={tooltipId} tabindex="-1" {@attach popover}
        onpointerenter={cancelClose}
        onpointerleave={e => { if (e.pointerType !== "touch") scheduleClose(); }}
        {@attach feedback("ProgressHistory", () => ({ completed, entries: progress.timeline?.length ?? 0 }))}>
        {#if completed && linkUrl}
          <button bind:this={copyButton} type="button" class="copy-row" class:copied onclick={copyLink}>
            <span class="url truncate">{displayLink}</span>
            <span class="action">
              {#if copied}<Check size={13}/>Copied{:else}<Copy size={13}/>Copy link{/if}
            </span>
          </button>
        {/if}
        <ol>
          <li><span>0:00</span>Replying</li>
          {#each progress.timeline ?? [] as entry}
            <li><span>{elapsed(entry.at - start)}</span>{entry.text}</li>
          {/each}
          {#if completed}
            <li><span>{elapsed(at - start)}</span>Replied · {new Date(at).toLocaleString()}</li>
          {/if}
        </ol>
      </div>
    {/if}
  {/if}
</div>

<style>
  .status { display:flex; align-items:center; min-width:0; gap:6px; position:relative; }
  .timer { font:11px/1.3 var(--mono); font-variant-numeric:tabular-nums; flex:none; color:var(--muted); }
  @media(max-width:500px) {
    .timer { min-width:44px; min-height:var(--control-height); }
    .detailed { flex-basis:100%; margin-inline-start:var(--status-indent); }
    /* The timer shares the name row, so the history must clear both rows. */
    .detailed .timer { position:absolute; bottom:100%; right:0; text-align:right; }
    .detailed .timeline { bottom:calc(100% + var(--control-height)); }
    .detailed .timeline:popover-open { bottom:calc(anchor(top) + var(--control-height)); }
  }
  .timestamp { font-size:11px; color:var(--muted); white-space:nowrap; text-decoration:underline dotted; text-underline-offset:3px; text-decoration-color:var(--edge); }
  button:hover,button:focus-visible { color:var(--accent); }
  .timeline {
    --width:min(310px,100vw - 24px);
    bottom:100%; left:0; width:var(--width); max-height:min(40dvh,290px);
    overflow:auto; overscroll-behavior:contain; padding:11px 14px;
    display:flex; flex-direction:column-reverse; color:var(--dim); font:12px/1.45 var(--font);
  }
  .timeline:popover-open {
    bottom:anchor(top); left:clamp(12px,anchor(left),100vw - var(--width) - 12px);
    position-try-fallbacks:flip-block;
  }
  .timeline ol { flex:none; margin:0; padding:0; list-style:none; }
  .timeline li { display:flex; gap:10px; overflow-wrap:anywhere; }
  .timeline li + li { padding-top:9px; }
  .timeline li span { flex:none; color:var(--muted); font:11px/1.6 var(--mono); min-width:4ch; text-align:right; }
  .timeline li:last-child { color:var(--ink); font-weight:550; }
  .copy-row {
    display:flex; align-items:center; gap:8px; width:100%; margin-top:9px; padding:5px 7px;
    border-top:1px solid var(--line); border-radius:7px; color:var(--dim);
    transition:background-color 115ms,color 115ms;
  }
  .copy-row:hover, .copy-row:focus-visible { background:var(--soft); color:var(--ink); }
  .copy-row.copied { background:var(--accent-soft); color:var(--accent); }
  .url { flex:1; min-width:0; font:11px/1.35 var(--mono); color:var(--muted); }
  .copy-row.copied .url { color:var(--accent); }
  .action { display:inline-flex; align-items:center; gap:4px; flex:none; font-size:11.5px; font-weight:560; color:var(--accent); }
</style>
