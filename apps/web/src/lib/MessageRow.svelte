<script lang="ts">
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import { fullDateTime } from "./api.ts";
  import { touchTip } from "./touchTip.ts";
  import { slide } from "svelte/transition";
  import { sineInOut } from "svelte/easing";
  import { ChevronRight, MessageSquarePlus } from "@whimsical-icons/lucide-svelte";
  import { footerAgentProgress, type Message } from "@repo/shared";
  import type { Dialog } from "./dialogs.ts";
  import type { Room, Outgoing } from "./room.svelte.ts";
  import AgentProgress from "./AgentProgress.svelte";
  import Avatar from "./Avatar.svelte";
  import MessageActions from "./MessageActions.svelte";
  import MessageBody from "./MessageBody.svelte";
  import MessageTime from "./MessageTime.svelte";
  import ProgressTimeline from "./ProgressTimeline.svelte";
  import ThreadPanel from "./ThreadPanel.svelte";
  import TypingIndicator from "./TypingIndicator.svelte";

  let {
    room,
    message: m,
    item,
    grouped: groupWithPrevious = false,
    delay,
    threadOpen = false,
    threadAutoFocus = false,
    threadScroll = "panel",
    threadTargetSeq,
    onThreadTargetReached,
    open,
    reply,
    edit,
    jump,
    toggleThread,
  }: {
    room: Room;
    message: Message;
    item?: Outgoing;
    grouped?: boolean;
    delay?: number;
    threadOpen?: boolean;
    threadAutoFocus?: boolean;
    threadScroll?: "composer" | "panel" | "none";
    threadTargetSeq?: number;
    onThreadTargetReached?: () => void;
    open: (dialog: Dialog, id?: string) => void;
    reply: (message: Message, text?: string) => void;
    edit: (message: Message) => void;
    jump: (seq: number) => void;
    toggleThread?: (seq: number, options?: { focus?: boolean; scroll?: "composer" | "panel" }) => void;
  } = $props();

  const grouped = $derived(groupWithPrevious && !m.edited && !m.deleted);
  const linked = $derived(delay !== undefined);
  const author = $derived(room.member(m.author));
  const external = $derived(m.origin === "email" || m.origin === "webhook");
  const quote = $derived(m.quote?.deleted ? null : m.quote);
  const outgoingThreadItems = $derived(item ? [] : room.outgoingForThread(m.channel, m.seq));
  const threadCount = $derived((m.threadSummary?.count ?? 0) + outgoingThreadItems.length);
  const threadFailed = $derived(!threadOpen && outgoingThreadItems.some(o => !!o.error));
  const threadAuthors = $derived(m.threadSummary?.authors ?? []);
  const threadUnread = $derived(!threadOpen && room.isThreadUnread(m));
  const footerProgress = $derived(
    footerAgentProgress(
      room.progress.get(m.seq) ?? [],
      room.threadProgress.get(m.seq) ?? [],
      threadOpen,
    ),
  );
  const threadTyping = $derived(item || threadOpen ? [] : room.typingForThread(m.channel, m.seq));
  // Only render the thread toggle row once there are replies; an empty thread opens the composer directly.
  const hasThreadRow = $derived(!item && threadCount > 0);
  const showFooter = $derived(hasThreadRow || footerProgress.length > 0 || threadTyping.length > 0);

  let actions = $state<MessageActions>();
  let picked = $state<string>();
  let pickerFrom = $state<"reactions" | "actions">();

  function dissolve(node: HTMLElement) {
    if (item || !room.channelTimeline(m.channel).some(row => row.seq === m.seq && row.deleted)) return { duration: 0 };
    const collapse = slide(node, { duration: 200, easing: sineInOut });
    // Let the pixels dissolve before the row gives up most of its height.
    return {
      ...collapse,
      css: (t: number, u: number) => `
        ${collapse.css!(1 - u * u, u * u)};
        opacity: ${t};
        transform: translateY(${-5 * u}px);
        filter: blur(${1.6 * u}px);
        mask-image: radial-gradient(circle, #000 ${t * 120 - 25}%, transparent ${t * 120}%);
        mask-size: 4px 4px;
      `,
    };
  }
</script>

