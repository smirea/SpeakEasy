<script lang="ts">
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import { onMount, tick, untrack } from "svelte";
  import { slide } from "svelte/transition";
  import { sineInOut } from "svelte/easing";
  import { hasBlock, historyLimit, type Message } from "@repo/shared";
  import { day } from "./api.ts";
  import { useActive, whenActive } from "./activity.svelte.ts";
  import { scrollToMessage } from "./jump.ts";
  import type { Dialog } from "./dialogs.ts";
  import type { Room } from "./room.svelte.ts";
  import DraftComposer from "./DraftComposer.svelte";
  import ThreadReply from "./ThreadReply.svelte";
  import TypingIndicator from "./TypingIndicator.svelte";

  let {
    room,
    root,
    open,
    autoFocus = false,
    scrollTo = "panel",
    targetSeq,
    onTargetReached,
    close,
  }: {
    room: Room;
    root: Message;
    open: (dialog: Dialog, target?: string) => void;
    autoFocus?: boolean;
    /** "none" leaves the scroll position alone, for a thread that was already open. */
    scrollTo?: "composer" | "panel" | "none";
    targetSeq?: number;
    onTargetReached?: () => void;
    close: () => void;
  } = $props();
  const isActive = useActive();

  let mounted = $state(false);
  let loading = $state(false);
  let loadingEarlier = $state(false);
  let jumpingTo = 0;
  let dragDepth = $state(0);
  let visible = $state(!document.hidden);
  let panelEl = $state<HTMLDivElement>();
  let composer = $state<DraftComposer>();
  let scrollAfterInitialLoad = untrack(() => !!root.threadSummary?.count && !room.threadLoaded.includes(root.seq));

  const channel = $derived(room.channelById(root.channel));
  const rawReplies = $derived(room.channelThreads(root.channel).get(root.seq) ?? []);
  const replies = $derived(rawReplies.filter(m => !m.deleted));
  const outgoing = $derived(room.outgoingForThread(root.channel, root.seq));
  const threadTyping = $derived(room.typingForThread(root.channel, root.seq));
  const oldest = $derived(rawReplies[0]?.seq);
  const hasEarlier = $derived(rawReplies.length >= historyLimit && !room.threadEnd.includes(root.seq));
  const latestSeq = $derived(Math.max(root.threadSummary?.lastSeq ?? 0, rawReplies.at(-1)?.seq ?? 0));

  function scrollIntoView() {
    if (scrollTo === "none") return;
    const behavior = "smooth";
    const scroller = panelEl?.closest(".timeline");
    if (!panelEl || !scroller) {
      composer?.scrollIntoView(behavior);
      return;
    }
    const style = getComputedStyle(scroller);
    const padTop = parseFloat(style.scrollPaddingTop) || 0;
    const padBottom = parseFloat(style.scrollPaddingBottom) || 0;
    const available = scroller.clientHeight - padTop - padBottom - 24;
    if (scrollTo === "composer") {
      if (panelEl.offsetHeight <= available) panelEl.scrollIntoView({ block: "nearest", behavior });
      else composer?.scrollIntoView(behavior);
    } else {
      panelEl.scrollIntoView({ block: panelEl.offsetHeight <= available ? "nearest" : "start", behavior });
    }
  }

  onMount(() => {
    mounted = true;
    if (!targetSeq) void tick().then(() => scrollIntoView());
    return () => {
      mounted = false;
    };
  });

  $effect(() => {
    // Runs again once the connection is back.
    if (!root.threadSummary?.count || room.disconnected || room.threadLoaded.includes(root.seq) || untrack(() => loading)) return;
    loading = true;
    void room
      .loadThread(root.channel, root.seq)
      .then(() => {
        if (scrollAfterInitialLoad) {
          scrollAfterInitialLoad = false;
          if (!targetSeq) void tick().then(() => scrollIntoView());
        }
      })
      .catch(room.report)
      .finally(() => {
        loading = false;
      });
  });

  async function jumpToReply(seq: number) {
    const found = await scrollToMessage({
      seq,
      container: () => panelEl,
      oldest: () => oldest,
      canLoadEarlier: () => mounted && !loadingEarlier && hasEarlier,
      loadEarlier: earlier,
    });
    if (!found && mounted) room.toast("Message unavailable.");
    jumpingTo = 0;
    onTargetReached?.();
  }

  $effect(() => {
    if (!mounted || !targetSeq || loading || jumpingTo === targetSeq) return;
    if (root.threadSummary?.count && !room.threadLoaded.includes(root.seq)) return;
    jumpingTo = targetSeq;
    void jumpToReply(targetSeq);
  });

  whenActive(document, "visibilitychange", () => (visible = !document.hidden));

  $effect(() => {
    if (isActive()) visible = !document.hidden;
    if (visible && isActive() && latestSeq > 0) room.markThreadSeen(root.seq, latestSeq);
  });

  function grouped(message: Message, previous?: Message) {
    return (
      !!previous &&
      !hasBlock(message.text) &&
      previous.author === message.author &&
      previous.origin === message.origin &&
      message.at - previous.at < 180000 &&
      !message.edited &&
      day(message.at) === day(previous.at)
    );
  }
  async function earlier() {
    if (loadingEarlier || !oldest) return;
    loadingEarlier = true;
    try {
      await room.loadThread(root.channel, root.seq, oldest);
    } catch (err) {
      room.report(err);
    } finally {
      loadingEarlier = false;
    }
  }
  function reveal(node: HTMLElement) {
    return slide(node, { duration: 150, easing: sineInOut });
  }
