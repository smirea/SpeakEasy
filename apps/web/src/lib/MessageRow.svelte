<script lang="ts">
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import { slide } from "svelte/transition";
  import { sineInOut } from "svelte/easing";
  import { celebrate, finishGesture } from "@whimsical-icons/lucide-svelte/runtime";
  import { popover } from "./popover.ts";
  import {
    ChevronRight,
    Clock3,
    Copy,
    Download,
    Ellipsis,
    File,
    Mail,
    MessageSquarePlus,
    Pencil,
    Reply,
    SmilePlus,
    Trash2,
    X,
  } from "@whimsical-icons/lucide-svelte";
  import { canDeleteMessage, type AgentProgress as AgentProgressType, type Message } from "@repo/shared";
  import { size, time } from "./api.ts";
  import type { Room, Outgoing } from "./room.svelte.ts";
  import AudioAttachment from "./AudioAttachment.svelte";
  import Avatar from "./Avatar.svelte";
  import AgentProgress from "./AgentProgress.svelte";
  import ProgressTimeline from "./ProgressTimeline.svelte";
  import RichText from "./RichText.svelte";
  import Embedded from "./Embedded.svelte";
  import Modal from "./Modal.svelte";
  import EmojiPicker from "./EmojiPicker.svelte";
  import ThreadPanel from "./ThreadPanel.svelte";
  import Emote from "./icons/Emote.svelte";

  let {
    room,
    message: m,
    item,
    grouped: groupWithPrevious = false,
    delay,
    threadOpen = false,
    threadAutoFocus = false,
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
    open: (dialog: string, id?: string) => void;
    reply: (message: Message, text?: string) => void;
    edit: (message: Message) => void;
    jump: (seq: number) => void;
    toggleThread?: (seq: number, focus?: boolean) => void;
  } = $props();
  const grouped = $derived(groupWithPrevious && !m.edited && !m.deleted);
  const linked = $derived(delay !== undefined);
  const author = $derived(room.member(m.author));
  const own = $derived(m.author === room.user);
  const external = $derived(m.origin === "email" || m.origin === "webhook");
  const canEdit = $derived(!m.deleted && own && !external);
  const canDelete = $derived(!m.deleted && canDeleteMessage(m, room.me, room.role()));
  const quote = $derived(m.quote?.deleted ? null : m.quote);
  const outgoingThreadItems = $derived(
    item ? [] : room.outgoing.filter(o => o.message.channel === m.channel && o.message.thread === m.seq),
  );
  const threadCount = $derived((m.threadSummary?.count ?? 0) + outgoingThreadItems.length);
  const threadFailed = $derived(!threadOpen && outgoingThreadItems.some(o => !!o.error));
  const threadAuthors = $derived(m.threadSummary?.authors ?? []);
  const threadUnread = $derived(!threadOpen && room.isThreadUnread(m));
  const footerProgress = $derived.by(() => {
    const direct = room.progress.get(m.seq) ?? [];
    if (threadOpen) return direct;
    const nested = room.threadProgress.get(m.seq) ?? [];
    if (!nested.length) return direct;
    const seen = new Set(direct.map(p => p.agent));
    const extra: AgentProgressType[] = [];
    for (const p of nested) {
      if (seen.has(p.agent)) continue;
      seen.add(p.agent);
      extra.push(p);
    }
    return [...direct, ...extra];
  });
  // Only render the thread toggle row once there are replies; an empty thread opens the composer directly.
  const hasThreadRow = $derived(!item && threadCount > 0);
  const showFooter = $derived(hasThreadRow || footerProgress.length > 0);
  let more = $state(false);
  let deleting = $state(false);
  let picker = $state.raw<{ anchor: DOMRect; from: "reactions" | "actions" }>();
  let picked = $state<string>();
  let picture = $state.raw<Message["files"][number]>();
  let busy = $state(false);
  function dissolve(node: HTMLElement) {
    if (item || matchMedia("(prefers-reduced-motion: reduce)").matches ||
        !room.timeline.some(row => row.seq === m.seq && row.deleted)) return { duration: 0 };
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
  function react(emoji: string) {
    picked = picker && !m.reactions[emoji]?.includes(room.user) ? emoji : undefined;
    picker = undefined;
    room.call("reaction", { seq: m.seq, emoji }).catch(err => {
      if (picked === emoji) picked = undefined;
      room.report(err);
    });
  }
  function confirmReaction(button: HTMLButtonElement, emoji: string, mine: boolean) {
    // Carry the gesture from the picker to the chip once the vote arrives.
    if (mine && picked === emoji) {
      picked = undefined;
      celebrate(button);
    }
  }
  async function remove() {
    deleting = false;
    busy = true;
    try {
      await room.call("messages", { seq: m.seq }, "DELETE");
    } catch (err) {
      room.report(err);
    } finally {
      busy = false;
    }
  }
  function copy() {
    more = false;
    navigator.clipboard
      .writeText(m.text)
      .then(() => room.toast("Message copied"))
      .catch(() => room.toast("Couldn’t access your clipboard."));
  }
</script>

<svelte:document onkeydown={e=>{ if(more && !e.defaultPrevented && e.key==="Escape"){ e.preventDefault();more=false; } }}/>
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
      <time title={new Date(m.at).toLocaleString()}>{time(m.at).replace(/ [AP]M/,"")}</time>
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
            <ProgressTimeline progress={m.progress} at={m.at} completed/>
          {:else}
            <time title={new Date(m.at).toLocaleString()}>{time(m.at)}</time>
          {/if}
          {#if m.edited}<span class="edited" title={new Date(m.edited).toLocaleString()}>edited</span>{/if}
        </div>
      {/if}
      {#if m.origin==="email"}
        <details class="email" open={m.text.length<600} {@attach feedback("EmailMessage", () => ({ attachments: m.files.length }))}>
          <summary><Mail size={16}/><b>{m.text.split("\n")[0]}</b><small>{m.sender}</small></summary>
          <div>{m.text.split("\n").slice(1).join("\n").trim()}</div>
        </details>
      {:else if m.text}
        <RichText text={m.text} {room}/>
      {/if}
      {#if m.card}
        <div class="card" {@attach feedback("MessageCard", () => ({ hasTitle: !!m.card?.title }))}>
          <div class="label">{m.card.title}</div>
          <Embedded fileKey={m.card.key} title={m.card.title} height={m.card.height} onDraft={text=>reply(m,text)}/>
        </div>
      {/if}
      {#if m.files.length}
        <div class="attachments" role="group" aria-label="Message attachments"
          {@attach feedback("MessageAttachments", () => ({ count: m.files.length }))}>
          {#if m.files.every(f=>f.key && (f.type==="audio/mp4" || f.type==="audio/webm"))}
            {#key m.files[0].key}<AudioAttachment {room} files={m.files}/>{/key}
          {:else}
            {#each m.files as file}
              {#if !file.key}
                <div class="file"><File size={16}/><span class="truncate">{file.name}</span></div>
              {:else if /^image\/(jpeg|png|webp|gif|avif)$/.test(file.type)}
                <button class="photo" onclick={()=>picture=file}><img src={room.fileUrl(file.key)} alt={file.name} loading="lazy"/></button>
              {:else}
                <a class="file" download={file.name} href={room.fileUrl(file.key)}>
                  <File size={20}/><span class="truncate grow">{file.name} <small>{size(file.size)}</small></span><Download size={16}/>
                </a>
              {/if}
            {/each}
          {/if}
        </div>
      {/if}
      {#if Object.keys(m.reactions).length}
        <div class="reactions" role="group" aria-label="Reactions"
          {@attach feedback("Reactions", () => ({ count: Object.keys(m.reactions).length }))}>
          {#each Object.entries(m.reactions) as [emoji,ids] (emoji)}
            {@const mine = ids.includes(room.user)}
            {@const custom = room.emoji.find(e=>":"+e.name+":"===emoji)}
            <button class:mine title={ids.map(id=>room.member(id).name).join(", ")} aria-pressed={mine} onclick={()=>react(emoji)}
              {@attach node=>confirmReaction(node,emoji,mine)} out:finishGesture>
              <Emote {emoji} src={custom ? room.fileUrl(custom.key) : undefined} size={custom ? 16 : 14}/>
              {ids.length}
            </button>
          {/each}
          <button class="bubble" aria-label="Add reaction" aria-haspopup="dialog" aria-expanded={picker?.from==="reactions"}
            onclick={e=>picker={anchor:e.currentTarget.getBoundingClientRect(),from:"reactions"}}><SmilePlus size={15}/></button>
        </div>
      {/if}
    {/if}
    {#if showFooter}
      <div class="footer" class:inline={hasThreadRow && footerProgress.length > 0}>
        {#if hasThreadRow}
          <button
            class="thread-toggle"
            class:open={threadOpen}
            class:unread={threadUnread}
            class:failed={threadFailed}
            aria-expanded={threadOpen}
            aria-label={`${threadCount} ${threadCount === 1 ? "reply" : "replies"}${threadUnread ? ", unread" : ""}${threadFailed ? ", failed to send" : ""}, ${threadOpen ? "collapse" : "expand"} thread`}
            onclick={() => toggleThread?.(m.seq, false)}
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
        {#each footerProgress as progress (progress.agent)}
          <AgentProgress {room} {progress} {open} compact={hasThreadRow} hideName={hasThreadRow && progress.agent === m.author}/>
        {/each}
      </div>
    {/if}
    {#if threadOpen && !item}
      <ThreadPanel {room} root={m} {open} autoFocus={threadAutoFocus} close={() => toggleThread?.(m.seq, false)}/>
    {/if}
    {#if item?.error}
      <div class="failed" {@attach feedback("SendFailure", () => ({ attachments: m.files.length }))}><span>{item.error}</span>
        <button class="link" onclick={()=>room.retrySend(item!)}>Retry</button>
        <button class="icon tiny bubble end" aria-label="Discard" onclick={()=>room.discard(m.clientId)}><X size={14}/></button>
      </div>
    {:else if item}
      <span class="edited"><Clock3 size={11}/> Sending</span>
    {/if}
  </div>
  {#if !item && !m.deleted}
    {#if more}<button class="away" aria-label="Close message menu" onclick={()=>more=false}></button>{/if}
    <div class="actions" class:opened={more || !!picker} role="group" aria-label="Message actions"
      {@attach feedback("MessageActions", () => ({ menuOpen: more, emojiOpen: !!picker }))}>
      <button class="icon bubble left" aria-label="React" aria-haspopup="dialog" aria-expanded={picker?.from==="actions"}
        onclick={e=>{more=false;picker={anchor:e.currentTarget.getBoundingClientRect(),from:"actions"};}}><SmilePlus size={16}/></button>
      {#if !room.channel?.dm}
        <button class="icon bubble left" aria-label={threadCount ? (threadOpen ? "Close thread" : "Open thread") : "Start thread"}
          aria-expanded={threadOpen}
          onclick={()=>{more=false;toggleThread?.(m.seq, !threadOpen && threadCount === 0);}}><MessageSquarePlus size={16}/></button>
        <button class="icon bubble left reply-action" aria-label="Reply" onclick={()=>{more=false;reply(m);}}><Reply size={17}/></button>
      {/if}
      {#if m.text || canDelete || !room.channel?.dm}
        <button class="icon bubble left" aria-label="Message actions" aria-expanded={more} onclick={()=>more=!more}><Ellipsis size={18}/></button>
      {/if}
      {#if more}
        <div {@attach popover} out:finishGesture class="popover options" {@attach feedback("MessageMenu", () => ({ canEdit, canDelete }))}>
          {#if !room.channel?.dm}
            <button class="menu-item touch-reply" onclick={()=>{more=false;reply(m);}}><Reply size={15}/>Reply in channel</button>
          {/if}
          {#if m.text}<button class="menu-item" onclick={copy}><Copy size={15}/>Copy text</button>{/if}
          {#if canEdit}<button class="menu-item" onclick={()=>{more=false;edit(m);}}><Pencil size={15}/>Edit</button>{/if}
          {#if canDelete}
            <button class="menu-item danger" disabled={busy} onclick={()=>{more=false;deleting=true;}}><Trash2 size={15}/>Delete</button>
          {/if}
        </div>
      {/if}
    </div>
  {/if}
</article>

{#if picker}
  <EmojiPicker {room} anchor={picker.anchor} pick={react} add={()=>{picker=undefined;open("emoji");}} close={()=>picker=undefined}/>
{/if}
{#if deleting && canDelete}
  <Modal title="Delete message?" close={()=>deleting=false}>
    <div class="stack">
      <div class="preview"><RichText text={m.text || m.card?.title || m.files[0]?.name || ""} {room} inline/></div>
      <div class="row"><div class="grow"></div>
        <button class="btn" onclick={()=>deleting=false}>Cancel</button>
        <button class="btn danger" onclick={remove} disabled={busy}>Delete</button>
      </div>
    </div>
  </Modal>
{/if}
{#if picture}
  <Modal title={picture.name} close={()=>picture=undefined} wide>
    <img style="max-height:68dvh;margin:auto" src={room.fileUrl(picture.key)} alt={picture.name}/>
    <a class="link" style="margin-top:14px" href={room.fileUrl(picture.key)} download={picture.name}><Download size={16}/> Download</a>
  </Modal>
{/if}

<style>
  article { position:relative; display:flex; gap:12px; padding:6px 25px 6px var(--gutter); margin-top:9px; scroll-margin:25px; transition:opacity 135ms,background-color 120ms; }
  article.grouped { margin:0; padding-block:2px; }
  article:has(+ :global(.grouped)) { padding-bottom:1px; }
  article.pending { opacity:.62; }
  article:global([inert]) .actions { display:none; }
  article:hover:not(:has(:global(.thread-panel:hover))),article:focus-within:not(:has(:global(.thread-panel:focus-within))) { background:color-mix(in srgb,var(--side) 70%,transparent); }
  article.linked { background:color-mix(in srgb,var(--accent) 4%,transparent); }
  .jump { position:absolute; left:0; top:4px; height:44px; width:var(--gutter); border-radius:7px; z-index:2; }
  .rail button { display:block; }
  @media (prefers-reduced-motion:no-preference) {
    .rail button { transition:transform 175ms var(--ease-settle); }
    .linked, .linked .rail button { transition-delay:var(--delay); }
    .linked .rail button { transform:scale(1.08); }
    .rail button:active { transform:scale(.94); transition-duration:65ms; }
    .reactions button:active { scale:.98; transition-duration:65ms; }
  }
  .rail { width:36px; flex:none; padding-top:2px; text-align:center; }
  .rail time { opacity:0; font-size:10px; transition:opacity 110ms; }
  article:is(:hover:not(:has(:global(.thread-panel:hover))),:focus-within:not(:has(:global(.thread-panel:focus-within)))) .rail time { opacity:1; }
  .body { flex:1; min-width:0; }
  .meta { display:flex; gap:7px; align-items:center; margin-bottom:1px; }
  .name { font-weight:650; letter-spacing:-.012em; font-size:14px; }
  .name:hover { text-decoration:underline; }
  time { color:var(--muted); font-size:11px; white-space:nowrap; }
  .origin { font-size:10px; line-height:16px; color:var(--accent); background:var(--accent-soft); border-radius:5px; padding:0 5px; font-weight:580; text-transform:capitalize; }
  .origin.external { color:var(--warn); background:var(--warning-bg); }
  .edited { font-size:11px; display:inline-flex; color:var(--muted); align-items:center; gap:4px; }
  .email { margin-block:7px; border-radius:9px; border:1px solid var(--line); padding:11px; font-size:13px; overflow-wrap:anywhere; }
  summary { display:flex; align-items:center; gap:8px; cursor:pointer; flex-wrap:wrap; }
  summary small { color:var(--muted); font-size:11px; }
  .email div { margin-top:10px; white-space:pre-wrap; }
  .card { margin-top:9px; max-width:740px; }
  .card .label { font-size:12px; color:var(--dim); margin-bottom:5px; }
  .attachments { display:flex; flex-wrap:wrap; gap:7px; margin-top:7px; }
  .photo img { display:block; max-height:300px; object-fit:contain; border-radius:11px; }
  .photo { cursor:zoom-in; max-width:min(100%,400px); }
  .file { display:flex; align-items:center; gap:10px; border:1px solid var(--line); padding:10px 12px; border-radius:9px; color:var(--dim); font-size:13px; width:min(290px,100%); }
  .file:hover { background:var(--soft); }
  .file small { display:block; color:var(--muted); }
  .reactions { display:flex; align-items:center; gap:5px; flex-wrap:wrap; margin-top:6px; }
  .reactions button { display:flex; gap:5px; align-items:center; justify-content:center; height:25px; padding:0 8px; border-radius:15px; background:var(--soft); color:var(--dim); font-size:12px; font-weight:540; border:1px solid transparent; }
  .reactions button.mine { color:var(--accent); border-color:color-mix(in srgb,var(--accent) 30%,transparent); background:var(--accent-soft); }
  .reactions button:hover { border-color:var(--edge); }
  .footer { display:flex; align-items:center; flex-wrap:wrap; gap:4px 10px; min-width:0; }
  .footer.inline { flex-wrap:nowrap; gap:8px; }
  .footer:has(.thread-toggle) { margin-top:5px; }
  .thread-toggle {
    display:inline-flex; align-items:center; gap:5px; padding:2px 7px 2px 5px; margin-left:-5px;
    border-radius:7px; font-size:12px; font-weight:560; color:var(--accent); line-height:1.4;
    flex:none; white-space:nowrap; transition:background-color 115ms,color 115ms;
  }
  .thread-toggle.failed { color:var(--danger); }
  .thread-toggle:hover, .thread-toggle.open { background:var(--accent-soft); }
  .thread-avatars { display:inline-flex; align-items:center; }
  .thread-avatars :global(.avatar) { border-radius:50%; }
  .thread-avatars :global(.avatar + .avatar) { margin-left:-5px; }
  .thread-icon { display:inline-flex; }
  .thread-icon.mobile-only { display:none; }
  .thread-dot { width:6px; height:6px; border-radius:50%; background:var(--accent); flex:none; }
  .chevron { display:inline-flex; color:var(--muted); transition:transform 150ms var(--ease-out-fast); }
  .thread-toggle.open .chevron { transform:rotate(90deg); color:var(--accent); }
  .tombstone > .rail, .tombstone .deleted-label { opacity:.72; }
  .deleted-label { font-size:12.5px; font-style:italic; color:var(--muted); line-height:1.5; }
  .deleted-dot { display:inline-block; width:8px; height:8px; border-radius:50%; background:var(--line); margin-top:6px; }
  .touch-reply { display:none; }
  .actions { position:absolute; display:flex; top:-14px; right:20px; padding:2px; border:1px solid var(--line); border-radius:10px; background:var(--surface); box-shadow:0 2px 7px #122b200c; opacity:0; pointer-events:none; z-index:1; }
  .actions .icon { position:static; width:29px; height:28px; }
  article:hover:not(:has(:global(.thread-panel:hover))) .actions,article:focus-within:not(:has(:global(.thread-panel:focus-within))) .actions,.actions.opened { opacity:1; pointer-events:auto; }
  .actions.opened { z-index:15; }
  .away { position:fixed; inset:0; cursor:default; z-index:12; }
  .options { top:calc(100% + 3px); right:0; width:154px; }
  article:nth-last-child(-n+2) .options { top:auto; bottom:calc(100% + 3px); }
  .options:popover-open { right:calc(anchor(right) + 1px); top:calc(anchor(bottom) + 2px); }
  article:nth-last-child(-n+2) .options:popover-open { top:auto; bottom:calc(anchor(top) + 2px); }
  .preview { padding:10px; border-radius:8px; border:1px solid var(--line); color:var(--dim); max-height:130px; overflow:auto; white-space:pre-wrap; overflow-wrap:anywhere; }
  .failed { display:flex; align-items:center; gap:8px; font-size:12px; color:var(--danger); }
  @media(max-width:760px) { article { padding-right:14px; gap:9px; } .actions { right:10px; } }
  @media(max-width:500px) {
    .thread-avatars { display:none; }
    .thread-icon.mobile-only { display:inline-flex; }
    .thread-toggle { padding:3px 6px 3px 4px; margin-left:-4px; }
  }
  @media(hover:hover) and (prefers-reduced-motion:no-preference) {
    .actions { translate:0 3px; transition:opacity 100ms,translate 135ms var(--ease-out-fast); }
    article:hover:not(:has(:global(.thread-panel:hover))) .actions,article:focus-within:not(:has(:global(.thread-panel:focus-within))) .actions,.actions.opened { translate:0; }
  }
  @media(hover:none) {
    .actions { opacity:1; pointer-events:auto; top:0; right:8px; box-shadow:none; border:0; padding:0; background:transparent; }
    .actions .icon { opacity:.7; width:28px; }
    .reply-action { display:none; }
    .touch-reply { display:flex; }
    .meta { padding-right:90px; }
    .grouped { padding-right:92px; }
  }
</style>