<article out:dissolve style:--delay={(delay ?? 0)+"ms"} class:grouped class:linked class:pending={item && !item.error} class:tombstone={m.deleted} id={"m"+m.seq} data-seq={m.seq}
  {@attach feedback(undefined, () => ({
    grouped, linked, reply: !!quote, edited: !!m.edited, pending: !!item && !item.error, thread: threadCount, threadOpen,
  }))}>
  {#if quote && !m.deleted}
    {@const go = "Go to original message from " + room.member(quote.author).name}
    <button class="jump" aria-label={go} title={go} onclick={()=>jump(quote.seq)}></button>
  {/if}
  <div class="rail">
    {#if m.deleted}
      <span class="deleted-dot" aria-hidden="true"></span>
    {:else if !grouped}
      <button data-anchor onclick={()=>open("member",m.author)} aria-label={author.name}><Avatar {room} member={author}/></button>
    {:else}
      <MessageTime {room} message={m} compact/>
    {/if}
  </div>
  <div class="body">
    {#if m.deleted}
      <div class="deleted-label">Message deleted</div>
    {:else}
      {#if !grouped}
        <div class="meta">
          <button class="name truncate" class:agent-name={author.kind==="agent"} onclick={()=>open("member",m.author)}>{author.name}</button>
          {#if m.origin!=="human"}<span class="origin" class:external>{m.origin}</span>{/if}
          {#if m.progress}
            <ProgressTimeline
              progress={m.progress}
              at={m.at}
              completed
              timeFormat={room.timeFormat}
              linkUrl={item ? "" : room.messageUrl(m)}
              onCopyError={() => room.toast("Couldn’t access your clipboard.")}
            />
          {:else}
            <MessageTime {room} message={m}/>
          {/if}
          {#if m.edited}<span class="edited" title={fullDateTime(m.edited, room.timeFormat)} {@attach touchTip}>edited{m.editor ? ` by ${room.member(m.editor).name}` : ""}</span>{/if}
        </div>
      {/if}
      <MessageBody
        {room}
        message={m}
        {item}
        bind:picked
        pickerOpen={pickerFrom === "reactions"}
        onDraft={text => reply(m, text)}
        onReact={emoji => actions?.react(emoji)}
        onOpenPicker={anchor => actions?.openPicker(anchor, "reactions")}
      />
    {/if}
    {#if showFooter}
      <div class="footer" class:inline={hasThreadRow && (footerProgress.length > 0 || threadTyping.length > 0)}>
        {#if hasThreadRow}
          <button
            class="thread-toggle"
            class:open={threadOpen}
            class:unread={threadUnread}
            class:failed={threadFailed}
            aria-expanded={threadOpen}
            aria-label={`${threadCount} ${threadCount === 1 ? "reply" : "replies"}${threadUnread ? ", unread" : ""}${threadFailed ? ", failed to send" : ""}, ${threadOpen ? "collapse" : "expand"} thread`}
            onclick={() => toggleThread?.(m.seq, { focus: false, scroll: "panel" })}
            {@attach feedback("ThreadToggle", () => ({ count: threadCount, open: threadOpen, unread: threadUnread }))}
          >
            {#if threadAuthors.length}
              <span class="thread-avatars" aria-hidden="true">
                {#each threadAuthors as id (id)}
                  <Avatar {room} member={room.member(id)} size={18}/>
                {/each}
              </span>
            {/if}
            <span class="thread-icon" class:mobile-only={threadAuthors.length > 0} aria-hidden="true"><MessageSquarePlus size={13}/></span>
            <span class="thread-count">{threadCount} {threadCount === 1 ? "reply" : "replies"}</span>
            {#if threadUnread}<span class="thread-dot" aria-hidden="true"></span>{/if}
            <span class="chevron" aria-hidden="true"><ChevronRight size={13}/></span>
          </button>
        {/if}
        {#if threadTyping.length}
          {#if hasThreadRow}
            <TypingIndicator {room} entries={threadTyping} variant="inline"/>
          {:else}
            <button
              class="thread-typing-toggle"
              aria-expanded={threadOpen}
              onclick={() => toggleThread?.(m.seq, { focus: false, scroll: "panel" })}
              {@attach feedback("ThreadTypingToggle", () => ({ count: threadTyping.length }))}
            >
              <TypingIndicator {room} entries={threadTyping} variant="bare" verb="replying in a thread"/>
            </button>
          {/if}
        {/if}
        {#each footerProgress as progress (progress.agent)}
          <AgentProgress {room} {progress} {open} compact={hasThreadRow} hideName={hasThreadRow && progress.agent === m.author}/>
        {/each}
      </div>
    {/if}
    {#if threadOpen && !item}
      <ThreadPanel {room} root={m} {open} autoFocus={threadAutoFocus} scrollTo={threadScroll}
        targetSeq={threadTargetSeq} onTargetReached={onThreadTargetReached}
        close={() => toggleThread?.(m.seq, { focus: false })}/>
    {/if}
  </div>
  {#if !item && !m.deleted}
    <MessageActions
      bind:this={actions}
      {room}
      message={m}
      {threadCount}
      {threadOpen}
      bind:picked
      bind:pickerFrom
      {open}
      {edit}
      reply={msg => reply(msg)}
      {toggleThread}
    />
  {/if}
</article>

<style>
  /* Inline visuals cancel --row-start and --row-end to reach both edges of the pane. */
  article { --gutter-end:25px; --row-end:var(--gutter-end); --rail-gap:12px; --row-start:calc(var(--gutter) + 36px + var(--rail-gap)); position:relative; display:flex; gap:var(--rail-gap); padding:6px var(--row-end) 6px var(--gutter); margin-top:9px; scroll-margin:25px; transition:opacity 135ms,background-color 120ms; }
  article.grouped { margin:0; padding-block:2px; }
  article:has(+ :global(.grouped)) { padding-bottom:1px; }
  article.pending { opacity:.62; }
  article:global([inert]) > :global(.message-actions) { display:none; }
  article:hover:not(:has(:global(.thread-panel:hover))),article:focus-within:not(:has(:global(.thread-panel:focus-within))) { --ground:color-mix(in srgb,var(--side) 70%,var(--surface)); background:color-mix(in srgb,var(--side) 70%,transparent); }
  article.linked { --ground:color-mix(in srgb,var(--accent) 4%,var(--surface)); background:color-mix(in srgb,var(--accent) 4%,transparent); }
  .jump { position:absolute; left:0; top:4px; height:44px; width:var(--gutter); border-radius:7px; z-index:2; }
  .rail button { display:block; }
  .rail button { transition:transform 175ms var(--ease-settle); }
  .linked, .linked .rail button { transition-delay:var(--delay); }
  .linked .rail button { transform:scale(1.08); }
  .rail button:active { transform:scale(.94); transition-duration:65ms; }
  .rail { width:36px; flex:none; padding-top:2px; text-align:center; }
  .rail :global(.timestamp), .rail :global(.plain) { opacity:0; transition:opacity 110ms; }
  .rail :global(.timestamp.open),
  article:is(:hover:not(:has(:global(.thread-panel:hover))),:focus-within:not(:has(:global(.thread-panel:focus-within)))) .rail :global(.timestamp),
  article:is(:hover:not(:has(:global(.thread-panel:hover))),:focus-within:not(:has(:global(.thread-panel:focus-within)))) .rail :global(.plain) { opacity:1; }
  .body { flex:1; min-width:0; }
  .meta { display:flex; gap:7px; align-items:center; margin-bottom:1px; }
  .name { font-weight:650; letter-spacing:-.012em; font-size:14px; }
  .name:hover { text-decoration:underline; }
  .origin { font-size:10px; line-height:16px; color:var(--accent); background:var(--accent-soft); border-radius:5px; padding:0 5px; font-weight:580; text-transform:capitalize; }
  .origin.external { color:var(--warn); background:var(--warning-bg); }
  .edited { font-size:11px; display:inline-flex; color:var(--muted); align-items:center; gap:4px; }
  .footer { display:flex; align-items:center; flex-wrap:wrap; gap:4px 10px; min-width:0; }
  .footer.inline { flex-wrap:nowrap; gap:8px; }
  .footer:has(.thread-toggle), .footer:has(.thread-typing-toggle) { margin-top:5px; }
  .thread-typing-toggle {
    display:inline-flex; align-items:center; max-width:100%; padding:2px 8px 2px 5px; margin-left:-5px;
    border-radius:7px; line-height:1.4; transition:background-color 115ms;
  }
  .thread-typing-toggle:hover { background:var(--accent-soft); }
  .thread-toggle {
    display:inline-flex; align-items:center; gap:5px; padding:2px 7px 2px 5px; margin-left:-5px;
    border-radius:7px; font-size:12px; font-weight:560; color:var(--accent); line-height:1.4;
    flex:none; white-space:nowrap; transition:background-color 115ms,color 115ms;
  }
  .thread-toggle.failed { color:var(--danger); }
  .thread-toggle:hover, .thread-toggle.open { background:var(--accent-soft); }
  .thread-avatars { display:inline-flex; align-items:center; }
  .thread-avatars :global(.avatar) { border-radius:50%; }
  .thread-avatars :global(.avatar + .avatar) { margin-left:-3px; }
  .thread-icon { display:inline-flex; }
  .thread-icon.mobile-only { display:none; }
  .thread-dot { width:6px; height:6px; border-radius:50%; background:var(--accent); flex:none; }
  .chevron { display:inline-flex; color:var(--muted); transition:transform 150ms var(--ease-out-fast); }
  .thread-toggle.open .chevron { transform:rotate(90deg); color:var(--accent); }
  .tombstone > .rail, .tombstone .deleted-label { opacity:.72; }
  .deleted-label { font-size:12.5px; font-style:italic; color:var(--muted); line-height:1.5; }
  .deleted-dot { display:inline-block; width:8px; height:8px; border-radius:50%; background:var(--line); margin-top:6px; }
  article:hover:not(:has(:global(.thread-panel:hover))) > :global(.message-actions),
  article:focus-within:not(:has(:global(.thread-panel:focus-within))) > :global(.message-actions) { opacity:1; pointer-events:auto; translate:0; }
  article:nth-last-child(-n+2) > :global(.message-actions) :global(.options) { top:auto; bottom:calc(100% + 3px); }
  article:nth-last-child(-n+2) > :global(.message-actions) :global(.options:popover-open) { top:auto; bottom:calc(anchor(top) + 2px); }
  @media (max-width:760px) { article { --gutter-end:14px; --rail-gap:9px; } }
  @media (max-width:500px) {
    .thread-avatars { display:none; }
    .thread-icon.mobile-only { display:inline-flex; }
    .thread-toggle { padding:3px 6px 3px 4px; margin-left:-4px; }
  }
  @media (hover:none) {
    .meta { padding-right:90px; }
    .grouped { --row-end:92px; }
  }
</style>
