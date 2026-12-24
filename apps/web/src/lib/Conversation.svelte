<script lang="ts">
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import { onMount, tick, untrack } from "svelte";
  import { finishGesture } from "@whimsical-icons/lucide-svelte/runtime";
  import { ArrowDown, Bot, Hash, Paperclip, UserRoundPlus } from "@whimsical-icons/lucide-svelte";
  import { hasBlock, historyLimit, replyTree, type Message } from "@repo/shared";
  import { theme } from "./theme.svelte.ts";
  import { day } from "./api.ts";
  import { provideActive, whenActive } from "./activity.svelte.ts";
  import { scrollToMessage } from "./jump.ts";
  import type { Dialog } from "./dialogs.ts";
  import type { Room } from "./room.svelte.ts";
  import MessageRow from "./MessageRow.svelte";
  import ReplyLines from "./ReplyLines.svelte";
  import HuddleBar from "./HuddleBar.svelte";
  import Composer from "./Composer.svelte";

  let {
    room,
    channelId,
    active = true,
    open,
    hidden,
  }: {
    room: Room;
    channelId: string;
    active?: boolean;
    open: (dialog: Dialog, target?: string) => void;
    hidden: boolean;
  } = $props();
  const isActive = provideActive(() => active);
  let timeline: HTMLDivElement;
  let list: HTMLDivElement;
  let tail: HTMLDivElement;
  let composer: Composer;
  let stick = $state(true);
  let savedScrollTop = 0;
  let loading = $state(false);
  let dragDepth = $state(0);
  let mounted = $state(false);
  let visible = $state(!document.hidden);
  const channel = $derived(room.channelById(channelId));
  let unreadAfter = $state(untrack(() => (channel?.unread ? channel.read : null)));
  const rawTimeline = $derived(room.channelTimeline(channelId));
  const messages = $derived(rawTimeline.filter(m => !m.deleted || (m.threadSummary?.count ?? 0) > 0));
  const outgoing = $derived(room.outgoingForChannel(channelId));
  const { replies, threads } = $derived(replyTree([...messages, ...outgoing.map(item => item.message)]));
  let openThreads = $state<Record<number, { focus: boolean; scroll: "composer" | "panel"; targetSeq?: number }>>({});
  const leftOpen = { focus: false, scroll: "none", targetSeq: undefined } as const;
  let hovered = $state<number>();
  let focused = $state<number>();
  const thread = $derived(threads.get(hovered ?? focused ?? 0));
  // Thread sets are chronological. Bound the whole stagger even on long chains.
  const activeThread = $derived.by(() => {
    if (!thread) return;
    const step = thread.size > 1 ? Math.min(45, 160 / (thread.size - 1)) : 0;
    return new Map([...thread].reverse().map((seq, i) => [seq, i * step]));
  });
  // Deleted rows still count toward the server's page size and cursor.
  const oldest = $derived(rawTimeline[0]?.seq);
  const hasEarlier = $derived(rawTimeline.length >= historyLimit && !room.end.includes(channelId));

  function sequence(target: EventTarget | null) {
    const row = target instanceof Element && target.closest("[data-seq]");
    return row ? Number(row.getAttribute("data-seq")) : undefined;
  }
  function hover(event: PointerEvent) {
    if (event.pointerType === "touch") return;
    const next = sequence(event.target);
    // Keep the current thread lit while crossing a margin or date divider.
    if (next !== undefined) hovered = next;
  }

  export function draft(text: string, reply?: Message) {
    composer.draft(text, reply);
  }
  export function insert(text: string) {
    composer.insert(text);
  }
  function bottom() {
    if (!timeline || !timeline.clientHeight) return;
    lastGesture = -Infinity;
    timeline.scrollTop = timeline.scrollHeight;
    savedScrollTop = timeline.scrollTop;
    stick = true;
  }
  // A resize, history load or jump can also scroll the timeline.
  let lastGesture = -Infinity;
  function gesture() {
    lastGesture = performance.now();
  }
  function scroll() {
    if (!isActive() || !timeline?.clientHeight) return;
    // A wheel or swipe at the boundary may never produce a scroll event.
    if (performance.now() - lastGesture < 150) {
      lastGesture = -Infinity;
      composer.collapse();
    }
    if (loading) return;
    // The event from bottom() can arrive after a thread left open has grown the list. Nobody scrolled, so stay at the bottom.
    if (stick && timeline.scrollTop === savedScrollTop) return;
    savedScrollTop = timeline.scrollTop;
    stick = timeline.scrollHeight - timeline.clientHeight - timeline.scrollTop < 56;
  }
  async function earlier() {
    if (loading || !oldest) return;
    loading = true;
    const height = timeline.scrollHeight;
    const position = timeline.scrollTop;
    try {
      await room.older(channelId, oldest);
      await tick();
      lastGesture = -Infinity;
      if (timeline) {
        timeline.scrollTop = position + timeline.scrollHeight - height;
        savedScrollTop = timeline.scrollTop;
      }
    } catch (err) {
      room.report(err);
    } finally {
      loading = false;
    }
  }
  async function jump(seq: number, highlight = true) {
    stick = false;
    return scrollToMessage({
      seq,
      container: () => list,
      oldest: () => oldest,
      canLoadEarlier: () => mounted && !loading && hasEarlier,
      loadEarlier: earlier,
      highlight,
      beforeScroll: () => { lastGesture = -Infinity; },
    });
  }
  async function jumpToMessage(seq: number) {
    if (messages.some(m => m.seq === seq)) {
      await jump(seq);
      return;
    }
    const resolved = room.resolveMessage(seq) ?? (await room.fetchMessage(seq));
    if (!mounted) return;
    if (resolved) {
      if (resolved.channel !== channelId && room.channelById(resolved.channel)) {
        room.openMessage({ seq: resolved.seq, thread: resolved.thread, channelId: resolved.channel });
        return;
      }
      if (resolved.thread) {
        openThread(resolved.thread, { focus: false, scroll: "panel", targetSeq: resolved.seq });
        void tick().then(() => jump(resolved.thread!, false));
        return;
      }
      if (resolved.deleted && !(resolved.threadSummary?.count)) {
        room.toast("That message was deleted.");
        return;
      }
    }
    const found = await jump(seq);
    if (!found && mounted) room.toast("Message unavailable.");
  }
  // A thread left open on an earlier visit comes back without scrolling to it. One that never got a reply stays closed.
  function openedThread(message: Message) {
    return openThreads[message.seq] ??
      (message.threadSummary?.count && room.folds.isOpen("thread:" + message.seq, false) ? leftOpen : undefined);
  }
  function openThread(seq: number, options: { focus?: boolean; scroll?: "composer" | "panel"; targetSeq?: number } = {}) {
    stick = false;
    openThreads = {
      ...openThreads,
      [seq]: { focus: !!options.focus, scroll: options.scroll ?? "panel", targetSeq: options.targetSeq },
    };
    room.folds.set("thread:" + seq, true, false);
  }
  function clearThreadTarget(seq: number) {
    const current = openThreads[seq];
    if (!current?.targetSeq) return;
    openThreads = { ...openThreads, [seq]: { ...current, targetSeq: undefined } };
  }
  function toggleThread(seq: number, options: { focus?: boolean; scroll?: "composer" | "panel" } = {}) {
    const message = messages.find(m => m.seq === seq);
    if (message && openedThread(message) && !options.focus) {
      const next = { ...openThreads };
      delete next[seq];
      openThreads = next;
      room.folds.set("thread:" + seq, false, false);
    } else {
      openThread(seq, options);
    }
  }
  function grouped(message: Message, previous?: Message) {
    return (
      previous &&
      !previous.deleted &&
      !message.deleted &&
      !previous.threadSummary?.count &&
      !openedThread(previous) &&
      !hasBlock(message.text) &&
      previous.author === message.author &&
      previous.origin === message.origin &&
      message.at - previous.at < 180000 &&
      !threads.has(message.seq) &&
      message.origin !== "email" &&
      day(message.at) === day(previous.at)
    );
  }

  onMount(() => {
    mounted = true;
    function layout() {
      if (!isActive() || !timeline.clientHeight) return;
      timeline.style.setProperty("--tail-height", tail.offsetHeight + "px");
      if (stick && !loading) bottom();
    }
    layout();
    const resize = new ResizeObserver(layout);
    resize.observe(tail);
    // Observe border-box so --keyboard-inset padding changes keep stick-to-bottom synced.
    resize.observe(list, { box: "border-box" });
    resize.observe(timeline);
    timeline.addEventListener("touchmove", gesture, { passive: true });
    timeline.addEventListener("wheel", gesture, { passive: true });
    return () => {
      mounted = false;
      timeline.removeEventListener("touchmove", gesture);
      timeline.removeEventListener("wheel", gesture);
      resize.disconnect();
    };
  });

  whenActive(document, "visibilitychange", () => (visible = !document.hidden));
  whenActive(window, "dragend", () => (dragDepth = 0));
  whenActive(window, "blur", () => (dragDepth = 0));

  let wasActive = untrack(() => isActive());
  $effect(() => {
    const nowActive = isActive();
    if (nowActive && !wasActive) {
      visible = !document.hidden;
      unreadAfter = channel?.unread ? channel.read : null;
      if (timeline && timeline.clientHeight) {
        timeline.style.setProperty("--tail-height", tail.offsetHeight + "px");
        if (stick) bottom();
        else timeline.scrollTop = savedScrollTop;
      }
    } else if (!nowActive && wasActive) {
      hovered = undefined;
      focused = undefined;
      dragDepth = 0;
    }
    wasActive = nowActive;
  });

  $effect(() => {
    if (mounted && visible && isActive() && stick && !hidden && channel && room.connected) void room.read(channel);
  });
  $effect(() => {
    if (!isActive() || !mounted) return;
    const threadSeq = room.pendingThread;
    const msgSeq = room.pendingMessage;
    if (!threadSeq && !msgSeq) return;
    const needed = threadSeq ?? msgSeq!;
    if (!room.connected && !messages.some(m => m.seq === needed)) return;
    room.pendingThread = null;
    room.pendingMessage = null;
    if (threadSeq) {
      const replyTarget = msgSeq && msgSeq !== threadSeq ? msgSeq : undefined;
      openThread(threadSeq, { focus: false, scroll: "panel", targetSeq: replyTarget });
      void tick().then(() => jump(threadSeq, !replyTarget));
    } else if (msgSeq) {
      void jumpToMessage(msgSeq);
    }
  });