</script>

<div
  class="thread-panel"
  class:dropping={dragDepth > 0}
  bind:this={panelEl}
  transition:reveal
  onintroend={() => { if (!targetSeq) scrollIntoView(); }}
  role="region"
  aria-label="Thread replies"
  {@attach feedback("ThreadPanel", () => ({ root: root.seq, replies: replies.length, loading }))}
  ondragenter={e => {
    if (e.dataTransfer?.types.includes("Files") && !channel?.dm) {
      e.preventDefault();
      e.stopPropagation();
      dragDepth++;
    }
  }}
  ondragover={e => {
    if (e.dataTransfer?.types.includes("Files") && !channel?.dm) {
      e.preventDefault();
      e.stopPropagation();
    }
  }}
  ondragleave={e => {
    e.stopPropagation();
    dragDepth = Math.max(0, dragDepth - 1);
  }}
  ondrop={e => {
    e.preventDefault();
    e.stopPropagation();
    dragDepth = 0;
    if (!channel?.dm && e.dataTransfer?.files.length) composer?.attach([...e.dataTransfer.files]);
  }}
>
  {#if loading && !replies.length}
    <div class="thread-loading">Loading replies…</div>
  {:else if room.disconnected && !replies.length && root.threadSummary?.count}
    <div class="thread-loading">These replies aren’t saved here. They show once you’re back online.</div>
  {:else if hasEarlier}
    <button class="earlier link" disabled={loadingEarlier} onclick={earlier}>
      {loadingEarlier ? "Loading…" : "Show earlier replies"}
    </button>
  {/if}

  {#if replies.length || outgoing.length}
    <div class="reply-list" role="list">
      {#each replies as reply, i (reply.seq)}
        <ThreadReply
          {room}
          message={reply}
          grouped={grouped(reply, replies[i - 1])}
          {open}
          onDraft={text => composer?.draft(text)}
          onEdit={m => composer?.edit(m)}
        />
      {/each}
      {#each outgoing as item (item.message.clientId)}
        <ThreadReply
          {room}
          message={item.message}
          {item}
          {open}
          onDraft={() => {}}
          onEdit={() => {}}
        />
      {/each}
    </div>
  {/if}

  {#if threadTyping.length}
    <TypingIndicator {room} entries={threadTyping} variant="thread"/>
  {/if}

  {#if !channel?.dm}
    <DraftComposer
      bind:this={composer}
      {room}
      channelId={root.channel}
      {open}
      thread={root.seq}
      placeholder="Reply in thread…"
      autofocus={autoFocus}
      canClose={!replies.length && !outgoing.length}
      onClose={close}
    />
  {/if}
</div>

<style>
  .thread-panel {
    /* How far replies start from the message body, for inline visuals. */
    --reply-start:14px;
    margin-top:6px;
    padding:2px 0 4px 12px;
    border-left:2px solid var(--line);
    scroll-margin-bottom:14px;
    transition:border-color 140ms;
  }
  .thread-panel:focus-within, .thread-panel.dropping {
    border-left-color:color-mix(in srgb,var(--accent) 48%,var(--line));
  }
  .thread-loading { font-size:12px; color:var(--muted); padding:4px 0 8px; }
  .earlier { font-size:12px; margin:2px 0 8px; }
  .reply-list { display:flex; flex-direction:column; }
  @media (max-width:760px) {
    .thread-panel { --reply-start:-14px; margin-left:-26px; padding-left:10px; }
  }
</style>
