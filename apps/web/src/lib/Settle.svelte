<script lang="ts">
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import { itemRefs, type Proposed } from "@repo/shared";
  import Avatar from "./Avatar.svelte";
  import type { BlockHost } from "./blocks/host.ts";
  import Decide from "./Decide.svelte";
  import { phone } from "./Swipe.svelte";

  // The end of every suggestion's row: yes or no, and under it whose it is. Resting on the name shows the message it came
  // from, and a click goes there. A finger opens the message first.
  let { room, proposed, short = false, swipes = false, preview, leave }: {
    room: BlockHost; proposed: Proposed;
    /** Where there is no room for "suggested by". */
    short?: boolean;
    /** Its row has a `Swipe`, which says yes and no on a phone. */
    swipes?: boolean;
    preview?: (on: boolean) => void;
    /** Closes what stands in front of the chat. */
    leave?: () => void;
  } = $props();
  const id = $props.id();
  const member = $derived(room.member(proposed.proposal.by));
  const source = $derived(itemRefs({ refs: proposed.proposal.message ? [{ message: proposed.proposal.message }] : [] }, room.trip, [], id => room.member(id).name)[0]);
  const message = $derived(room.openMessage && source?.message);
  let tip = $state<HTMLElement>(), timer: ReturnType<typeof setTimeout> | undefined;
  const show = (on: boolean, after: number) => {
    clearTimeout(timer);
    timer = setTimeout(() => { if (tip?.isConnected) tip.togglePopover(on); }, after);
  };
  $effect(() => () => clearTimeout(timer));
  function go() {
    if (!message) return;
    show(false, 0);
    leave?.();
    room.openMessage?.({ seq: message.seq, thread: message.thread, channelId: message.channel });
  }
  const hover = {
    onpointerenter: (event: PointerEvent) => { if (event.pointerType === "mouse") show(true, 120); },
    onpointerleave: (event: PointerEvent) => { if (event.pointerType === "mouse") show(false, 150); },
  };
  let touched = false;
</script>

{#snippet by()}{#if !short}<span>suggested by</span>{/if}<b>{member.name}</b><Avatar {room} {member} size={16}/>{/snippet}

<div class="settle" class:short {@attach feedback(undefined, () => ({ by: member.name, message: message ? message.seq : undefined }))}>
  {#if room.accept && room.dismiss && !(swipes && phone.current)}<Decide accept={() => room.accept?.([proposed])} reject={() => room.dismiss?.([proposed])} {preview}/>{/if}
  {#if message}
    <button class="by" style:anchor-name="--{id}" aria-label={`Suggested by ${member.name}, from a message`} {...hover}
      onpointerdown={event => (touched = event.pointerType !== "mouse")} onclick={() => (touched ? show(true, 0) : go())}>{@render by()}</button>
    <div {id} class="source" popover="auto" bind:this={tip} style:position-anchor="--{id}" {...hover}>
      <button onclick={go}>
        <b><Avatar {room} member={room.member(message.author)} size={18}/>{source!.from}</b>
        <span>{source!.kind === "email" ? source!.title : source!.body}</span>
      </button>
    </div>
  {:else}<span class="by">{@render by()}</span>{/if}
</div>

<style>
  .settle { position:relative; flex:none; align-self:center; display:grid; justify-items:end; margin-inline-start:10px; padding-block:3px; }
  /* One width for every name, so what stands before it lines up. */
  .settle:not(.short) { min-width:152px; }
  .by { display:flex; align-items:center; justify-content:flex-end; gap:4px; max-width:170px; min-height:20px; margin-top:-6px; color:var(--muted); font-size:11.5px; line-height:16px; white-space:nowrap; }
  /* Alone, where the row is swiped. */
  .by:first-child { min-height:40px; margin-top:0; }
  .by b { overflow:hidden; max-width:84px; color:var(--dim); font-weight:560; text-overflow:ellipsis; }
  button.by { transition:color 120ms; }
  button.by:hover, button.by:hover b { color:var(--accent); }
  .source { position:fixed; inset:auto; position-area:bottom span-left; position-try-fallbacks:top span-left; width:max-content; max-width:min(340px,calc(100vw - 24px)); margin:2px 0; padding:0; border:1px solid var(--line); background:var(--raised,var(--surface)); color:var(--ink); box-shadow:0 6px 22px rgb(0 0 0/.22); }
  .source:popover-open { animation:up 130ms var(--ease-out-fast); }
  .source button { display:grid; gap:4px; width:100%; padding:9px 12px 10px; font-size:13px; line-height:1.45; text-align:start; }
  .source button:hover { background:var(--soft); }
  .source b { display:flex; align-items:center; gap:7px; font-weight:620; }
  .source span { display:-webkit-box; overflow:hidden; -webkit-box-orient:vertical; -webkit-line-clamp:6; line-clamp:6; overflow-wrap:anywhere; white-space:pre-line; }
  @keyframes up { from { opacity:0; translate:0 4px; } }
</style>