</script>

<div class="conversation" role="region" aria-label="Channel messages"
  {@attach feedback(undefined, () => ({ messages: messages.length, outgoing: outgoing.length, atBottom: stick }))}
  ondragenter={e=>{if(e.dataTransfer?.types.includes("Files") && !channel?.dm){e.preventDefault();dragDepth++;}}}
  ondragover={e=>{if(e.dataTransfer?.types.includes("Files") && !channel?.dm) e.preventDefault();}}
  ondragleave={e=>{if(e.dataTransfer?.types.includes("Files") && !channel?.dm) dragDepth=Math.max(0,dragDepth-1);}}
  ondrop={e=>{if(!e.dataTransfer?.types.includes("Files")) return; e.preventDefault();dragDepth=0;if(!channel?.dm && e.dataTransfer.files.length)composer.attach([...e.dataTransfer.files]);}}>
  {#if dragDepth}<div class="drop" data-icon-drop><Paperclip size={32} active/>Drop files to attach</div>{/if}
  <div class="timeline" bind:this={timeline} onscroll={scroll}
    {@attach feedback("MessageTimeline", () => ({ hasEarlier, loading, replies: replies.size }))}>
    <div class="list" bind:this={list} role="group" aria-label="Messages" class:linked={replies.size>0}
      onpointerover={hover} onpointerleave={()=>hovered=undefined}
      onfocusin={e=>{if(e.target instanceof Element && e.target.matches(":focus-visible")){hovered=undefined;focused=sequence(e.target);}}}
      onfocusout={()=>focused=undefined}>
      {#if replies.size}<ReplyLines {replies} active={activeThread} {jump}/>{/if}
      {#if hasEarlier}
        <div class="earlier"><button class="link" disabled={loading} onclick={earlier}>{loading?"Loading…":"Show earlier messages"}</button></div>
      {:else if !messages.length && !outgoing.length && !channel?.dm}
        <section class="empty" {@attach feedback("ChannelWelcome", () => ({ hasAgents: !!room.state.integrations.length }))}>
          <img class="intro-art" alt="" src={`/themes/${theme.current.id}.webp`} style:object-position={"center " + theme.current.focus}
            {@attach feedback("WelcomeIllustration", () => ({ theme: theme.current.id }))}/>
          <h2>Welcome to <span><Hash size={22}/>{channel?.name}</span></h2>
          <p>{channel?.description || "Send the first message to start the conversation."}</p>
          <div class="row">
            <button class="btn" onclick={()=>open("invite")}><UserRoundPlus size={16}/>Invite people</button>
            {#if !room.state.integrations.length}
              <button class="btn" onclick={()=>open("agent")}><Bot size={16}/>Add an agent</button>
            {/if}
          </div>
        </section>
      {/if}
      {#each messages as message, i (message.seq)}
        {@const prev=messages[i-1]}
        {@const opened=openedThread(message)}
        {@const firstUnread=unreadAfter!==null && unreadAfter>0 && message.seq>unreadAfter && (!prev || prev.seq<=unreadAfter)}
        {#if !prev || day(prev.at)!==day(message.at)}
          <div class="date"><span>{day(message.at)}</span></div>
        {/if}
        {#if firstUnread}<div class="date new"><span>New messages</span></div>{/if}
        <MessageRow {room} {message} {open} {jump} delay={activeThread?.get(message.seq)} grouped={!!grouped(message,prev) && !firstUnread}
          threadOpen={!!opened} threadAutoFocus={!!opened?.focus} threadScroll={opened?.scroll} threadTargetSeq={opened?.targetSeq}
          onThreadTargetReached={() => clearThreadTarget(message.seq)}
          {toggleThread}
          reply={(m,text)=>draft(text??"",m)} edit={m=>composer.edit(m)}/>
      {/each}
      {#each outgoing as item (item.message.clientId)}
        <MessageRow {room} {item} message={item.message} {open} {jump} delay={activeThread?.get(item.message.seq)} reply={()=>{}} edit={()=>{}}/>
      {/each}
    </div>
  </div>
  <div class="tail" bind:this={tail}>
    {#if !stick}<button class="latest" out:finishGesture onclick={bottom}><ArrowDown size={15}/> Latest {channel?.unread || ""}</button>{/if}
    {#if room.voice.channel && room.voice.channel!==channelId}
      <HuddleBar {room} channel={room.voice.channel} currentChannel={channelId}/>
    {/if}
    {#if room.presence.huddles[channelId] || room.voice.channel===channelId}
      <HuddleBar {room} channel={channelId} currentChannel={channelId}/>
    {/if}
    <Composer bind:this={composer} {room} {channelId} {open} jump={jumpToMessage} sent={()=>{stick=true;tick().then(bottom);}}/>
  </div>
</div>
<style>
  .conversation { position:relative; display:flex; min-height:0; flex:1; flex-direction:column; }
  /* Leave room for the full composer both at the end and when jumping to a message. */
  .timeline { display:flex; flex-direction:column; overflow:auto; overscroll-behavior:contain; overflow-anchor:none; min-height:0; flex:1; scroll-padding-bottom:calc(var(--tail-height, 0px) + var(--keyboard-inset, 0px)); }
  .list { --gutter:25px; position:relative; margin-block:auto 0; padding:12px 0 calc(15px + var(--tail-height, 0px) + var(--keyboard-inset, 0px)); }
  .list.linked { --gutter:36px; }
  .date { display:flex; align-items:center; margin:12px 25px 9px; gap:14px; color:var(--muted); font-size:11.5px; font-weight:530; }
  /* Svelte retains the outgoing row's dividers while the next row gets its own. */
  .date:has(+ :global(article[inert])), .date:has(+ .new + :global(article[inert])) { display:none; }
  .date::before,.date::after { content:""; flex:1; height:1px; background:var(--line); }
  .date.new { color:var(--accent); }
  .date.new::before,.date.new::after { background:var(--accent-soft); }
  .empty { padding:16px 29px 26px; }
  .intro-art { width:min(100%,334px); height:148px; border-radius:16px; object-fit:cover; margin-bottom:24px; }
  h2 { font-size:clamp(21px,2vw,27px); letter-spacing:-.035em; overflow-wrap:anywhere; }
  h2 span { display:inline; }
  h2 :global(svg) { display:inline-block; vertical-align:-2px; margin-right:1px; }
  .empty p { color:var(--muted); margin:7px 0 18px; overflow-wrap:anywhere; }
  .row { flex-wrap:wrap; }
  .earlier { text-align:center; font-size:12px; margin:10px 0; }
  @media(min-width:761px) {
    .timeline { scroll-padding-top:var(--header); }
    /* Keep the first row's raised action buttons below the floating controls at scroll start. */
    .date:first-of-type { margin-bottom:32px; }
    .earlier { margin-top:var(--header); }
  }
  .tail { position:absolute; inset:auto 0 var(--keyboard-inset, 0px); z-index:2; pointer-events:none; }
  .tail > :global(*) { pointer-events:auto; }
  .latest {
    white-space:nowrap; position:absolute; display:flex; gap:5px; align-items:center;
    bottom:calc(100% + 6px); left:50%; transform:translate(-50%, 0);
    background:var(--surface); font-size:12px; font-weight:540; color:var(--accent);
    border:1px solid var(--line); box-shadow:var(--shadow); border-radius:22px; padding:6px 12px; z-index:5;
    transition:bottom 180ms var(--ease-out-fast), transform 180ms var(--ease-out-fast), background-color 115ms, color 115ms, border-color 115ms, scale 155ms var(--ease-settle);
  }
  .drop { position:absolute; inset:10px; pointer-events:none; display:flex; flex-direction:column; gap:15px; align-items:center; justify-content:center; z-index:32; background:color-mix(in srgb,var(--accent-soft) 94%,transparent); color:var(--accent); font-size:18px; border:2px dashed var(--accent); border-radius:15px; }
  @media(max-width:760px) {
    .list {--gutter:14px;} .list.linked {--gutter:30px;} .date {margin-inline:13px;} .empty {padding:10px 17px;}
    /* Vertically center Latest with the 50px collapsed chat button; lift above the chatbox when expanded. */
    .tail:has(:global(.dock.collapsed)) .latest {
      bottom:calc(max(11px, var(--safe-bottom, env(safe-area-inset-bottom))) + 25px);
      transform:translate(-50%, 50%);
    }
    /* Hide the floating mobile compose bubble while typing inside an inline thread composer. */
    .conversation:has(:global(.thread-composer:focus-within)) .tail { opacity:0; pointer-events:none; transition:opacity 120ms; }
    .conversation:has(:global(.thread-composer:focus-within)) .timeline { scroll-padding-bottom:calc(12px + var(--keyboard-inset, 0px)); }
    .conversation:has(:global(.thread-composer:focus-within)) .list { padding-bottom:calc(15px + var(--keyboard-inset, 0px)); }
  }
  @media(max-height:530px) { .intro-art {display:none;} }
</style>
